#pragma once
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>
#include "Ptr.h"
#include "Buffer.generated.h"

VibeClass()
class Buffer : public RefCounted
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
	SharedPtr<Buffer> readBytes();
	VibeFunction()
	void writeBytes(Buffer* other);
	VibeFunction()
	void append(Buffer* other);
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
	VibeFunction({ Name: "toBytes", Return: "std::span<const uint8_t>",
		Call: "std::span<const uint8_t>(self->buf)" });
};
