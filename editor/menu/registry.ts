export interface MenuItem {
	id: string;
	label: string;
	icon?: string;
	run: () => void;
	disabled?: () => boolean;
}

export interface MenuGroup {
	id: string;
	label: string;
	items: readonly MenuItem[];
}

export interface MenuOptions {
	icon?: string;
	disabled?: () => boolean;
}

export function createMenuRegistry() {
	const groups = new Map<string, MenuGroup & { items: MenuItem[] }>();
	let itemCount = 0;

	function VibeMenu(path: string, options?: MenuOptions) {
		const [groupLabel, label, ...rest] = path.split("/");
		if (!groupLabel || !label || rest.length)
			throw new Error("@VibeMenu 路径应为 Group/Item");

		return function<This>(method: (this: This) => void, context: ClassMethodDecoratorContext<This>) {
			if (!context.static) throw new Error("@VibeMenu 只能注册静态方法");
			context.addInitializer(function () {
				let group = groups.get(groupLabel);
				if (!group) {
					group = { id: "editor-menu-" + groupLabel.toLowerCase().replace(/\s+/g, "-"), label: groupLabel, items: [] };
					groups.set(groupLabel, group);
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
