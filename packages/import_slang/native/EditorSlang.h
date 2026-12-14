#pragma once
#include "Buffer.h"
#include "EditorSlang.generated.h"

VibeClass()
class EditorSlang
{
	GENERATED_BODY()
public:
	VibeFunction()
	static std::string version();

	VibeFunction()
	static SharedPtr<Buffer> compile(Buffer* request);
	VibeFunction()
	static void setDxcDirectory(std::string directory);
};
