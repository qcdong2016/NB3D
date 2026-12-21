#pragma once
#include "Buffer.h"
#include <string>
#include <vector>
#include "Filesystem.generated.h"

NB3DClass()
class Filesystem
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static std::string readText(std::string path);
	NB3DFunction()
	static bool writeText(std::string path, std::string text);
	NB3DFunction()
	static SharedPtr<Buffer> readBytes(std::string path);
	NB3DFunction()
	// With markDirectories, directory paths end in a slash.
	static std::vector<std::string> list(std::string path, bool markDirectories = false);
	NB3DFunction()
	static bool isDirectory(std::string path);
	NB3DFunction()
	static bool isEmptyDirectory(std::string path);

	NB3DFunction()
	static std::string absolutePath(std::string path);
	NB3DFunction()
	static std::string pathKind(std::string path);
	NB3DFunction()
	static std::string currentDirectory();
	NB3DFunction()
	static std::string preferenceDirectory(std::string organization, std::string application);
	NB3DFunction()
	static bool setCurrentDirectory(std::string path);
	NB3DFunction()
	static bool createDirectory(std::string path, bool recursive = false);
	NB3DFunction()
	static bool copyFile(std::string source, std::string destination);
	NB3DFunction()
	static bool rename(std::string source, std::string destination);
	NB3DFunction()
	static bool remove(std::string path);
	NB3DFunction()
	static std::string contentHash(std::string path);
	NB3DFunction()
	static std::string randomToken();
	NB3DFunction()
	static std::string chooseDirectory();
};
