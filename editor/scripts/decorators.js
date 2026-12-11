const fields = Symbol("script properties");
if (!Symbol.metadata) Object.defineProperty(Symbol, "metadata", { value: Symbol("Symbol.metadata") });

function scriptDecorators(register, messages) {
	function VibeComponent(options = {}) {
		return (_class, context) => {
			const id = options.id ?? context.name;
			const label = options.label ?? id;
			if (!id?.trim() || !label?.trim()) throw new Error(messages.componentLabelRequired);
			const properties = [...(context.metadata?.[fields] ?? [])];
			context.addInitializer(function () {
				register(this, { id, className: context.name ?? id, label, properties });
			});
		};
	}

	function VibeProperty(type, options = {}, initial) {
		if (typeof type !== "function") throw new Error(messages.invalidPropertyType);
		const { label, description, readOnly, min, max, step } = options;
		if ((description !== undefined && typeof description !== "string") ||
			(readOnly !== undefined && typeof readOnly !== "boolean") ||
			[min, max, step].some(value => value !== undefined && !Number.isFinite(value)) ||
			(min !== undefined && max !== undefined && min > max) ||
			(step !== undefined && step <= 0))
			throw new Error(messages.invalidPropertyOptions);
		return (_field, context) => {
			if (context.static || context.private || typeof context.name !== "string" || !context.metadata)
				throw new Error(messages.propertyMustBePublic);
			const title = label ?? context.name;
			if (typeof title !== "string" || !title.trim()) throw new Error(messages.propertyLabelRequired);
			const metadata = context.metadata;
			if (!Object.hasOwn(metadata, fields)) metadata[fields] = [...(metadata[fields] ?? [])];
			const properties = metadata[fields];
			const field = {
				name: context.name, label: title, type, description, readOnly, min, max, step,
				default: initial,
			};
			const index = properties.findIndex(property => property.name === context.name);
			if (index < 0) properties.push(field);
			else properties[index] = field;
		};
	}
	return { VibeComponent, VibeProperty };
}
