import { createSignal, Show, type JSX } from "solid-js";
import { type AssetEntry, errorMessage, internalAssetPath } from "../assets/database";
import { basename } from "../assets/files";
import { nativeAssetType } from "../assets/native-assets";
import { assetReference, type AssetReference } from "../assets/reference";
import { t } from "../i18n";
import { updateProject } from "../project/state";
import { projects } from "../project/store";
import { text } from "../text";
import { DetailSection } from "../ui/property-fields";

interface AssetInspectorProps {
	entry: AssetEntry;
	shared: boolean;
	save(write: (reference: AssetReference) => void): boolean;
}

type Inspector = (props: AssetInspectorProps) => JSX.Element;
const inspectors = new Map<string, Inspector>();

export function registerAssetInspector(importer: string, inspect: Inspector) {
	inspectors.set(importer, inspect);
}

export function AssetInspector(props: { entry: AssetEntry; onSaved: () => void }) {
	const [error, setError] = createSignal("");
	const custom = nativeAssetType(props.entry.path);
	const shared = Boolean(internalAssetPath(props.entry.path));
	const inspect = inspectors.get(props.entry.importer);

	function save(write: (reference: AssetReference) => void) {
		if (shared) return false;
		try {
			write(assetReference(props.entry));
			setError("");
			updateProject();
			props.onSaved();
			return true;
		} catch (error) {
			setError(errorMessage(error));
			return false;
		}
	}

	return <DetailSection title={basename(props.entry.path)}>
		<Show when={shared}><span class="editor-hint">{t(text.builtInAssetReadOnly)}</span></Show>
		<Show when={props.entry.error}><span class="editor-error" role="alert">{props.entry.error}</span></Show>
		<Show when={custom && props.entry.nativeAsset} fallback={inspect
			? inspect({ get entry() { return props.entry; }, shared, save })
			: <Show when={!shared && !props.entry.error}>
				<span class="editor-hint">{t(text.thisAssetHasNoEditableProperties)}</span>
			</Show>}>
			{custom && custom.inspect({
				get entry() { return props.entry; },
				save: value => save(reference => projects.saveNativeAsset(reference, value, props.entry.nativeHash!)),
			})}
		</Show>
		<Show when={error()}><span class="editor-error" role="alert">{error()}</span></Show>
	</DetailSection>;
}
