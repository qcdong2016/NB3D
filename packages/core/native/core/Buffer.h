#pragma once
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>
#include "Ptr.h"
#include "Buffer.generated.h"

NB3DClass()
class Buffer : public RefCounted
{
	GENERATED_BODY()
public:
	std::vector<uint8_t> buf;
	size_t pos = 0;
	bool err = false;
	NB3DFunction()
	void writeVarint(uint64_t v);
	NB3DFunction()
	uint64_t readVarint();
	NB3DFunction()
	void writeString(std::string_view s);
	NB3DFunction()
	std::string readString();
	NB3DFunction()
	SharedPtr<Buffer> readBytes();
	NB3DFunction()
	void writeBytes(Buffer* other);
	NB3DFunction()
	void append(Buffer* other);
	NB3DFunction()
	void writeU16(unsigned v);
	NB3DFunction()
	void writeU32(unsigned v);
	NB3DFunction()
	uint64_t readU16();
	NB3DFunction()
	uint64_t readU32();
	NB3DFunction()
	uint64_t size() const;
	NB3DFunction({ Name: "toBytes", Return: "std::span<const uint8_t>",
		Call: "std::span<const uint8_t>(self->buf)" });
};
