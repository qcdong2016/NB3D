#include "Profiler.h"
#include "Navigation.h"
#include "BoxCollider.h"
#include "Filesystem.h"
#include "json.hpp"
#include <Recast.h>
#include <DetourNavMeshBuilder.h>
#include <DetourNavMeshQuery.h>
#include <algorithm>
#include <cmath>
#include <map>
#include <unordered_set>

namespace {
std::unordered_set<NavMeshAgent*> agents;

Vector3 position(Node* node)
{
	return node->worldMatrix().transformPoint({0, 0, 0});
}

float distanceXZ(Vector3 a, Vector3 b)
{
	return std::hypot(a.x - b.x, a.z - b.z);
}

struct Geometry
{
	std::vector<float> vertices;
	std::vector<int> indices;

	void collect(Node* node)
	{
		if (node->getComponent<Rigidbody>() || node->getComponent<NavMeshAgent>() || node->getComponent<CharacterController>()) return;
		for (int i = 0; i < node->componentCount(); ++i) {
			auto* box = dynamic_cast<BoxCollider*>(node->component(i));
			if (!box || box->isTrigger()) continue;
			// Jolt box dimensions are in world units, independent of visual scale.
			const auto origin = position(node);
			const auto r = node->euler();
			const int base = int(vertices.size() / 3);
			for (int j = 0; j < 8; ++j) {
				Vector3 p = box->center;
				for (int k = 0; k < 3; ++k) p.v[k] += box->size.v[k] * ((j & (1 << k)) ? 0.5f : -0.5f);
				glm_vec3_rotate(p.v, r.z, GLM_ZUP);
				glm_vec3_rotate(p.v, r.x, GLM_XUP);
				glm_vec3_rotate(p.v, r.y, GLM_YUP);
				for (int k = 0; k < 3; ++k) vertices.push_back(origin.v[k] + p.v[k]);
			}
			for (int index : {2,6,7, 2,7,3, 0,1,5, 0,5,4, 0,4,6, 0,6,2, 1,3,7, 1,7,5, 0,2,3, 0,3,1, 4,5,7, 4,7,6})
				indices.push_back(base + index);
		}
		for (int i = 0; i < node->childCount(); ++i) collect(node->child(i));
	}
};
}

// Persist quantized triangles, never process pointers or raw Detour memory.
struct NavMeshData::Impl
{
	dtNavMesh mesh;
	dtNavMeshQuery query;
	nlohmann::json source;
	int count = 0;

	bool initialize()
	{
		if (source.at("version") == 1) {
			if (!addTile(source, 0)) return false;
		} else {
			if (source.at("version") != 2) return false;
			const int side = source.at("tileSize");
			const float cell = source.at("cell");
			const auto& tiles = source.at("tiles");
			if (side < 16 || side > 512 || !(cell >= 0.05f && cell <= 1) ||
				!tiles.is_array() || tiles.empty() || tiles.size() > 4096) return false;
			dtNavMeshParams params{};
			source.at("origin").get_to(params.orig);
			for (float v : params.orig) if (!(std::abs(v) < 1e7f)) return false;
			params.tileWidth = params.tileHeight = cell * side;
			params.maxTiles = int(tiles.size());
			for (const auto& tile : tiles) {
				const auto n = tile.at("triangles").size() / 3;
				if (!n || n >= 32768) return false;
				params.maxPolys = std::max(params.maxPolys, int(n));
			}
			if (dtStatusFailed(mesh.init(&params))) return false;
			for (const auto& tile : tiles) if (!addTile(tile, side)) return false;
		}
		return dtStatusSucceed(query.init(&mesh, 8192));
	}

