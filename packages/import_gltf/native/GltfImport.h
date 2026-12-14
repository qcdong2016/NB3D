#pragma once
#include "Ptr.h"
#include "Reflect.h"
#include <string>
#include "GltfImport.generated.h"

VibeClass()
class GltfImport : public RefCounted
{
	GENERATED_BODY()
public:
	VibeFunction()
	static void cook(std::string source, std::string output);
};
