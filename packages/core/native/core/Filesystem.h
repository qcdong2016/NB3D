#pragma once
#include "Buffer.h"
#include <string>
#include <vector>
#include "Filesystem.generated.h"

VibeClass()
class Filesystem
{
	GENERATED_BODY()
public:
	VibeFunction()
	static std::string readText(std::string path);
	VibeFunction()
	static bool writeText(std::string path, std::string text);
	VibeFunction()
	static SharedPtr<Buffer> readBytes(std::string path);
	VibeFunction()
	// With markDirectories, directory paths end in a slash.
	static std::vector<std::string> list(std::string path, bool markDirectories = false);
	VibeFunction()
	static bool isDirectory(std::string path);
	VibeFunction()
	static bool isEmptyDirectory(std::string path);

	VibeFunction()
	static std::string absolutePath(std::string path);
	VibeFunction()
	static std::string pathKind(std::string path);
	VibeFunction()
	static std::string currentDirectory();
	VibeFunction()
	static std::string preferenceDirectory(std::string organization, std::string application);
	VibeFunction()
	static bool setCurrentDirectory(std::string path);
	VibeFunction()
	static bool createDirectory(std::string path, bool recursive = false);
	VibeFunction()
	static bool copyFile(std::string source, std::string destination);
	VibeFunction()
	static bool rename(std::string source, std::string destination);
	VibeFunction()
	static bool remove(std::string path);
	VibeFunction()
	static std::string contentHash(std::string path);
	VibeFunction()
	static std::string randomToken();
	VibeFunction()
	static std::string chooseDirectory();
};
