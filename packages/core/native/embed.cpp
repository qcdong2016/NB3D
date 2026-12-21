#include "Embed.h"
#include <cstring>

static NB3DEmbedNode* g_head;

void nb3dEmbedAdd(NB3DEmbedNode* node)
{
	node->next = g_head;
	g_head = node;
}

const NB3DEmbed* nb3dEmbedFind(const char* name)
{
	if (!name)
		return nullptr;
	for (NB3DEmbedNode* n = g_head; n; n = n->next)
	{
		if (n->item && n->item->name && std::strcmp(n->item->name, name) == 0)
			return n->item;
	}
	return nullptr;
}
