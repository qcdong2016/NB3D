import ts from "typescript";
import { defineConfig } from "vite";

const input = [...new Bun.Glob("Assets/**/*.[tT][sS]").scanSync()]
	.filter(path => !path.toLowerCase().endsWith(".d.ts")).sort();
const config = ts.getParsedCommandLineOfConfigFile("tsconfig.json", {}, {
	...ts.sys,
	onUnRecoverableConfigFileDiagnostic(error) { throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n")); },
});

function literalDefault(node) {
	if (!node) return;
	if (ts.isNumericLiteral(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ||
		node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return node;
	if (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand) &&
		(node.operator === ts.SyntaxKind.MinusToken || node.operator === ts.SyntaxKind.PlusToken)) return node;
}

function scriptDefaults(context) {
	const { factory } = context;
	return source => {
		const names = new Set();
		for (const statement of source.statements) {
			if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) ||
				statement.moduleSpecifier.text !== "vibe:script") continue;
			const bindings = statement.importClause?.namedBindings;
			if (bindings && ts.isNamedImports(bindings))
				for (const item of bindings.elements)
					if ((item.propertyName ?? item.name).text === "VibeProperty") names.add(item.name.text);
		}
		const visit = node => {
			if (ts.isPropertyDeclaration(node) && ts.isClassDeclaration(node.parent) && ts.isSourceFile(node.parent.parent)) {
				const initial = literalDefault(node.initializer);
				if (initial) {
					const modifiers = node.modifiers?.map(modifier => {
						if (!ts.isDecorator(modifier)) return modifier;
						const call = modifier.expression;
						if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression) ||
							!names.has(call.expression.text) || call.arguments.length < 1 || call.arguments.length > 2)
							return modifier;
						return factory.updateDecorator(modifier, factory.updateCallExpression(call, call.expression, call.typeArguments,
							[call.arguments[0], call.arguments[1] ?? factory.createVoidZero(), initial]));
					});
					return factory.updatePropertyDeclaration(node, modifiers, node.name,
						node.questionToken ?? node.exclamationToken, node.type, node.initializer);
				}
			}
			return ts.visitEachChild(node, visit, context);
		};
		return ts.visitNode(source, visit);
	};
}

export default defineConfig({
	plugins: [{
		name: "standard-decorators",
		enforce: "pre",
		transform(code, id) {
			if (!/\.ts$/i.test(id) || !id.includes("/Assets/")) return;
			return ts.transpileModule(code, {
				fileName: id,
				transformers: { before: [scriptDefaults] },
				compilerOptions: {
					...config.options, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
					sourceMap: false, inlineSourceMap: false,
				},
			}).outputText;
		},
	}],
	resolve: { tsconfigPaths: true },
	ssr: { noExternal: true },
	publicDir: false,
	build: {
		ssr: true,
		manifest: true,
		rollupOptions: {
			input: input.length ? input : "vibe-script.d.ts",
			external: ["vibe:script"],
			output: { format: "cjs", preserveModules: true, preserveModulesRoot: "Assets", entryFileNames: "[name].cjs" },
		},
	},
});
