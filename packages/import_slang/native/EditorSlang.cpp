#include "EditorSlang.h"
#include <slang.h>
#include <slang-com-ptr.h>
#include <atomic>
#include <cstring>
#include <filesystem>
#include <stdexcept>
#include <unordered_map>

namespace {

using Slang::ComPtr;
using FileContents = std::unordered_map<std::string, std::string>;

std::filesystem::path utf8Path(std::string_view path)
{
	return std::filesystem::path(std::u8string(path.begin(), path.end()));
}

std::string normalizedPath(std::string_view path)
{
	const auto result = utf8Path(path).lexically_normal().generic_u8string();
	return std::string(result.begin(), result.end());
}

class SourceFiles final : public ISlangFileSystem
{
public:
	FileContents contents;

	void* SLANG_MCALL castAs(const SlangUUID& guid) noexcept override
	{
		for (const auto& supported : {getTypeGuid(), ISlangCastable::getTypeGuid(), ISlangUnknown::getTypeGuid()})
			if (!std::memcmp(&guid, &supported, sizeof(guid))) return static_cast<ISlangFileSystem*>(this);
		return nullptr;
	}

	SlangResult SLANG_MCALL queryInterface(const SlangUUID& guid, void** out) noexcept override
	{
		*out = castAs(guid);
		if (!*out) return SLANG_E_NO_INTERFACE;
		addRef();
		return SLANG_OK;
	}

	uint32_t SLANG_MCALL addRef() noexcept override { return ++refs; }
	uint32_t SLANG_MCALL release() noexcept override
	{
		const auto remaining = --refs;
		if (!remaining) delete this;
		return remaining;
	}

	SlangResult SLANG_MCALL loadFile(const char* path, ISlangBlob** out) noexcept override
	{
		*out = nullptr;
		try
		{
			const auto file = contents.find(normalizedPath(path));
			if (file == contents.end()) return SLANG_E_NOT_FOUND;
			*out = slang_createBlob(file->second.data(), file->second.size());
			return *out ? SLANG_OK : SLANG_FAIL;
		}
		catch (...) { return SLANG_FAIL; }
	}

private:
	std::atomic_uint32_t refs{};
};

std::string_view text(ISlangBlob* blob)
{
	if (!blob || !blob->getBufferSize()) return {};
	auto value = std::string_view(static_cast<const char*>(blob->getBufferPointer()), blob->getBufferSize());
	while (!value.empty() && value.back() == '\0') value.remove_suffix(1);
	return value;
}

void check(bool ok, const char* message, ISlangBlob* diagnostics = nullptr)
{
	if (!ok)
	{
		const auto detail = text(diagnostics);
		throw std::runtime_error(detail.empty() ? message : std::string(detail));
	}
}

slang::IGlobalSession& globalSession()
{
	static thread_local ComPtr<slang::IGlobalSession> global;
	if (!global)
		check(SLANG_SUCCEEDED(slang::createGlobalSession(global.writeRef())), "Could not initialize Slang");
	return *global.get();
}

uint64_t listSize(Buffer& request)
{
	const auto size = request.readVarint();
	check(!request.err && size <= request.buf.size() - request.pos, "Invalid Slang request list");
	return size;
}

std::vector<std::string> strings(Buffer& request)
{
	const auto size = listSize(request);
	std::vector<std::string> result;
	result.reserve(size);
	for (uint64_t i = 0; i < size; ++i) result.push_back(request.readString());
	check(!request.err, "Invalid Slang request strings");
	return result;
}

}

std::string EditorSlang::version()
{
	return spGetBuildTagString();
}

void EditorSlang::setDxcDirectory(std::string directory)
{
	globalSession().setDownstreamCompilerPath(SLANG_PASS_THROUGH_DXC, directory.c_str());
}

