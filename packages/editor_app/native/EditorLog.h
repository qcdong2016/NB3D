#pragma once
#include "EditorLog.generated.h"
#include <string>
#include <vector>

NB3DClass()
class EditorLog
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static void start();
	NB3DFunction()
	static std::vector<std::string> drain();
};
