import { t, type Message } from "../i18n";
import { text } from "../text";
export interface MenuItem {
	id: string;
	label: Message;
	icon?: string;
	shortcut?: string;
	separatorBefore?: boolean;
	run: () => void;
	disabled?: () => boolean;
	children?: readonly MenuItem[];
}

export interface MenuGroup {
	id: string;
	label: Message;
	items: readonly MenuItem[];
}

export interface MenuOptions {
	icon?: string;
	shortcut?: string;
	separatorBefore?: boolean;
	disabled?: () => boolean;
}

export function createMenuRegistry() {
	const groups = new Map<string, MenuGroup & { items: MenuItem[] }>();
	let itemCount = 0;

	function NB3DMenu(groupName: "file" | "window", label: Message, options?: MenuOptions) {

		return function<This>(method: (this: This) => void, context: ClassMethodDecoratorContext<This>) {
			if (!context.static) throw new Error(t(text.staticMenuMethodsOnly));
			context.addInitializer(function () {
				let group = groups.get(groupName);
				if (!group) {
					group = { id: "editor-menu-" + groupName, label: groupName === "file" ? text.fileMenu : text.windowMenu, items: [] };
					groups.set(groupName, group);
				}
				group.items.push({
					id: group.id + "-" + itemCount++,
					label,
					run: () => method.call(this),
					icon: options?.icon,
					shortcut: options?.shortcut,
					separatorBefore: options?.separatorBefore,
					disabled: options?.disabled,
				});
			});
		};
	}

	return { NB3DMenu, menuGroups: (): readonly MenuGroup[] => [...groups.values()] };
}
