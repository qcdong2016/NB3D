#pragma once
#include "Ptr.h"
#include "Reflect.h"
#include <string>
#include "GltfImport.generated.h"

NB3DClass()
class GltfImport : public RefCounted
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static void cook(std::string source, std::string output);
};
