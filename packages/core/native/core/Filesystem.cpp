#include "Filesystem.h"
#include <SDL3/SDL.h>
#include <SDL3/SDL_dialog.h>
#include <array>
#include <chrono>
#include <condition_variable>
#include <filesystem>
#include <fstream>
#include <memory>
#include <mutex>
#include <random>
#include <sstream>

std::string Filesystem::readText(std::string path)
{
	std::ifstream in(path, std::ios::binary);
	if (!in)
		return {};
	return std::string(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
}

bool Filesystem::writeText(std::string path, std::string text)
{
	std::filesystem::path file(path);
	std::error_code ec;
	if (file.has_parent_path())
		std::filesystem::create_directories(file.parent_path(), ec);
	std::ofstream out(path, std::ios::binary | std::ios::trunc);
	if (!out)
		return false;
	out.write(text.data(), (std::streamsize)text.size());
	return (bool)out;
}

SharedPtr<Buffer> Filesystem::readBytes(std::string path)
{
	std::ifstream in(path, std::ios::binary);
	if (!in)
		return nullptr;
	auto b = makeShared<Buffer>();
	b->buf.assign(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
	return b;
}

std::vector<std::string> Filesystem::list(std::string path, bool markDirectories)
{
	std::vector<std::string> out;
	std::error_code ec;
	for (std::filesystem::directory_iterator it(path, ec), end; !ec && it != end; it.increment(ec))
	{
		std::error_code statusError;
		const bool directory = it->is_directory(statusError);
		if (statusError || (!directory && !it->is_regular_file(statusError)))
			continue;
		auto name = it->path().generic_string();
		if (markDirectories && directory) name.push_back('/');
		out.push_back(std::move(name));
	}
	return out;
}

bool Filesystem::isDirectory(std::string path)
{
	std::error_code ec;
	return std::filesystem::is_directory(path, ec);
}

bool Filesystem::isEmptyDirectory(std::string path)
{
	std::error_code ec;
	return std::filesystem::is_directory(std::filesystem::symlink_status(path, ec)) &&
		std::filesystem::is_empty(path, ec) && !ec;
}

std::string Filesystem::absolutePath(std::string path)
{
	if (path.empty()) return {};
	std::error_code ec;
	const auto absolute = std::filesystem::weakly_canonical(path, ec);
	if (ec) return {};
	if (absolute.is_absolute()) return absolute.generic_string();
	const auto rooted = std::filesystem::absolute(absolute, ec);
	return ec ? std::string{} : rooted.lexically_normal().generic_string();
}

std::string Filesystem::pathKind(std::string path)
{
	std::error_code ec;
	const auto status = std::filesystem::symlink_status(path, ec);
	if (std::filesystem::is_symlink(status)) return "symlink";
	if (std::filesystem::is_directory(status)) return "directory";
	if (std::filesystem::is_regular_file(status)) return "file";
	if (status.type() == std::filesystem::file_type::not_found) return "missing";
	return "other";
}

std::string Filesystem::currentDirectory()
{
	std::error_code ec;
	const auto directory = std::filesystem::current_path(ec);
	return ec ? std::string{} : directory.generic_string();
}

std::string Filesystem::preferenceDirectory(std::string organization, std::string application)
{
	std::unique_ptr<char, decltype(&SDL_free)> path(SDL_GetPrefPath(organization.c_str(), application.c_str()), SDL_free);
	return path ? std::filesystem::path(path.get()).generic_string() : std::string{};
}

bool Filesystem::setCurrentDirectory(std::string path)
{
	std::error_code ec;
	std::filesystem::current_path(path, ec);
	return !ec;
}

bool Filesystem::createDirectory(std::string path, bool recursive)
{
	std::error_code ec;
	return recursive ? std::filesystem::create_directories(path, ec) : std::filesystem::create_directory(path, ec);
}

bool Filesystem::copyFile(std::string source, std::string destination)
{
	std::error_code ec;
	return std::filesystem::copy_file(source, destination, ec);
}

bool Filesystem::rename(std::string source, std::string destination)
{
	std::error_code ec;
	std::filesystem::rename(source, destination, ec);
	return !ec;
}

bool Filesystem::remove(std::string path)
{
	std::error_code ec;
	return std::filesystem::remove(path, ec);
}

std::string Filesystem::contentHash(std::string path)
{
	std::ifstream in(path, std::ios::binary);
	if (!in) return {};
	uint64_t hash = 14695981039346656037ull;
	std::array<char, 65536> buffer;
	while (in.read(buffer.data(), buffer.size()) || in.gcount())
		for (std::streamsize i = 0; i < in.gcount(); ++i)
		{
			hash ^= static_cast<unsigned char>(buffer[static_cast<size_t>(i)]);
			hash *= 1099511628211ull;
		}
	if (in.bad() || !in.eof()) return {};
	std::ostringstream value;
	value << std::hex << hash;
	return value.str();
}

std::string Filesystem::randomToken()
{
	static std::random_device source;
	static constexpr char hex[] = "0123456789abcdef";
	std::string result;
	result.reserve(32);
	for (int i = 0; i < 16; ++i)
	{
		const unsigned byte = source() & 0xff;
		result += hex[byte >> 4];
		result += hex[byte & 0x0f];
	}
	return result;
}

std::string Filesystem::chooseDirectory()
{
	struct State
	{
		std::mutex mutex;
		std::condition_variable ready;
		std::string path;
		bool done = false;
	} state;
	SDL_ShowOpenFolderDialog([](void* userdata, const char* const* files, int) {
		auto* state = static_cast<State*>(userdata);
		std::lock_guard lock(state->mutex);
		if (files && *files) state->path = *files;
		state->done = true;
		state->ready.notify_one();
	}, &state, nullptr, nullptr, false);
	std::unique_lock lock(state.mutex);
	while (!state.done)
	{
		lock.unlock();
		SDL_PumpEvents();
		lock.lock();
		if (!state.done) state.ready.wait_for(lock, std::chrono::milliseconds(16));
	}
	return state.path;
}
