#pragma once
#include <cstddef>

struct VibeEmbed {
	const char* name;
	const char* data;
	size_t size;
};

struct VibeEmbedNode {
	const VibeEmbed* item;
	VibeEmbedNode* next;
};

void vibeEmbedAdd(VibeEmbedNode* node);
const VibeEmbed* vibeEmbedFind(const char* name);

#define EMBED(name, path) extern const VibeEmbed name;
