import { transformSync } from "@babel/core";
import solid from "babel-preset-solid";

// Transform JSX only. Bun and the project build lower TypeScript and standard decorators afterwards.
export function compileSolid(source, filename) {
	return transformSync(source, {
		filename,
		babelrc: false,
		configFile: false,
		retainLines: true,
		parserOpts: { plugins: ["typescript", "jsx", "decorators"] },
		presets: [[solid, { generate: "universal", moduleName: "vibe-renderer", builtIns: [] }]],
	}).code;
}