	bool addTile(const nlohmann::json& tile, int side)
	{
		auto verts = tile.at("vertices").get<std::vector<int>>();
		auto triangles = tile.at("triangles").get<std::vector<int>>();
		if (verts.empty() || verts.size() % 3 || verts.size() >= 65535 * 3 ||
			triangles.empty() || triangles.size() % 3 || triangles.size() >= 32768 * 3) return false;
		for (int value : verts) if (value < 0 || value >= 65535) return false;
		const auto min = tile.at("min").get<std::array<float, 3>>();
		const auto max = tile.at("max").get<std::array<float, 3>>();
		for (int i = 0; i < 3; ++i)
			if (!(std::abs(min[i]) < 1e7f && std::abs(max[i]) < 1e7f && min[i] < max[i])) return false;
		dtNavMeshCreateParams p{};
		p.cs = source.at("cell");
		p.ch = p.cs * 0.5f;
		if (side) {
			p.tileX = tile.at("x");
			p.tileY = tile.at("z");
			p.walkableClimb = source.at("climb");
			if (p.tileX < 0 || p.tileX >= 4096 || p.tileY < 0 || p.tileY >= 4096 ||
				!(p.walkableClimb >= 0 && p.walkableClimb <= 2)) return false;
		}
		if (!(p.cs >= 0.05f && p.cs <= 1)) return false;
		std::copy(min.begin(), min.end(), p.bmin);
		std::copy(max.begin(), max.end(), p.bmax);
		p.vertCount = int(verts.size() / 3);
		p.polyCount = int(triangles.size() / 3);
		p.nvp = 3;
		std::vector<unsigned short> vertices(verts.begin(), verts.end()), polys(p.polyCount * 6, 0xffff), flags(p.polyCount, 1);
		std::vector<unsigned char> areas(p.polyCount, 0);
		std::map<std::pair<int, int>, int> edges;
		for (int i = 0; i < p.polyCount; ++i) {
			for (int j = 0; j < 3; ++j) {
				int a = triangles[i * 3 + j], b = triangles[i * 3 + (j + 1) % 3];
				if (a < 0 || a >= p.vertCount || a == b || !edges.emplace(std::pair{a,b}, i * 6 + j).second) return false;
				polys[i * 6 + j] = a;
				auto other = edges.find({b,a});
				if (other != edges.end()) {
					polys[i * 6 + 3 + j] = other->second / 6;
					polys[other->second + 3] = i;
				}
			}
		}
		// Recast portal directions are -X, +Z, +X, -Z. Only open unmatched border edges.
		if (side) {
			for (auto [edge, index] : edges) {
				if (polys[index + 3] != 0xffff) continue;
				const auto* a = vertices.data() + edge.first * 3;
				const auto* b = vertices.data() + edge.second * 3;
				if (a[0] == 0 && b[0] == 0) polys[index + 3] = 0x8000;
				else if (a[2] == side && b[2] == side) polys[index + 3] = 0x8001;
				else if (a[0] == side && b[0] == side) polys[index + 3] = 0x8002;
				else if (a[2] == 0 && b[2] == 0) polys[index + 3] = 0x8003;
			}
		}
		p.verts = vertices.data();
		p.polys = polys.data();
		p.polyFlags = flags.data();
		p.polyAreas = areas.data();
		unsigned char* bytes = nullptr;
		int size = 0;
		if (!dtCreateNavMeshData(&p, &bytes, &size)) return false;
		const auto status = side ? mesh.addTile(bytes, size, DT_TILE_FREE_DATA, 0, nullptr)
			: mesh.init(bytes, size, DT_TILE_FREE_DATA);
		if (dtStatusFailed(status)) {
			dtFree(bytes);
			return false;
		}
		count += p.polyCount;
		return true;
	}
};

NavMeshData::NavMeshData() : Resource({}) {}
NavMeshData::~NavMeshData() = default;
int NavMeshData::getTileCount() const { return m_impl ? m_impl->mesh.getMaxTiles() : 0; }
int NavMeshData::getPolygonCount() const { return m_impl ? m_impl->count : 0; }

