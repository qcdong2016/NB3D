#include "StyleSheet.h"
#include "Ui.h"
#include <algorithm>
#include <array>
#include <unordered_map>

namespace NB3DUI {
namespace {

using View = std::string_view;
constexpr std::array<View, 37> properties{
	"color", "font-size", "font-family", "scrollbar-color", "white-space", "overflow-wrap",
	"background-color", "background-gradient", "border-color", "border-width",
	"width", "height", "max-width", "min-height", "padding", "margin", "gap",
	"flex-grow", "flex-shrink", "flex-direction", "flex-wrap", "align-items", "align-self",
	"justify-content", "display", "pointer-events", "overflow-x", "overflow-y", "scrollbar-width",
	"position", "left", "top", "max-height", "border-radius", "box-shadow", "text-overflow", "background-graph"
};
constexpr size_t inheritedCount = 6;

bool space(char c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f'; }

View trim(View text)
{
	while (!text.empty() && space(text.front())) text.remove_prefix(1);
	while (!text.empty() && space(text.back())) text.remove_suffix(1);
	return text;
}

std::string lowercase(View text)
{
	std::string result(text);
	for (char& c : result) if (c >= 'A' && c <= 'Z') c += 'a' - 'A';
	return result;
}

bool nameChar(char c)
{
	return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
		(c >= '0' && c <= '9') || c == '_' || c == '-' || static_cast<unsigned char>(c) >= 128;
}

size_t scanUntil(View text, View stops)
{
	char quote = 0;
	int parentheses = 0;
	for (size_t i = 0; i < text.size(); ++i)
	{
		const char c = text[i];
		if (quote)
		{
			if (c == '\\' && i + 1 < text.size()) ++i;
			else if (c == quote) quote = 0;
		}
		else if (c == '"' || c == '\'') quote = c;
		else if (c == '(') ++parentheses;
		else if (c == ')' && parentheses) --parentheses;
		else if (!parentheses && stops.find(c) != View::npos) return i;
	}
	return View::npos;
}

bool stripComments(View source, std::string& result)
{
	char quote = 0;
	for (size_t i = 0; i < source.size(); ++i)
	{
		const char c = source[i];
		if (quote)
		{
			result += c;
			if (c == '\\' && i + 1 < source.size()) result += source[++i];
			else if (c == quote) quote = 0;
		}
		else if (source.substr(i, 2) == "/*")
		{
			const auto end = source.find("*/", i + 2);
			if (end == View::npos) return false;
			i = end + 1;
		}
		else
		{
			result += c;
			if (c == '"' || c == '\'') quote = c;
		}
	}
	return quote == 0;
}

size_t propertyIndex(View name)
{
	return size_t(std::find(properties.begin(), properties.end(), name) - properties.begin());
}

void writeDeclaration(std::vector<StyleDeclaration>& declarations, size_t property, View value)
{
	const auto found = std::lower_bound(declarations.begin(), declarations.end(), property,
		[](const auto& declaration, size_t key) { return declaration.property < key; });
	if (found != declarations.end() && found->property == property)
	{
		if (value.empty()) declarations.erase(found);
		else found->value = value;
	}
	else if (!value.empty()) declarations.insert(found, {property, std::string(value)});
}

void setDeclaration(std::vector<StyleDeclaration>& declarations, View name, View value)
{
	if (name == "overflow")
	{
		const auto separator = value.find_first_of(" \t\r\n\f");
		writeDeclaration(declarations, propertyIndex("overflow-x"), value.substr(0, separator));
		writeDeclaration(declarations, propertyIndex("overflow-y"), separator == View::npos ? value : trim(value.substr(separator)));
	}
	else if (const auto property = propertyIndex(name); property < properties.size())
		writeDeclaration(declarations, property, value);
}

std::vector<StyleDeclaration> parseDeclarations(View body)
{
	std::vector<StyleDeclaration> result;
	while (!body.empty())
	{
		const auto end = scanUntil(body, ";");
		const auto part = body.substr(0, end);
		body = end == View::npos ? View{} : body.substr(end + 1);
		const auto colon = part.find(':');
		if (colon == View::npos) continue;
		const auto value = trim(part.substr(colon + 1));
		if (!value.empty()) setDeclaration(result, lowercase(trim(part.substr(0, colon))), value);
	}
	return result;
}

struct Compound {
	std::string tag;
	std::vector<std::string> ids, classes;
	unsigned states{};
	bool directParent{};
};

struct Selector {
	std::vector<Compound> parts;
	std::array<unsigned, 3> specificity{};
};

bool parseSelector(View text, Selector& selector)
{
	text = trim(text);
	while (!text.empty())
	{
		Compound part;
		bool hasTag = false, hasToken = false;
		while (!text.empty() && !space(text.front()) && text.front() != '>')
		{
			const char prefix = text.front();
			if (prefix == '*' && !hasToken)
			{
				text.remove_prefix(1);
				hasTag = hasToken = true;
				continue;
			}
			const bool qualified = prefix == '#' || prefix == '.' || prefix == ':';
			if (qualified) text.remove_prefix(1);
			else if (hasTag || hasToken) return false;
			size_t length = 0;
			while (length < text.size() && nameChar(text[length])) ++length;
			if (!length) return false;
			const auto name = text.substr(0, length);
			text.remove_prefix(length);
			hasToken = true;
			switch (prefix)
			{
			case '#': part.ids.emplace_back(name); ++selector.specificity[0]; break;
			case '.': part.classes.emplace_back(name); ++selector.specificity[1]; break;
			case ':':
				if (name == "hover") part.states |= unsigned(StyleState::Hover);
				else if (name == "focus") part.states |= unsigned(StyleState::Focus);
				else if (name == "disabled") part.states |= unsigned(StyleState::Disabled);
				else return false;
				++selector.specificity[1];
				break;
			default:
				part.tag = lowercase(name);
				hasTag = true;
				++selector.specificity[2];
				break;
			}
		}
		if (!hasToken) return false;
		text = trim(text);
		if (!text.empty() && text.front() == '>')
		{
			part.directParent = true;
			text = trim(text.substr(1));
			if (text.empty()) return false;
		}
		selector.parts.push_back(std::move(part));
	}
	return !selector.parts.empty();
}

bool parseGroup(View source, std::vector<Selector>& selectors, std::string& error)
{
	for (;;)
	{
		const auto comma = source.find(',');
		const auto part = trim(source.substr(0, comma));
		Selector selector;
		if (!parseSelector(part, selector))
		{
			error = "Unsupported USS selector: " + std::string(part);
			return false;
		}
		selectors.push_back(std::move(selector));
		if (comma == View::npos) return true;
		source.remove_prefix(comma + 1);
	}
}

bool matchesPart(const Node& node, const Compound& part)
{
	if ((!part.tag.empty() && part.tag != node.tag) || (node.styleStates & part.states) != part.states)
		return false;
	for (const auto& id : part.ids) if (id != node.styleId) return false;
	for (const auto& name : part.classes)
		if (!std::binary_search(node.styleClasses.begin(), node.styleClasses.end(), name)) return false;
	return true;
}

bool matches(const Node* node, const Selector& selector, size_t index)
{
	if (!node || !matchesPart(*node, selector.parts[index])) return false;
	if (!index) return true;
	--index;
	if (selector.parts[index].directParent) return matches(node->parent, selector, index);
	for (auto* ancestor = node->parent; ancestor; ancestor = ancestor->parent)
		if (matches(ancestor, selector, index)) return true;
	return false;
}

using Resolved = std::array<View, properties.size()>;

void overlay(Resolved& into, const std::vector<StyleDeclaration>& from)
{
	for (const auto& item : from) into[item.property] = item.value;
}

}

struct StyleSheet::Rules {
	struct Rule {
		Selector selector;
		std::vector<StyleDeclaration> declarations;
	};
	std::vector<Rule> ordered;
	using Index = std::unordered_map<std::string, std::vector<size_t>>;
	Index ids, classes, tags;
	std::vector<size_t> universal;
	bool hasAncestors{};

