#include "Profiler.h"
#include "Navigation.h"
#include "App.h"
#include "BoxCollider.h"
#include "CapsuleCollider.h"
#include "SphereCollider.h"
#include "MeshCollider.h"
#include "TerrainCollider.h"
#include "StaticMeshRenderer.h"
#include "Terrain.h"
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
constexpr int navMeshVersion = 3;

Node* documentRoot(Node* node)
{
	while (node->parent() && node->parent() != node->getScene()) node = node->parent();
	return node;
}

NavMeshData* sceneNavigation(Node* node)
{
	if (!node->editorVisible()) return nullptr;
	auto* surface = node->getComponent<NavMeshSurface>();
	if (surface && surface->getCollectObjects() == CollectObjects::All && surface->getNavMeshData())
		return surface->getNavMeshData();
	for (int i = 0; i < node->childCount(); ++i)
		if (auto* data = sceneNavigation(node->child(i))) return data;
	return nullptr;
}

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

	int vertexCount() const { return int(vertices.size() / 3); }

	void vertex(const Matrix& transform, const Vector3& point)
	{
		const auto p = transform.transformPoint(point);
		vertices.insert(vertices.end(), {p.x, p.y, p.z});
	}

	void triangle(int a, int b, int c, bool flip = false)
	{
		if (flip) std::swap(b, c);
		indices.insert(indices.end(), {a, b, c});
	}

	void mesh(const Mesh* source, Matrix transform)
	{
		if (!source || source->skinned()) return;
		const auto& points = source->positions();
		const auto& faces = source->indices();
		const int base = vertexCount();
		const bool flip = glm_mat4_det(transform.v) < 0.f;
		for (const auto& point : points) vertex(transform, point);
		for (const auto& part : source->subMeshes) {
			const size_t end = size_t(part.first) + part.count;
			if (end > faces.size()) continue;
			for (size_t i = part.first; i + 2 < end; i += 3) {
				const auto a = faces[i], b = faces[i + 1], c = faces[i + 2];
				if (a < points.size() && b < points.size() && c < points.size())
					triangle(base + a, base + b, base + c, flip);
			}
		}
	}

	void terrain(const Terrain& terrain, Matrix transform)
	{
		const int width = terrain.cellsX() + 1, depth = terrain.cellsZ() + 1;
		const auto samples = terrain.getHeightSamples();
		if (width < 2 || depth < 2 || samples.size() != size_t(width) * depth) return;
		const int base = vertexCount();
		const bool flip = glm_mat4_det(transform.v) < 0.f;
		const float spacing = terrain.spacing();
		// Match TerrainCollider's diagonal and include shared edge samples from both tiles.
		for (int z = 0; z < depth; ++z) {
			for (int x = 0; x < width; ++x) {
				const int i = z * width + x;
				vertex(transform, {x * spacing, samples[i], z * spacing});
				if (x + 1 == width || z + 1 == depth) continue;
				const int a = base + i, b = a + width;
				triangle(a, b, b + 1, flip);
				triangle(a, b + 1, a + 1, flip);
			}
		}
	}

	void box(const Matrix& transform, const Vector3& size)
	{
		const int base = vertexCount();
		for (int j = 0; j < 8; ++j) {
			Vector3 p;
			for (int k = 0; k < 3; ++k) p.v[k] = std::max(size.v[k], 0.001f) * ((j & (1 << k)) ? 0.5f : -0.5f);
			vertex(transform, p);
		}
		for (int index : {2,6,7, 2,7,3, 0,1,5, 0,5,4, 0,4,6, 0,6,2, 1,3,7, 1,7,5, 0,2,3, 0,3,1, 4,5,7, 4,7,6})
			indices.push_back(base + index);
	}

	void capsule(const Matrix& transform, float radius, float halfCylinder, float voxel)
	{
		radius = std::max(radius, 0.001f);
		// Approximate round shapes at voxel resolution and bound the cost of large primitives.
		const int rings = int(std::clamp(std::ceil(0.8f * std::sqrt(radius / voxel)), 3.f, 24.f));
		const int sides = rings * 4;
		const int bottom = vertexCount();
		vertex(transform, {0, -radius - halfCylinder, 0});
		int previous = -1;
		for (int sign : {-1, 1}) {
			for (int row = 0; row < rings; ++row) {
				const int i = sign < 0 ? row + 1 - rings : row;
				if (sign > 0 && i == 0 && halfCylinder == 0) continue;
				const float angle = float(GLM_PI_2) * i / rings;
				const float r = radius * std::cos(angle);
				const float y = radius * std::sin(angle) + sign * halfCylinder;
				const int current = vertexCount();
				for (int j = 0; j < sides; ++j) {
					const float a = 2.f * float(GLM_PI) * j / sides;
					vertex(transform, {r * std::cos(a), y, r * std::sin(a)});
					const int k = (j + 1) % sides;
					if (previous < 0) triangle(bottom, current + j, current + k);
					else {
						triangle(previous + j, current + j, current + k);
						triangle(previous + j, current + k, previous + k);
					}
				}
				previous = current;
			}
		}
		const int top = vertexCount();
		vertex(transform, {0, radius + halfCylinder, 0});
		for (int j = 0; j < sides; ++j) triangle(top, previous + (j + 1) % sides, previous + j);
	}

	void collect(Node* node, const NavMeshSurface& surface)
	{
		if (!node->editorVisible() || node->getComponent<Rigidbody>() || node->getComponent<NavMeshAgent>() ||
			node->getComponent<CharacterController>()) return;
		if (uint32_t(surface.layerMask) & (1u << node->layer())) {
			const Matrix world = node->worldMatrix();
			const bool physics = surface.getUseGeometry() == NavMeshCollectGeometry::PhysicsColliders;
			if (auto* ground = node->getComponent<Terrain>()) {
				auto* collider = physics ? node->getComponent<TerrainCollider>() : nullptr;
				if (!collider || !collider->isTrigger())
					terrain(*ground, collider ? world * Matrix::translate(collider->center) : world);
			}
			for (int i = 0; i < node->componentCount(); ++i) {
				auto* component = node->component(i);
				if (!physics) {
					if (auto* renderer = dynamic_cast<StaticMeshRenderer*>(component)) mesh(renderer->GetMesh(), world);
					continue;
				}
				auto* collider = dynamic_cast<Collider*>(component);
				if (!collider || collider->isTrigger()) continue;
				if (auto* shape = dynamic_cast<MeshCollider*>(collider)) {
					mesh(shape->getSourceMesh(), world * Matrix::translate(shape->center));
					continue;
				}
				// Jolt primitive dimensions are world units and use the node's local Euler rotation.
				const auto r = node->euler();
				const auto transform = Matrix::translate(position(node)) * Matrix::rotateY(r.y) *
					Matrix::rotateX(r.x) * Matrix::rotateZ(r.z) * Matrix::translate(collider->center);
				if (auto* shape = dynamic_cast<BoxCollider*>(collider)) box(transform, shape->size);
				else if (auto* shape = dynamic_cast<SphereCollider*>(collider)) capsule(transform, shape->radius, 0, surface.voxelSize);
				else if (auto* shape = dynamic_cast<CapsuleCollider*>(collider))
					capsule(transform, shape->radius, std::max(shape->height * 0.5f - shape->radius, 0.001f), surface.voxelSize);
			}
		}
		// Layer filtering is per object, never inherited from the parent.
		for (int i = 0; i < node->childCount(); ++i) collect(node->child(i), surface);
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
		if (source.at("version") != navMeshVersion) return false;
		if (source.at("tileSize") == 0) {
			if (!addTile(source, 0)) return false;
		} else {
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
		// Only non-planar tiles need additional surface samples inside the coarse polygons.
		std::vector<unsigned int> detailMeshes;
		std::vector<float> detailVerts;
		std::vector<unsigned char> detailTris;
		if (tile.contains("detail")) {
			const auto& detail = tile.at("detail");
			detail.at("meshes").get_to(detailMeshes);
			detail.at("vertices").get_to(detailVerts);
			detail.at("triangles").get_to(detailTris);
			if (detailMeshes.size() != size_t(p.polyCount) * 4) return false;
			for (float v : detailVerts) if (!(std::abs(v) < 1e7f)) return false;
			size_t nv = 0, nt = 0;
			for (int i = 0; i < p.polyCount; ++i) {
				const auto* d = &detailMeshes[i * 4];
				if (d[0] != nv || d[2] != nt || d[1] < 3 || d[1] > 255 || !d[3] || d[3] > 255) return false;
				nv += d[1];
				nt += d[3];
				if (nv * 3 > detailVerts.size() || nt * 4 > detailTris.size()) return false;
				for (size_t j = d[2]; j < nt; ++j)
					for (int k = 0; k < 3; ++k) if (detailTris[j*4+k] >= d[1]) return false;
			}
			if (nv * 3 != detailVerts.size() || nt * 4 != detailTris.size()) return false;
			p.detailMeshes = detailMeshes.data();
			p.detailVerts = detailVerts.data();
			p.detailVertsCount = int(nv);
			p.detailTris = detailTris.data();
			p.detailTriCount = int(nt);
		}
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
	auto* root = surface.getNode();
	if (!root) return false;
	if (surface.getCollectObjects() == CollectObjects::All) root = documentRoot(root);
	const float cs = surface.voxelSize, ch = cs / 2;
	if (!(cs >= 0.05f && cs <= 1 && surface.agentRadius > 0 && surface.agentRadius <= 5 &&
		surface.agentHeight >= 0.3f && surface.agentHeight <= 10 && surface.agentClimb >= 0 && surface.agentClimb <= 2 &&
		surface.agentSlope >= 0 && surface.agentSlope < 90)) return false;
	Geometry g;
	g.collect(root, surface);
	if (g.indices.empty()) return false;
	for (float v : g.vertices) if (!(std::abs(v) < 1e7f)) return false;
	float lo[3], hi[3];
	rcCalcBounds(g.vertices.data(), int(g.vertices.size()/3), lo, hi);
	// Flat render planes and level terrain still need a nonempty vertical interval.
	hi[1] += 2 * ch;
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
	// Recast uses a strict cosine comparison. A zero-degree slope must still allow a level floor.
	rcMarkWalkableTriangles(&ctx, std::max(surface.agentSlope, 0.02f), g.vertices.data(), nv, g.indices.data(), nt, areas.data());
	// Bin source triangles once. Include the erosion border on both sides of each seam.
	std::vector<std::vector<int>> bins(nx * nz);
	if (side) {
		const float size = side * cs;
		for (int i = 0; i < nt; ++i) {
			const auto* tri = &g.indices[i * 3];
			auto range = [&](int axis, int count) {
				const auto [a, b] = std::minmax({g.vertices[tri[0]*3+axis], g.vertices[tri[1]*3+axis], g.vertices[tri[2]*3+axis]});
				return std::pair{std::max(0, int((a - lo[axis] - border * cs) / size)),
					std::min(count - 1, int((b - lo[axis] + border * cs) / size))};
			};
			auto [x0, x1] = range(0, nx);
			auto [z0, z1] = range(2, nz);
			for (int z = z0; z <= z1; ++z)
				for (int x = x0; x <= x1; ++x) bins[z * nx + x].push_back(i);
		}
	}
	std::vector<int> indices;
	std::vector<unsigned char> tileAreas;
	auto impl = std::make_unique<Impl>();
	if (side) impl->source = {{"version", navMeshVersion}, {"cell", cs}, {"origin", lo}, {"tileSize", side},
		{"climb", surface.agentClimb}, {"tiles", nlohmann::json::array()}};
	for (int z = 0; z < nz; ++z) {
		for (int x = 0; x < nx; ++x) {
			float min[] = {lo[0], lo[1], lo[2]}, max[] = {hi[0], hi[1], hi[2]};
			if (side) {
				const auto& bin = bins[z * nx + x];
				if (bin.empty()) continue;
				indices.clear();
				tileAreas.clear();
				for (int i : bin) {
					const auto* tri = &g.indices[i * 3];
					indices.insert(indices.end(), tri, tri + 3);
					tileAreas.push_back(areas[i]);
				}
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
				!rcRasterizeTriangles(&ctx, g.vertices.data(), nv, side ? indices.data() : g.indices.data(),
					side ? tileAreas.data() : areas.data(), side ? int(tileAreas.size()) : nt, field, climb)) return false;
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
			rcPolyMeshDetail detail;
			if (!rcBuildPolyMeshDetail(&ctx, mesh, compact, cs * 6, ch * 2, detail)) return false;
			if (detail.nverts > 3 * mesh.npolys) {
				tile["detail"] = {
					{"meshes", std::vector<unsigned int>(detail.meshes, detail.meshes + detail.nmeshes * 4)},
					{"vertices", std::vector<float>(detail.verts, detail.verts + detail.nverts * 3)},
					{"triangles", std::vector<unsigned char>(detail.tris, detail.tris + detail.ntris * 4)}};
			}
			if (side) {
				tile["x"] = x;
				tile["z"] = z;
				impl->source["tiles"].push_back(std::move(tile));
			} else {
				tile["version"] = navMeshVersion;
				tile["tileSize"] = 0;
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
	dtPolyRef refs[1024];
	int n = 0;
	status = query.findStraightPath(start.v, end.v, corridor, count, points, nullptr, refs, &n, 1024,
		DT_STRAIGHTPATH_ALL_CROSSINGS);
	if (dtStatusFailed(status) || dtStatusDetail(status, DT_BUFFER_TOO_SMALL) || !n) return {};
	auto path = makeShared<NavMeshPath>();
	// A straight XZ segment can cross a hill. Sample the corridor polygon, never a
	// nearest surface that might belong to a bridge above the path.
	const float step = m_impl->source.at("cell").get<float>() * 3;
	auto append = [&](const Vector3& point) {
		auto& corners = path->m_corners;
		if (corners.size() >= 2) {
			const auto& from = corners[corners.size() - 2];
			const auto& mid = corners.back();
			const float length = distanceXZ(from, point);
			const float t = length > 0 ? distanceXZ(from, mid) / length : 0;
			if (t > 0 && t < 1 && std::abs(std::lerp(from.x, point.x, t) - mid.x) < 0.001f &&
				std::abs(std::lerp(from.z, point.z, t) - mid.z) < 0.001f &&
				std::abs(std::lerp(from.y, point.y, t) - mid.y) < 0.001f) corners.pop_back();
		}
		corners.push_back(point);
	};
	for (int i = 0; i < n; ++i) {
		Vector3 point{points[i*3], points[i*3+1], points[i*3+2]};
		if (i && i + 1 < n) {
			float y;
			if (dtStatusSucceed(query.getPolyHeight(refs[i], point.v, &y))) point.y = y;
		}
		if (i) {
			const auto from = path->m_corners.back();
			const int samples = int(std::ceil(distanceXZ(from, point) / step));
			for (int j = 1; j < samples; ++j) {
				const float t = float(j) / samples;
				Vector3 sample{std::lerp(from.x, point.x, t), 0, std::lerp(from.z, point.z, t)};
				float height;
				if (dtStatusSucceed(query.getPolyHeight(refs[i-1], sample.v, &height))) {
					sample.y = height;
					append(sample);
				}
			}
		}
		append(point);
	}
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
			const auto& detail = tile->detailMeshes[i];
			auto sample = [&](unsigned char index) {
				if (index < poly.vertCount) return points[index];
				const auto* p = &tile->detailVerts[(detail.vertBase + index - poly.vertCount) * 3];
				return Vector3{p[0], p[1], p[2]};
			};
			for (int j = 0; j < detail.triCount; ++j) {
				const auto* face = &tile->detailTris[(detail.triBase + j) * 4];
				gizmos->drawTriangle(sample(face[0]), sample(face[1]), sample(face[2]));
			}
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
	if (!getNode()) return false;
	// Prefer an enclosing surface. A scene-wide surface may also live on a sibling.
	NavMeshData* data = nullptr;
	for (auto* node = getNode(); node && !data; node = node->parent())
		if (auto* surface = node->getComponent<NavMeshSurface>()) data = surface->getNavMeshData();
	if (!data) data = sceneNavigation(documentRoot(getNode()));
	if (!data) return false;
	m_path = data->calculatePath(position(getNode()), target);
	return getHasPath();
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

class NavigationSystem final : public System
{
	void onUpdate(Game& game, UpdatePhase, double dt) override
	{
		NavMeshAgent::step(game.root(), static_cast<float>(dt));
	}
};

void navigation_init(App& app)
{
	app.registerSystem<NavigationSystem>({UpdatePhase::PreFixedUpdate});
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