bool NavMeshData::load(const std::string& path)
{
	try {
		auto impl = std::make_unique<Impl>();
		impl->source = nlohmann::json::parse(Filesystem::readText(path));
		if (!impl->initialize()) return false;
		m_impl = std::move(impl);
		path_ = path;
		return true;
	} catch (const nlohmann::json::exception&) { return false; }
}

bool NavMeshData::save(const std::string& path)
{
	if (!m_impl) return false;
	auto tmp = path + ".tmp-" + Filesystem::randomToken();
	if (Filesystem::writeText(tmp, m_impl->source.dump() + "\n") && Filesystem::rename(tmp, path)) return true;
	Filesystem::remove(tmp);
	return false;
}

bool NavMeshData::bake(const NavMeshSurface& surface)
{
	Geometry g;
	if (!surface.getNode()) return false;
	g.collect(surface.getNode());
	const float cs = surface.voxelSize, ch = cs / 2;
	if (g.indices.empty() || !(cs >= 0.05f && cs <= 1 && surface.agentRadius > 0 && surface.agentRadius <= 5 &&
		surface.agentHeight >= 0.3f && surface.agentHeight <= 10 && surface.agentClimb >= 0 && surface.agentClimb <= 2 &&
		surface.agentSlope >= 0 && surface.agentSlope < 90)) return false;
	for (float v : g.vertices) if (!(std::abs(v) < 1e7f)) return false;
	float lo[3], hi[3];
	rcCalcBounds(g.vertices.data(), int(g.vertices.size()/3), lo, hi);
	if (hi[1] - lo[1] > ch * 8000) return false;
	int w, h;
	rcCalcGridSize(lo, hi, cs, &w, &h);
	const int side = surface.tiled ? surface.tileSize : 0;
	if (w <= 0 || h <= 0 || (surface.tiled && (side < 16 || side > 512))) return false;
	if (!side && (w > 8192 || h > 8192 || w * h > 4194304)) return false;
	const int nx = side ? (w + side - 1) / side : 1;
	const int nz = side ? (h + side - 1) / side : 1;
	if (int64_t(nx) * nz > 4096) return false;
	const int height = std::max(3, int(std::ceil(surface.agentHeight / ch)));
	const int climb = int(std::floor(surface.agentClimb / ch));
	const int radius = int(std::ceil(surface.agentRadius / cs));
	// Include neighboring geometry during erosion. Region building trims this padding.
	const int border = side ? radius + 3 : 0;
	rcContext ctx;
	std::vector<unsigned char> areas(g.indices.size()/3);
	int nv = int(g.vertices.size()/3), nt = int(areas.size());
	rcMarkWalkableTriangles(&ctx, surface.agentSlope, g.vertices.data(), nv, g.indices.data(), nt, areas.data());
	auto impl = std::make_unique<Impl>();
	if (side) impl->source = {{"version", 2}, {"cell", cs}, {"origin", lo}, {"tileSize", side},
		{"climb", surface.agentClimb}, {"tiles", nlohmann::json::array()}};
	for (int z = 0; z < nz; ++z) {
		for (int x = 0; x < nx; ++x) {
			float min[] = {lo[0], lo[1], lo[2]}, max[] = {hi[0], hi[1], hi[2]};
			if (side) {
				min[0] = lo[0] + (x * side - border) * cs;
				min[2] = lo[2] + (z * side - border) * cs;
				max[0] = lo[0] + ((x + 1) * side + border) * cs;
				max[2] = lo[2] + ((z + 1) * side + border) * cs;
			}
			rcHeightfield field;
			rcCompactHeightfield compact;
			rcContourSet contours;
			rcPolyMesh mesh;
			const int padded = side + 2 * border;
			if (!rcCreateHeightfield(&ctx, field, side ? padded : w, side ? padded : h, min, max, cs, ch) ||
				!rcRasterizeTriangles(&ctx, g.vertices.data(), nv, g.indices.data(), areas.data(), nt, field, climb)) return false;
			rcFilterLowHangingWalkableObstacles(&ctx, climb, field);
			rcFilterLedgeSpans(&ctx, height, climb, field);
			rcFilterWalkableLowHeightSpans(&ctx, height, field);
			if (!rcBuildCompactHeightfield(&ctx, height, climb, field, compact)) return false;
			if (!compact.spanCount) continue;
			if (!rcErodeWalkableArea(&ctx, radius, compact) ||
				!rcBuildRegionsMonotone(&ctx, compact, border, 8, 20) ||
				!rcBuildContours(&ctx, compact, 1.f, 12, contours)) return false;
			if (!contours.nconts) continue;
			if (!rcBuildPolyMesh(&ctx, contours, 3, mesh)) return false;
			if (!mesh.npolys) continue;
			std::vector<int> triangles;
			for (int i = 0; i < mesh.npolys; ++i)
				triangles.insert(triangles.end(), mesh.polys + i * 6, mesh.polys + i * 6 + 3);
			nlohmann::json tile = {{"min", mesh.bmin}, {"max", mesh.bmax},
				{"vertices", std::vector<int>(mesh.verts, mesh.verts + mesh.nverts * 3)}, {"triangles", triangles}};
			if (side) {
				tile["x"] = x;
				tile["z"] = z;
				impl->source["tiles"].push_back(std::move(tile));
			} else {
				tile["version"] = 1;
				tile["cell"] = cs;
				impl->source = std::move(tile);
			}
		}
	}
	if (!impl->source.is_object()) return false;
	if (!impl->initialize()) return false;
	m_impl = std::move(impl);
	return true;
}