	void build()
	{
		std::stable_sort(ordered.begin(), ordered.end(), [](const auto& a, const auto& b) {
			return a.selector.specificity < b.selector.specificity;
		});
		for (size_t i = 0; i < ordered.size(); ++i)
		{
			const auto& selector = ordered[i].selector;
			hasAncestors |= selector.parts.size() > 1;
			const auto& target = selector.parts.back();
			if (!target.ids.empty()) ids[target.ids.front()].push_back(i);
			else if (!target.classes.empty()) classes[target.classes.front()].push_back(i);
			else if (!target.tag.empty()) tags[target.tag].push_back(i);
			else universal.push_back(i);
		}
	}

	void apply(const Node& node, Resolved& into) const
	{
		auto candidates = universal;
		const auto append = [&](const Index& index, const std::string& key) {
			if (const auto it = index.find(key); it != index.end())
				candidates.insert(candidates.end(), it->second.begin(), it->second.end());
		};
		if (!node.styleId.empty()) append(ids, node.styleId);
		append(tags, node.tag);
		for (const auto& name : node.styleClasses) append(classes, name);
		std::sort(candidates.begin(), candidates.end());
		for (const size_t i : candidates)
		{
			const auto& rule = ordered[i];
			if (matches(&node, rule.selector, rule.selector.parts.size() - 1)) overlay(into, rule.declarations);
		}
	}
};

StyleSheet::StyleSheet() : rules_(std::make_unique<Rules>()) {}
StyleSheet::~StyleSheet() = default;

bool StyleSheet::replace(View source, std::string& error)
{
	std::string clean;
	if (!stripComments(source, clean))
	{
		error = "Unterminated USS comment or string";
		return false;
	}
	auto parsed = std::make_unique<Rules>();
	View remaining = trim(clean);
	while (!remaining.empty())
	{
		const auto open = scanUntil(remaining, "{}");
		if (open == View::npos || remaining[open] != '{')
		{
			error = "Expected '{' in USS rule";
			return false;
		}
		const auto selectorText = remaining.substr(0, open);
		remaining.remove_prefix(open + 1);
		const auto close = scanUntil(remaining, "{}");
		if (close == View::npos || remaining[close] != '}')
		{
			error = "Expected '}' in USS rule";
			return false;
		}
		std::vector<Selector> selectors;
		if (!parseGroup(selectorText, selectors, error)) return false;
		const auto declarations = parseDeclarations(remaining.substr(0, close));
		for (auto& selector : selectors) parsed->ordered.push_back({std::move(selector), declarations});
		remaining = trim(remaining.substr(close + 1));
	}
	parsed->build();
	rules_ = std::move(parsed);
	return true;
}

void StyleSheet::setInline(Node& node, View source)
{
	std::string clean;
	if (!stripComments(source, clean)) return;
	node.inlineStyle = parseDeclarations(clean);
	restyle(node, false);
}

void StyleSheet::setInlineProperty(Node& node, View name, View value)
{
	setDeclaration(node.inlineStyle, name, trim(value));
	restyle(node, false);
}

void StyleSheet::selectorChanged(Node& node) const
{
	restyle(node, rules_->hasAncestors);
}

void StyleSheet::restyle(Node& node, bool subtree) const
{
	Resolved next{};
	if (node.parent)
		for (const auto& inherited : node.parent->resolvedStyle)
		{
			if (inherited.property >= inheritedCount) break;
			next[inherited.property] = inherited.value;
		}
	if (node.kind != Kind::Text) rules_->apply(node, next);
	overlay(next, node.inlineStyle);
	auto& current = node.resolvedStyle;
	bool changedInheritance = false;
	bool changed = false;
	size_t old = 0;
	for (size_t i = 0; i < properties.size(); ++i)
	{
		View previous;
		if (old < current.size() && current[old].property == i)
			previous = current[old++].value;
		if (previous != next[i])
		{
			node.set(properties[i], next[i]);
			changed = true;
			changedInheritance |= i < inheritedCount;
		}
	}
	if (changed)
	{
		std::vector<StyleDeclaration> computed;
		computed.reserve(current.size());
		for (size_t i = 0; i < next.size(); ++i)
			if (!next[i].empty()) computed.push_back({i, std::string(next[i])});
		current = std::move(computed);
	}
	if (subtree || changedInheritance)
		for (const auto& child : node.children) restyle(*child, subtree);
}

std::vector<int> StyleSheet::query(const Node& root, View selector, bool all, std::string& error) const
{
	std::vector<Selector> parsed;
	if (!parseGroup(selector, parsed, error)) return {};
	std::vector<int> result;
	const auto visit = [&](const auto& self, const Node& node) -> bool {
		if (node.kind != Kind::Text && std::any_of(parsed.begin(), parsed.end(), [&](const Selector& item) {
			return matches(&node, item, item.parts.size() - 1);
		}))
		{
			result.push_back(node.id);
			if (!all) return true;
		}
		for (const auto& child : node.children)
			if (self(self, *child)) return true;
		return false;
	};
	visit(visit, root);
	return result;
}

}
