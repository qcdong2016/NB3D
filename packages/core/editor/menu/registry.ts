import { t, type MessageKey } from "../i18n";
export interface MenuItem {
	id: string;
	label: MessageKey;
	icon?: string;
	run: () => void;
	disabled?: () => boolean;
}

export interface MenuGroup {
	id: string;
	label: MessageKey;
	items: readonly MenuItem[];
}

export interface MenuOptions {
	icon?: string;
	disabled?: () => boolean;
}

export function createMenuRegistry() {
	const groups = new Map<string, MenuGroup & { items: MenuItem[] }>();
	let itemCount = 0;

	function VibeMenu(groupName: "file" | "window", label: MessageKey, options?: MenuOptions) {

		return function<This>(method: (this: This) => void, context: ClassMethodDecoratorContext<This>) {
			if (!context.static) throw new Error(t("staticMenuMethodsOnly"));
			context.addInitializer(function () {
				let group = groups.get(groupName);
				if (!group) {
					group = { id: "editor-menu-" + groupName, label: groupName === "file" ? "fileMenu" : "windowMenu", items: [] };
					groups.set(groupName, group);
				}
				group.items.push({
					id: group.id + "-" + itemCount++,
					label,
					run: () => method.call(this),
					icon: options?.icon,
					disabled: options?.disabled,
				});
			});
		};
	}

	return { VibeMenu, menuGroups: (): readonly MenuGroup[] => [...groups.values()] };
}