SharedPtr<NavMeshData> NavMeshSurface::buildNavMesh()
{
	auto result = m_data ? m_data : makeShared<NavMeshData>();
	if (!result->bake(*this)) return {};
	m_data = result;
	return result;
}

SharedPtr<NavMeshPath> NavMeshData::calculatePath(Vector3 start, Vector3 end) const
{
	if (!m_impl) return {};
	auto& query = m_impl->query;
	dtQueryFilter filter;
	float extents[] = {0.6f, 2.f, 0.6f};
	dtPolyRef a{}, b{};
	if (dtStatusFailed(query.findNearestPoly(start.v, extents, &filter, &a, start.v)) || !a ||
		dtStatusFailed(query.findNearestPoly(end.v, extents, &filter, &b, end.v)) || !b) return {};
	dtPolyRef corridor[1024];
	int count = 0;
	auto status = query.findPath(a, b, start.v, end.v, &filter, corridor, &count, 1024);
	if (dtStatusFailed(status) || !count || corridor[count - 1] != b) return {};
	float points[1024 * 3];
	int n = 0;
	status = query.findStraightPath(start.v, end.v, corridor, count, points, nullptr, nullptr, &n, 1024);
	if (dtStatusFailed(status) || dtStatusDetail(status, DT_BUFFER_TOO_SMALL) || !n) return {};
	auto path = makeShared<NavMeshPath>();
	for (int i = 0; i < n; ++i) path->m_corners.emplace_back(points[i*3], points[i*3+1], points[i*3+2]);
	return path;
}

