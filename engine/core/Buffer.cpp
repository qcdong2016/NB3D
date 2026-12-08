#include "Buffer.h"

void Buffer::writeVarint(uint64_t v)
{
	while (v >= 0x80)
	{
		buf.push_back(static_cast<uint8_t>(v) | 0x80);
		v >>= 7;
	}
	buf.push_back(static_cast<uint8_t>(v));
}

uint64_t Buffer::readVarint()
{
	if (err)
		return 0;
	uint64_t x = 0;
	unsigned s = 0;
	while (pos < buf.size())
	{
		uint8_t c = buf[pos++];
		if (c < 0x80)
		{
			if (s > 63)
			{
				err = true;
				return 0;
			}
			return x | (uint64_t(c) << s);
		}
		x |= uint64_t(c & 0x7f) << s;
		s += 7;
	}
	err = true;
	return 0;
}

void Buffer::writeString(std::string_view s)
{
	writeVarint(s.size());
	buf.insert(buf.end(), s.begin(), s.end());
}

std::string Buffer::readString()
{
	uint64_t n = readVarint();
	if (err || pos + n > buf.size())
	{
		err = true;
		return {};
	}
	std::string s(reinterpret_cast<const char*>(buf.data() + pos), static_cast<size_t>(n));
	pos += static_cast<size_t>(n);
	return s;
}

Buffer* Buffer::readBytes()
{
	uint64_t n = readVarint();
	auto* o = new Buffer();
	if (!err && pos + n <= buf.size())
	{
		o->buf.assign(buf.data() + pos, buf.data() + pos + static_cast<size_t>(n));
		pos += static_cast<size_t>(n);
	}
	else
		err = true;
	return o;
}

void Buffer::writeBytes(const Buffer& o)
{
	writeVarint(o.buf.size());
	buf.insert(buf.end(), o.buf.begin(), o.buf.end());
}

void Buffer::append(const Buffer& o)
{
	buf.insert(buf.end(), o.buf.begin(), o.buf.end());
}

void Buffer::writeU16(unsigned v)
{
	buf.push_back((uint8_t)v);
	buf.push_back((uint8_t)(v >> 8));
}

void Buffer::writeU32(unsigned v)
{
	writeU16(v);
	writeU16(v >> 16);
}

uint64_t Buffer::readU16()
{
	if (err || pos + 2 > buf.size())
	{
		err = true;
		return 0;
	}
	uint64_t v = buf[pos] | (uint64_t(buf[pos + 1]) << 8);
	pos += 2;
	return v;
}

uint64_t Buffer::readU32()
{
	uint64_t lo = readU16();
	uint64_t hi = readU16();
	return lo | (hi << 16);
}

uint64_t Buffer::size() const
{
	return buf.size();
}
