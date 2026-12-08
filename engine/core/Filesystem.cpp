#include "Filesystem.h"
#include <filesystem>
#include <fstream>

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

Buffer* Filesystem::readBytes(std::string path)
{
	std::ifstream in(path, std::ios::binary);
	if (!in)
		return nullptr;
	auto* b = new Buffer;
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