void NavMeshData::draw(Gizmos* gizmos) const
{
	if (!gizmos || !m_impl) return;
	const dtNavMesh& mesh = m_impl->mesh;
	const auto previousColor = gizmos->color;
	const bool previousDepth = gizmos->depthTest;
	const Color surface = Color::bytes(40, 196, 225, 155);
	const Color edge = Color::bytes(0, 0, 0, 70);
	const Color tileBorder = Color::bytes(255, 255, 255, 210);
	for (int t = 0; t < mesh.getMaxTiles(); ++t) {
		const auto* tile = mesh.getTile(t);
		if (!tile->header) continue;
		auto vertex = [&](int index) {
			auto* v = tile->verts + index * 3;
			return Vector3{v[0], v[1], v[2]};
		};
		for (int i = 0; i < tile->header->polyCount; ++i) {
			const auto& poly = tile->polys[i];
			const Vector3 points[] = {vertex(poly.verts[0]), vertex(poly.verts[1]), vertex(poly.verts[2])};
			// Draw the translucent surface before the editor's overlay lines.
			gizmos->depthTest = true;
			gizmos->color = surface;
			gizmos->drawTriangle(points[0], points[1], points[2]);
			gizmos->depthTest = false;
			for (int j = 0; j < 3; ++j) {
				const auto neighbor = poly.neis[j];
				const bool border = (neighbor & DT_EXT_LINK) != 0;
				// Detour stores local neighbors as one-based indices. Blend each shared edge once.
				if (!border && neighbor && neighbor <= i) continue;
				gizmos->color = border ? tileBorder : edge;
				gizmos->drawLine(points[j], points[(j + 1) % 3]);
			}
		}
	}
	gizmos->color = previousColor;
	gizmos->depthTest = previousDepth;
}

void NavMeshAgent::resetPath()
{
	m_next = 0;
	m_path.reset();
}

bool NavMeshAgent::setDestination(Vector3 target)
{
	resetPath();
	for (auto* node = getNode(); node; node = node->parent()) {
		auto* surface = node->getComponent<NavMeshSurface>();
		if (surface && surface->getNavMeshData()) {
			m_path = surface->getNavMeshData()->calculatePath(position(getNode()), target);
			return getHasPath();
		}
	}
	return false;
}

float NavMeshAgent::getRemainingDistance() const
{
	if (!getNode() || !getHasPath()) return 0;
	auto from = position(getNode());
	float total = 0;
	for (int i = m_next; i < m_path->getCornerCount(); ++i) {
		total += distanceXZ(from, m_path->getCorner(i));
		from = m_path->getCorner(i);
	}
	return total;
}

void NavMeshAgent::drawPath(Gizmos* gizmos) const
{
	if (!getNode() || !gizmos || !getHasPath()) return;
	auto from = position(getNode());
	for (int i = m_next; i < m_path->getCornerCount(); ++i) {
		gizmos->drawLine(from, m_path->getCorner(i));
		from = m_path->getCorner(i);
	}
}

void NavMeshAgent::onSceneSet(Scene* scene)
{
	if (scene) agents.insert(this);
	else {
		agents.erase(this);
		m_driving = false;
		resetPath();
	}
}

void NavMeshAgent::step(Node* root, float deltaTime)
{
	NB3D_PROFILE_SCOPE(Navigation);
	if (!root || !(deltaTime > 0)) return;
	for (auto* agent : agents)
		if (root->contains(agent->getNode())) agent->advance(deltaTime);
}

void NavMeshAgent::advance(float dt)
{
	auto* node = getNode();
	auto* controller = node->getComponent<CharacterController>();
	// Jolt retains horizontal velocity without an explicit final move request.
	if (!m_driving && (isStopped || !getHasPath())) return;
	auto current = position(node);
	while (!isStopped && getHasPath()) {
		auto target = m_path->getCorner(m_next);
		float d = distanceXZ(current, target);
		float stop = m_next + 1 == m_path->getCornerCount() ? std::max(0.f, stoppingDistance) : 0.f;
		if (d <= stop + 0.005f) {
			++m_next;
			continue;
		}
		float factor = std::min(std::max(speed, 0.f) * dt, d - stop) / d;
		Vector3 move{(target.x-current.x)*factor, 0, (target.z-current.z)*factor};
		if (controller) {
			controller->move(move);
			m_driving = true;
		} else {
			current.x += move.x;
			current.z += move.z;
			current.y += (target.y-current.y)*factor;
			node->setPosition(node->parent() ? node->parent()->worldMatrix().inverse().transformPoint(current) : current);
		}
		return;
	}
	if (m_driving && controller) controller->move({0, 0, 0});
	m_driving = false;
}
