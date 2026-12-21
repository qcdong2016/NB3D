#pragma once
#include "Reflect.h"
#include "ObjImport.generated.h"
#include <string>
#include <vector>

NB3DClass()
class ObjImport
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static std::vector<double> cook(std::string source, std::string output);
};
