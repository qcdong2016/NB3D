#pragma once
#include "RenderStats.h"
#include <SDL3/SDL_gpu.h>
#include <algorithm>
#include <cstring>
#include <type_traits>
#include <vector>

// Fullscreen passes are recorded in topological order. Each read depends on the
// most recent writer of that texture, allowing non-overlapping versions to share
// a physical target. SDL owns the backend transitions between render passes.
class RenderGraph
{
	struct Pass
	{
		SDL_GPUGraphicsPipeline* pipeline;
		SDL_GPUTexture* target;
		size_t first, offset;
		uint32_t count, bytes;
		bool live;
	};
	std::vector<Pass> passes_;
	std::vector<SDL_GPUTextureSamplerBinding> inputs_;
	std::vector<uint8_t> constants_;

public:
	void reset()
	{
		passes_.clear();
		inputs_.clear();
		constants_.clear();
	}

	template<class Uniforms, size_t N>
	bool add(SDL_GPUGraphicsPipeline* pipeline, SDL_GPUTexture* target,
		const SDL_GPUTextureSamplerBinding (&bindings)[N], const Uniforms& frame)
	{
		static_assert(std::is_trivially_copyable_v<Uniforms> && sizeof(Uniforms) % 16 == 0);
		if (!pipeline || !target) return false;
		for (const auto& input : bindings)
			if (!input.texture || !input.sampler || input.texture == target) return false;
		passes_.push_back({pipeline, target, inputs_.size(), constants_.size(), N, sizeof(frame), false});
		inputs_.insert(inputs_.end(), bindings, bindings + N);
		const auto* bytes = reinterpret_cast<const uint8_t*>(&frame);
		constants_.insert(constants_.end(), bytes, bytes + sizeof(frame));
		return true;
	}

	bool execute(SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* output)
	{
		if (passes_.empty() || passes_.back().target != output) return false;
		passes_.back().live = true;
		for (size_t i = passes_.size(); i-- > 0;)
		{
			const auto& node = passes_[i];
			if (!node.live) continue;
			for (size_t j = node.first; j < node.first + node.count; ++j)
				for (size_t k = i; k-- > 0;)
					if (passes_[k].target == inputs_[j].texture)
					{
						passes_[k].live = true;
						break;
					}
		}
		for (const auto& node : passes_)
		{
			if (!node.live) continue;
			SDL_GPUColorTargetInfo color{};
			color.texture = node.target;
			color.load_op = SDL_GPU_LOADOP_DONT_CARE;
			color.store_op = SDL_GPU_STOREOP_STORE;
			auto* pass = SDL_BeginGPURenderPass(cmd, &color, 1, nullptr);
			if (!pass) return false;
			SDL_BindGPUGraphicsPipeline(pass, node.pipeline);
			SDL_BindGPUFragmentSamplers(pass, 0, inputs_.data() + node.first, node.count);
			SDL_PushGPUFragmentUniformData(cmd, 0, constants_.data() + node.offset, node.bytes);
			SDL_DrawGPUPrimitives(pass, 3, 1, 0, 0);
			SDL_EndGPURenderPass(pass);
			RenderStats::draw(RenderStats::Pass::PostProcess, 3);
		}
		return true;
	}
};
