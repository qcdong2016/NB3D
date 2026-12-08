#pragma once
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>
#include "Buffer.generated.h"

VibeClass()
class Buffer
{
	GENERATED_BODY()
public:
	std::vector<uint8_t> buf;
	size_t pos = 0;
	bool err = false;
	VibeFunction()
	void writeVarint(uint64_t v);
	VibeFunction()
	uint64_t readVarint();
	VibeFunction()
	void writeString(std::string_view s);
	VibeFunction()
	std::string readString();
	VibeFunction()
	Buffer* readBytes();
	VibeFunction()
	void writeBytes(const Buffer& o);
	VibeFunction()
	void append(const Buffer& o);
	VibeFunction()
	void writeU16(unsigned v);
	VibeFunction()
	void writeU32(unsigned v);
	VibeFunction()
	uint64_t readU16();
	VibeFunction()
	uint64_t readU32();
	VibeFunction()
	uint64_t size() const;
};
