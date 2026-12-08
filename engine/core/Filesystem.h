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
	static Buffer* readBytes(std::string path);
	VibeFunction()
	// With markDirectories, directory paths end in a slash.
	static std::vector<std::string> list(std::string path, bool markDirectories = false);
	VibeFunction()
	static bool isDirectory(std::string path);
};
