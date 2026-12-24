import { createSignal, Show } from "solid-js";
import { environmentText } from "../../../core/editor/text";
import { isAssetReference } from "../assets/reference";
import { t } from "../i18n";
import type { SceneEnvironment } from "../scene/render-settings";
import { text } from "../text";
import { DetailSection } from "../ui/property-fields";
import { ReflectedProperties } from "./property-editors";
import { reflectedFields } from "./reflected-fields";

export function EnvironmentInspector(props: {
	environment: SceneEnvironment;
	onEdit: () => void;
	onResourceEdit: () => void;
}) {
	const { environment } = props;
	const { settings, sky } = environment;
	const [revision, refresh] = createSignal(0);
	const fields = reflectedFields("RenderSettings", () => true);
	const read = (name: string) => {
		revision();
		return name === "colorLookup" ? environment.colorLookup : Reflect.get(settings, name);
	};
	const write = (name: string, value: unknown) => {
		if (name === "colorLookup") {
			if (value !== null && !isAssetReference(value)) return false;
			environment.colorLookup = value ?? undefined;
			props.onResourceEdit();
			return true;
		}
		if (typeof value === "number" && value < 0 && name !== "exposure") return false;
		if (name === "fogStartDistance" && Number(value) >= settings.fogEndDistance) return false;
		if (name === "fogEndDistance" && Number(value) <= settings.fogStartDistance) return false;
		return Reflect.set(settings, name, value);
	};
	const onEdit = () => {
		refresh(value => value + 1);
		props.onEdit();
	};
	const linear = () => read("fogMode") === FogMode.Linear;
	return <>
		<DetailSection title={t(environmentText.sky)}>
			<ReflectedProperties type="RenderSettings" fields={fields.filter(f => f.name === "skyboxEnabled")}
				read={read} write={write} onEdit={onEdit} />
			<Show when={read("skyboxEnabled")}>
				<ReflectedProperties type="Skybox" fields={reflectedFields("Skybox", () => true)}
					read={name => {
						revision();
						return name === "panorama" ? environment.panorama : Reflect.get(sky, name);
					}}
					write={(name, value) => {
						if (name !== "panorama") return Reflect.set(sky, name, value);
						if (value !== null && !isAssetReference(value)) return false;
						environment.panorama = value ?? undefined;
						props.onResourceEdit();
						return true;
					}} onEdit={onEdit} />
			</Show>
		</DetailSection>
		<DetailSection title={t(text.ambientLight)}>
			<ReflectedProperties type="RenderSettings" fields={fields.filter(f => f.name.startsWith("ambient") || f.name === "reflectionIntensity")}
				read={read} write={write} onEdit={onEdit} />
		</DetailSection>
		<DetailSection title={t(environmentText.shadows)}>
			<ReflectedProperties type="RenderSettings" fields={fields.filter(f => f.name.startsWith("shadow"))}
				read={read} write={write} onEdit={onEdit} has={name => {
					const cascades = read("shadowCascades");
					if (name === "shadowCascade2Split") return cascades === ShadowCascades.Two;
					if (name === "shadowCascade4Split") return cascades === ShadowCascades.Four;
					return true;
				}} />
		</DetailSection>
		<DetailSection title={t(environmentText.fog)}>
			<ReflectedProperties type="RenderSettings" fields={fields.filter(f => f.name.startsWith("fog") || f.name.startsWith("volumetricFog") || f.name === "skyFogHeight")}
				read={read} write={write} onEdit={onEdit} has={name => {
					if (name === "volumetricFog") return true;
					if (name === "volumetricFogDensity" || name === "fogHeightFalloff") return read("volumetricFog");
					if (name === "fog") return true;
					if (!read("fog")) return false;
					if (name === "fogDensity") return !linear();
					if (name === "fogStartDistance" || name === "fogEndDistance") return linear();
					return true;
				}} />
		</DetailSection>
		<DetailSection title={t(environmentText.postProcess)}>
			<ReflectedProperties type="RenderSettings" fields={fields.filter(f =>
				["hdr", "colorLookup", "colorLookupContribution", "toneMapping", "exposure", "screenSpaceReflections", "reflectionStrength"].includes(f.name) || f.name.startsWith("bloom") || f.name.startsWith("ssao"))}
				read={read} write={write} onEdit={onEdit} has={name => {
					if (name.startsWith("ssao")) return name === "ssao" || read("ssao");
					if (name === "colorLookupContribution") return !!read("colorLookup");
					if (name === "colorLookup") return true;
					if (name === "reflectionStrength") return read("screenSpaceReflections");
					if (name === "hdr" || name === "screenSpaceReflections") return true;
					if (!read("hdr")) return false;
					return !name.startsWith("bloom") || name === "bloom" || read("bloom");
				}} />
		</DetailSection>
	</>;
}