SharedPtr<Buffer> EditorSlang::compile(Buffer* request)
{
	check(request, "Missing Slang request");
	Buffer input;
	input.buf = request->buf;
	const auto path = input.readString();
	const auto name = input.readString();
	const auto searchPaths = strings(input);
	const auto formats = strings(input);
	auto& global = globalSession();
	std::vector<slang::TargetDesc> targets;
	for (const auto& format : formats)
	{
		slang::TargetDesc target{};
		if (format == "spirv")
		{
			target.format = SLANG_SPIRV;
			target.profile = global.findProfile("spirv_1_3");
		}
		else if (format == "metal") target.format = SLANG_METAL;
		else if (format == "dxbc")
		{
			target.format = SLANG_DXBC;
			target.profile = global.findProfile("sm_5_1");
		}
		else if (format == "dxil")
		{
			target.format = SLANG_DXIL;
			target.profile = global.findProfile("sm_6_0");
		}
		else throw std::runtime_error("Unsupported Slang target: " + format);
		targets.push_back(target);
	}
	check(!targets.empty(), "At least one Slang target is required");

	auto sources = ComPtr<SourceFiles>(new SourceFiles);
	const auto sourceCount = listSize(input);
	for (uint64_t i = 0; i < sourceCount; ++i)
	{
		const auto sourcePath = input.readString();
		auto content = input.readString();
		sources->contents.emplace(normalizedPath(sourcePath), std::move(content));
	}
	const auto source = sources->contents.find(normalizedPath(path));
	check(source != sources->contents.end(), "Slang source file was not supplied");

	const auto macroCount = listSize(input);
	std::vector<std::pair<std::string, std::string>> definitions;
	for (uint64_t i = 0; i < macroCount; ++i)
	{
		auto key = input.readString();
		definitions.emplace_back(std::move(key), input.readString());
	}
	check(!input.err && input.pos == input.buf.size(), "Invalid Slang request");

	std::vector<slang::PreprocessorMacroDesc> defines;
	for (const auto& [name, value] : definitions) defines.push_back({name.c_str(), value.c_str()});
	std::vector<const char*> paths;
	for (const auto& directory : searchPaths) paths.push_back(directory.c_str());

	slang::SessionDesc description{};
	description.targets = targets.data();
	description.targetCount = targets.size();
	description.defaultMatrixLayoutMode = SLANG_MATRIX_LAYOUT_COLUMN_MAJOR;
	description.searchPaths = paths.data();
	description.searchPathCount = paths.size();
	description.preprocessorMacros = defines.data();
	description.preprocessorMacroCount = defines.size();
	description.fileSystem = sources.get();

	ComPtr<slang::ISession> session;
	check(SLANG_SUCCEEDED(global.createSession(description, session.writeRef())), "Could not create Slang session");
	const auto moduleName = utf8Path(source->first).stem().u8string();
	ComPtr<slang::IBlob> diagnostics;
	auto* module = session->loadModuleFromSourceString(reinterpret_cast<const char*>(moduleName.c_str()),
		source->first.c_str(), source->second.c_str(), diagnostics.writeRef());
	check(module, "Could not load Slang source", diagnostics.get());

	const bool named = !name.empty();
	const auto count = named ? 1 : module->getDefinedEntryPointCount();
	auto result = makeShared<Buffer>();
	result->writeVarint(count);
	for (SlangInt index = 0; index < count; ++index)
	{
		ComPtr<slang::IEntryPoint> point;
		const auto status = named ? module->findEntryPointByName(name.c_str(), point.writeRef()) :
			module->getDefinedEntryPoint(static_cast<SlangInt32>(index), point.writeRef());
		check(SLANG_SUCCEEDED(status), "Could not resolve Slang entry point");
		slang::IComponentType* parts[] = {module, point.get()};
		ComPtr<slang::IComponentType> program, linked;
		auto combined = session->createCompositeComponentType(parts, 2, program.writeRef(), diagnostics.writeRef());
		check(SLANG_SUCCEEDED(combined), "Could not compose Slang program", diagnostics.get());
		auto link = program->link(linked.writeRef(), diagnostics.writeRef());
		check(SLANG_SUCCEEDED(link), "Could not link Slang program", diagnostics.get());

		result->writeString(point->getFunctionReflection()->getName());
		result->writeVarint(formats.size());
		for (size_t target = 0; target < formats.size(); ++target)
		{
			ComPtr<slang::IBlob> code, reflection;
			auto status = linked->getEntryPointCode(0, target, code.writeRef(), diagnostics.writeRef());
			check(SLANG_SUCCEEDED(status) && code && code->getBufferSize(), "Could not generate shader", diagnostics.get());
			auto* layout = linked->getLayout(target, diagnostics.writeRef());
			check(layout && SLANG_SUCCEEDED(layout->toJson(reflection.writeRef())), "Could not reflect shader", diagnostics.get());
			const auto* data = static_cast<const uint8_t*>(code->getBufferPointer());
			const auto size = code->getBufferSize();
			result->writeString(formats[target]);
			result->writeVarint(size);
			result->buf.insert(result->buf.end(), data, data + size);
			result->writeString(text(reflection.get()));
		}
	}
	return result;
}

void import_slang_init(class App&) {}
