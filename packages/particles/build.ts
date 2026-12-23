import type { NativePackage } from "../native";

export default {
	sources: ["native/ParticleSystem.cpp", "native/ParticlePipeline.cpp"],
	includes: ["native"],
	links: ["core"],
} satisfies NativePackage;
