import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { registerSceneComponent } from "../../../editor_app/editor/scene/component-extensions";
import { expect, integer, list, number } from "../../../editor_app/editor/scene/document-values";

registerSceneComponent("Camera", {
	validateProperties(_component, properties) {
		if (Object.hasOwn(properties, "cullingMask")) integer(properties.cullingMask, -0x80000000, 0x7fffffff);
	},
});

registerSceneComponent("LODGroup", {
	validateProperties(component, properties) {
		const mode = properties.fadeMode;
		expect(mode === undefined || mode === LODFadeMode.None || mode === LODFadeMode.CrossFade,
			t(text.invalidComponentProperties));
		const heights = properties.screenHeights ?? (component as LODGroup).screenHeights;
		const widths = properties.fadeWidths;
		const lower = properties.lowerMeshes;
		expect(Array.isArray(heights) && heights.length >= 1 && heights.length <= 8 &&
			heights.every((v, i) => Number.isFinite(v) && v >= 0 && v < (i ? heights[i - 1] : 1)) &&
			(widths === undefined || (Array.isArray(widths) && widths.length === heights.length &&
				widths.every(v => Number.isFinite(v) && v >= 0 && v <= 1))) &&
			(lower === undefined || (Array.isArray(lower) && lower.length < heights.length)),
			t(text.invalidComponentProperties));
	},
});

registerSceneComponent("ParticleSystem", {
	added(_node, component) {
		const system = component as ParticleSystem;
		system.velocityEnabled = system.forceEnabled = system.limitEnabled = false;
		system.sizeEnabled = system.rotationEnabled = system.sheetEnabled = false;
	},
	validateProperties(_component, properties, fields) {
		for (const field of fields) {
			if (field.type !== "Float32Array" || !Object.hasOwn(properties, field.name)) continue;
			const value = properties[field.name];
			const keys = list(value).map(v => Math.fround(number(v)));
			if (field.name.endsWith("CurveTangents")) {
				const curve = list(properties[field.name.slice(0, -8)] ?? []);
				expect(!keys.length || keys.length === (curve.length / 2 - 1) * 5, t(text.invalidComponentProperties));
				for (let i = 0; i < keys.length; i += 5) {
					integer(keys[i], 0, 2);
					expect(keys[i + 1] >= 0 && keys[i + 1] <= keys[i + 3] && keys[i + 3] <= 1,
						t(text.invalidComponentProperties));
				}
			} else {
				const stride = field.name.toLowerCase().endsWith("gradient") ? 5 : 2;
				expect(keys.length % stride === 0 && keys.length <= 64 * stride &&
					keys.every((v, i) => i % stride !== 0 || (v >= 0 && v <= 1 && (!i || v > keys[i - stride]))),
					t(text.invalidComponentProperties));
			}
		}
	},
});
