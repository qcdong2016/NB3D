#pragma once
#include "Ptr.h"
#include <string>

class Resource : public RefCounted
{
public:
	const std::string& Path() const { return path_; }
	virtual bool load(const std::string& path) = 0;

protected:
	explicit Resource(std::string path) : path_(std::move(path)) {}

	std::string path_;
};
