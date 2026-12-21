#pragma once
#include "Buffer.h"
#include "EditorSlang.generated.h"

NB3DClass()
class EditorSlang
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static std::string version();

	NB3DFunction()
	static SharedPtr<Buffer> compile(Buffer* request);
	NB3DFunction()
	static void setDxcDirectory(std::string directory);
};
