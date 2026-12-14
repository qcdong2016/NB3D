#include "Embed.h"
#include <cstring>

static VibeEmbedNode* g_head;

void vibeEmbedAdd(VibeEmbedNode* node)
{
	node->next = g_head;
	g_head = node;
}

const VibeEmbed* vibeEmbedFind(const char* name)
{
	if (!name)
		return nullptr;
	for (VibeEmbedNode* n = g_head; n; n = n->next)
	{
		if (n->item && n->item->name && std::strcmp(n->item->name, name) == 0)
			return n->item;
	}
	return nullptr;
}
