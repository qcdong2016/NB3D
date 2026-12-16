import { afterEach, expect, test } from "bun:test";
import { HierarchyModel, InspectedNode } from "../packages/core/editor/scene/hierarchy-model";

const engine = require("../build-xcode/bin/engine.node") as typeof import("../build-xcode/bin/engine.node").default;

afterEach(() => engine.observeScene());

function scene() {
	const viewport = new engine.Viewport();
	const root = new engine.Node();
	viewport.sceneRoot()!.addChild(root);
	const first = new engine.Node(), second = new engine.Node();
	root.addChild(first);
	root.addChild(second);
	return { viewport, root, first, second };
}

test("moving and hiding children updates native slots and preserves untouched rows", async () => {
	const { root, first, second } = scene();
	const model = new HierarchyModel(root, () => {});
	model.observe(engine.observeScene);
	const item = model.items[0];
	const [a, b] = item.children!();
	const hidden = new engine.Node();
	hidden.setEditorVisible(false);
	root.addChild(hidden);
	hidden.moveTo(root, 1);
	await Promise.resolve();
	expect(item.children!()[1]).toBe(b);
	expect(b.index).toBe(2);
	first.moveTo(root, 3);
	second.setName("renamed");
	await Promise.resolve();
	const visible = item.children!();
	expect(visible[0]).toBe(b);
	expect(visible[0].label).toBe("renamed");
	expect(visible[1]).toBe(a);
	hidden.setEditorVisible(true);
	second.removeFromParent();
	await Promise.resolve();
	const updated = item.children!();
	expect(updated.map(row => row.value.id())).toEqual([hidden.id(), first.id()]);
	expect(updated[1]).toBe(a);
	model.disconnect();
});

test("selection survives reparenting and is cleared when an ancestor disappears", async () => {
	const { root, first, second } = scene();
	let cleared = false;
	const model = new HierarchyModel(root, () => { cleared = true; });
	model.observe(engine.observeScene, new InspectedNode(first));
	const parent = model.items[0].children!()[1];
	first.moveTo(second, 0);
	await Promise.resolve();
	expect(cleared).toBe(false);
	expect(parent.children!()[0].value.id()).toBe(first.id());
	second.removeFromParent();
	await Promise.resolve();
	expect(cleared).toBe(true);
	model.disconnect();
});

test("only the selected node emits transform, layer and component property changes", () => {
	const { root, first, second } = scene();
	const lens = first.createComponent(engine.Camera)!;
	const other = second.createComponent(engine.Camera)!;
	const events: string[] = [];
	engine.observeScene(root, (id, kind, index, field) => {
		expect(id).toBe(first.id());
		events.push(kind === "property" ? `${index}.${field}` : kind);
	}, first.id());
	for (let i = 0; i < 1000; ++i) {
		second.setLocal(engine.Matrix.identity());
		second.layer = i % 32;
		other.fov = 0.5 + i / 1000;
	}
	expect(events).toEqual([]);
	first.position = new engine.Vector3(2, 3, 4);
	first.euler = new engine.Vector3(0.2, 0.4, -1.1);
	first.scale = new engine.Vector3(2, 3, 4);
	expect(first.worldMatrix()._41).toBe(2);
	expect(first.euler.z).toBeCloseTo(-1.1);
	expect(first.scale.y).toBeCloseTo(3);
	first.layer = 7;
	lens.fov = 1;
	first.setComponentProperties(0, '{"nearClip":0.2}');
	engine.observeScene();
	first.setLocal(engine.Matrix.identity());
	expect(events).toEqual(["transform", "transform", "transform", "layer", "0.fov", "0."]);
});
