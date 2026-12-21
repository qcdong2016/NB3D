#pragma once

#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace NB3DUI {

struct Node;

enum class StyleState : unsigned { Hover = 1, Focus = 2, Disabled = 4 };

struct StyleDeclaration {
	size_t property;
	std::string value;
};

class StyleSheet {
public:
	StyleSheet();
	~StyleSheet();

	bool replace(std::string_view source, std::string& error);
	void setInline(Node& node, std::string_view source);
	void setInlineProperty(Node& node, std::string_view name, std::string_view value);
	void selectorChanged(Node& node) const;
	void restyle(Node& node, bool subtree) const;
	std::vector<int> query(const Node& root, std::string_view selector, bool all, std::string& error) const;

private:
	struct Rules;
	std::unique_ptr<Rules> rules_;
};

}
