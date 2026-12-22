#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

// Mixer-thread state. All delay storage is allocated before installing callbacks.
class Reverb
{
	struct Comb
	{
		std::vector<float> delay;
		size_t cursor = 0;
		float filtered = 0;

		float process(float input)
		{
			const float sample = delay[cursor];
			filtered += 0.6f * (sample - filtered);
			delay[cursor] = input + 0.78f * filtered;
			if (++cursor == delay.size()) cursor = 0;
			return sample;
		}
	};

	std::array<Comb, 8> combs_;
	float wet_ = 0;
	float smoothing_ = 0;
	int tailFrames_ = 0;
	std::vector<float> send_;

public:
	void prepare(int frequency)
	{
		constexpr int lengths[] = {1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617};
		for (size_t i = 0; i < combs_.size(); ++i)
			combs_[i].delay.resize(std::max(1, lengths[i] * frequency / 44100));
		smoothing_ = 1.f - std::exp(-1.f / (0.08f * frequency));
		send_.resize(frequency);
	}

	void send(const float* pcm, int channels, int frames, float target)
	{
		if (target > 0) tailFrames_ = int(send_.size()) * 3;
		else if (wet_ == 0) return;
		for (int i = 0; i < std::min(frames, int(send_.size())); ++i, pcm += channels)
			send_[i] += channels == 1 ? pcm[0] : (pcm[0] + pcm[1]) * 0.5f;
	}

	// Return the reflections after summing groups so a short sound can ring
	// beyond the last decoded frame of its group.
	void mix(float* pcm, int channels, int frames, float target)
	{
		// Let the delay lines decay before bypassing the dry mixer.
		if (target > 0) tailFrames_ = int(send_.size()) * 3;
		else if (tailFrames_ <= 0) return;
		else tailFrames_ -= frames;
		for (int i = 0; i < frames; ++i, pcm += channels)
		{
			wet_ += (target - wet_) * smoothing_;
			if (target == 0 && wet_ < 0.00001f) wet_ = 0;
			float input = 0;
			if (i < int(send_.size()))
			{
				input = send_[i];
				send_[i] = 0;
			}
			input *= wet_;
			float left = 0, right = 0;
			for (size_t j = 0; j < combs_.size(); j += 2)
			{
				left += combs_[j].process(input);
				right += combs_[j + 1].process(input);
			}
			if (channels == 1) pcm[0] += (left + right) * 0.125f;
			else
			{
				pcm[0] += left * 0.25f;
				pcm[1] += right * 0.25f;
			}
		}
	}
};
