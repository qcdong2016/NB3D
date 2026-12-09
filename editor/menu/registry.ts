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

type Entry = MenuOptions & {
	group: string;
	label: string;
	run: () => void;
	order: number;
};

const entries: Entry[] = [];

export function VibeMenu(path: string, options?: MenuOptions) {
	const slash = path.indexOf("/");
	if (slash <= 0 || slash !== path.lastIndexOf("/") || slash === path.length - 1)
		throw new Error("@VibeMenu 路径应为 Group/Item");
	const group = path.slice(0, slash);
	const label = path.slice(slash + 1);
	return (method: () => void, context?: ClassMethodDecoratorContext) => {
		if (context && (context.kind !== "method" || !context.static))
			throw new Error("@VibeMenu 只能注册静态方法");
		entries.push({ group, label, run: method, icon: options?.icon, disabled: options?.disabled, order: entries.length });
	};
}

export function menuGroups(): readonly MenuGroup[] {
	const groups: MenuGroup[] = [];
	for (const entry of entries) {
		let group = groups.find(item => item.label === entry.group);
		if (!group) {
			group = { id: "editor-menu-" + entry.group.toLowerCase().replace(/\s+/g, "-"), label: entry.group, items: [] };
			groups.push(group);
		}
		const items = group.items as MenuItem[];
		items.push({
			id: group.id + "-" + entry.order,
			label: entry.label,
			icon: entry.icon,
			run: entry.run,
			disabled: entry.disabled,
		});
	}
	return groups;
}
