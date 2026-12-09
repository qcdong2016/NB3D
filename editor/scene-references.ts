export interface ResourceIssue {
	node: Node;
	message: string;
}

export interface SceneAssets {
	meshReference(mesh: Mesh): string;
	loadMesh(reference: string): Mesh | undefined;
	loadMaterial(reference: string): { value?: StandardMaterial; error?: string };
	textureReference(path: string): string | undefined;
	textureArtifact(reference: string): string | undefined;
}

type NodeReferences = {
	meshes: Map<number, string | null>;
	terrainTextures: Map<number, string>;
	material?: string | null;
};

export function meshDrawable(node: Node, index: number) {
	switch (node.componentType(index)) {
	case "InstancedMeshDrawable": return node.component(index) as InstancedMeshDrawable;
	case "SkinMeshDrawable": return node.component(index) as SkinMeshDrawable;
	}
}

export function currentMesh(drawable: InstancedMeshDrawable | SkinMeshDrawable | undefined) {
	const mesh = drawable?.mesh;
	return typeof mesh === "function" ? mesh.call(drawable) : mesh;
}

export class SceneReferences {
	private readonly entries = new Map<number, NodeReferences>();

	private entry(node: Node) {
		const id = node.id();
		let entry = this.entries.get(id);
		if (!entry) this.entries.set(id, entry = { meshes: new Map(), terrainTextures: new Map() });
		return entry;
	}

	setMesh(node: Node, index: number, reference: string | null) {
		this.entry(node).meshes.set(index, reference);
	}

	mesh(node: Node, index: number) {
		const stored = this.entries.get(node.id())?.meshes.get(index);
		return stored === undefined ? currentMesh(meshDrawable(node, index))?.assetPath() : stored;
	}

	setMaterial(node: Node, reference: string | null) {
		this.entry(node).material = reference;
	}

	material(node: Node) {
		return this.entries.get(node.id())?.material;
	}

	setTerrainTexture(node: Node, layer: number, reference: string) {
		this.entry(node).terrainTextures.set(layer, reference);
	}

	terrainTexture(node: Node, layer: number) {
		return this.entries.get(node.id())?.terrainTextures.get(layer);
	}

	absorb(other: SceneReferences) {
		for (const [id, entry] of other.entries) this.entries.set(id, entry);
	}

	apply(root: Node, assets: SceneAssets) {
		const issues: ResourceIssue[] = [];
		const materials = new Map<string, ReturnType<SceneAssets["loadMaterial"]>>();
		const meshes = new Map<string, Mesh | undefined>();
		const liveNodes = new Set<number>();
		const visit = (node: Node) => {
			liveNodes.add(node.id());
			const material = this.material(node);
			if (material !== undefined) {
				if (!material) node.setMeshMaterial();
				else {
					if (!materials.has(material)) materials.set(material, assets.loadMaterial(material));
					const loaded = materials.get(material)!;
					node.setMeshMaterial(loaded.value);
					if (loaded.error) issues.push({ node, message: loaded.error });
				}
			}
			for (let index = 0; index < node.componentCount(); index++) {
				if (node.componentType(index) === "Terrain") {
					const terrain = node.component(index) as Terrain;
					for (let slot = 0; slot < 4; slot++) {
						const layer = terrain.layer(slot);
						if (!layer) continue;
						const path = layer.texture();
						const texture = this.terrainTexture(node, slot) ?? (path ? assets.textureReference(path) : undefined);
						if (!texture) continue;
						this.setTerrainTexture(node, slot, texture);
						const artifact = assets.textureArtifact(texture);
						const applied = path === (artifact ?? "") || layer.configure(layer.tint(), artifact ?? "", layer.repeat());
						if (!artifact || !applied) {
							if (!applied) layer.configure(layer.tint(), "", layer.repeat());
							issues.push({ node, message: "无法加载地形贴图 " + texture });
						}
					}
					continue;
				}
				const drawable = meshDrawable(node, index);
				if (!drawable) continue;
				const current = this.mesh(node, index);
				if (current === undefined) continue;
				if (current === null) {
					drawable.setMesh();
					continue;
				}
				const mesh = currentMesh(drawable);
				const reference = this.entries.get(node.id())?.meshes.has(index) || !mesh ? current : assets.meshReference(mesh);
				this.setMesh(node, index, reference);
				if (!meshes.has(reference)) meshes.set(reference, assets.loadMesh(reference));
				const loaded = meshes.get(reference);
				if (loaded && loaded.skinned() === (node.componentType(index) === "SkinMeshDrawable")) {
					drawable.setMesh(loaded);
				} else {
					drawable.setMesh();
					issues.push({ node, message: "无法加载网格 " + reference });
				}
			}
			for (let i = 0; i < node.childCount(); i++) {
				const child = node.child(i);
				if (child?.editorVisible()) visit(child);
			}
		};
		visit(root);
		for (const id of this.entries.keys()) if (!liveNodes.has(id)) this.entries.delete(id);
		return issues;
	}
}
