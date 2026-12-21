#pragma once
#include "Ptr.h"
#include <string>
#include "Resource.generated.h"

NB3DClass({ Constructible: false })
class Resource : public RefCounted
{
	GENERATED_BODY()
public:
	const std::string& Path() const { return path_; }
	NB3DFunction()
	std::string assetPath() const { return Path(); }
	virtual bool load(const std::string& path) = 0;

protected:
	explicit Resource(std::string path) : path_(std::move(path)) {}

	std::string path_;
};
