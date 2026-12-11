const fields = Symbol("script properties");
if (!Symbol.metadata) Object.defineProperty(Symbol, "metadata", { value: Symbol("Symbol.metadata") });

function scriptDecorators(register) {
	function VibeComponent(options = {}) {
		return (_class, context) => {
			const id = options.id ?? context.name;
			const label = options.label ?? id;
			if (!id?.trim() || !label?.trim()) throw new Error("@VibeComponent 需要有效的组件名或 ID");
			const properties = [...(context.metadata?.[fields] ?? [])];
			context.addInitializer(function () {
				register(this, { id, className: context.name ?? id, label, properties });
			});
		};
	}

	function VibeProperty(value, options = {}) {
		if (!(typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)))
			throw new Error("@VibeProperty 默认值应为有限数字、字符串或布尔值");
		return (_field, context) => {
			if (context.static || context.private || typeof context.name !== "string" || !context.metadata)
				throw new Error("@VibeProperty 只能用于公开的实例字段");
			const label = options.label ?? context.name;
			if (!label.trim()) throw new Error("@VibeProperty 标签不能为空");
			const metadata = context.metadata;
			if (!Object.hasOwn(metadata, fields)) metadata[fields] = [...(metadata[fields] ?? [])];
			const properties = metadata[fields];
			const field = { name: context.name, label, default: value };
			const index = properties.findIndex(property => property.name === context.name);
			if (index < 0) properties.push(field);
			else properties[index] = field;
		};
	}
	return { VibeComponent, VibeProperty };
}
