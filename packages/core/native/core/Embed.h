#pragma once
#include <cstddef>

struct NB3DEmbed {
	const char* name;
	const char* data;
	size_t size;
};

struct NB3DEmbedNode {
	const NB3DEmbed* item;
	NB3DEmbedNode* next;
};

void nb3dEmbedAdd(NB3DEmbedNode* node);
const NB3DEmbed* nb3dEmbedFind(const char* name);

#define EMBED(name, path) extern const NB3DEmbed name;
