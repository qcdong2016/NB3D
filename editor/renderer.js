import { createRenderer } from "solid-js/universal";

export const {
	render, effect, memo, createComponent, createElement, createTextNode,
	insertNode, insert, spread, setProp, mergeProps, use,
} = globalThis.__vibeUI.createSolidRenderer(createRenderer);
