import { isAssetReference, type AssetReference } from "../assets/reference";
import { t } from "../i18n";
import { reflectedFields } from "../inspector/reflected-fields";
import { text } from "../text";
import { color, expect, list, number, record } from "./document-values";
import type { ResourceIssue, SceneAssets } from "./scene-references";

function saveFields(type: string, source: RenderSettings | Skybox) {
	const result: Record<string, unknown> = {};
	for (const field of reflectedFields(type, () => true)) {
		if (field.resource) continue;
		const value = Reflect.get(source, field.name);
		result[field.name] = value instanceof Color ? [value.r, value.g, value.b, value.a] :
			value instanceof Vector3 ? [value.x, value.y, value.z] : value;
	}
	return result;
}

function loadFields(type: string, target: RenderSettings | Skybox, data: Record<string, unknown>) {
	for (const field of reflectedFields(type, () => true)) {
		if (field.resource || !Object.hasOwn(data, field.name)) continue;
		const value = data[field.name];
		const current = Reflect.get(target, field.name);
		if (current instanceof Color) Reflect.set(target, field.name, color(value));
		else if (current instanceof Vector3) {
			const [x, y, z] = list(value, 3).map(number);
			Reflect.set(target, field.name, new Vector3(x, y, z));
		} else if (typeof current === "boolean") {
			expect(typeof value === "boolean", t(text.invalidComponentProperties));
			Reflect.set(target, field.name, value);
		} else {
			const n = number(value);
			expect(!field.options || field.options.some(option => option.value === n), t(text.invalidComponentProperties));
			Reflect.set(target, field.name, n);
		}
	}
}

// The edit document and each play session own separate settings. Prefabs never replace them.
export class SceneEnvironment {
	readonly settings = new RenderSettings();
	readonly sky = this.settings.getSkybox()!;
	panorama?: AssetReference;
	colorLookup?: AssetReference;

	load(value: unknown) {
		const data = record(value, t(text.scene));
		loadFields("RenderSettings", this.settings, data);
		if (data.colorLookup != null) {
			expect(isAssetReference(data.colorLookup), t(text.invalidComponentProperties));
			this.colorLookup = data.colorLookup;
		}
		if (data.skybox !== undefined) {
			const sky = record(data.skybox, t(text.scene));
			loadFields("Skybox", this.sky, sky);
			if (sky.panorama != null) {
				expect(isAssetReference(sky.panorama), t(text.invalidComponentProperties));
				this.panorama = sky.panorama;
			}
		}
	}

	save() {
		return {
			...saveFields("RenderSettings", this.settings),
			colorLookup: this.colorLookup,
			skybox: { ...saveFields("Skybox", this.sky), panorama: this.panorama },
		};
	}

	apply(root: Node, assets: SceneAssets, issues: ResourceIssue[]) {
		const lookup = this.colorLookup && assets.loadResource(this.colorLookup, "Texture2D");
		this.settings.colorLookup = lookup?.value instanceof Texture2D ? lookup.value : undefined;
		if (this.colorLookup && !this.settings.colorLookup)
			issues.push({ node: root, message: lookup?.error ?? t(text.missing) + " " + this.colorLookup });
		const result = this.panorama && assets.loadResource(this.panorama, "Texture2D");
		this.sky.panorama = result?.value instanceof Texture2D ? result.value : undefined;
		if (this.panorama && !this.sky.panorama)
			issues.push({ node: root, message: result?.error ?? t(text.missing) + " " + this.panorama });
	}
}
