import { t } from "../../../editor_app/editor/i18n";
import { text } from "../../../editor_app/editor/text";
import { registerSceneComponent } from "../../../editor_app/editor/scene/component-extensions";
import { expect, integer } from "../../../editor_app/editor/scene/document-values";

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
