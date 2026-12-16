#pragma once

#include "Component.h"
#include "Audio.generated.h"
#include <cstdint>
#include <string>
#include <vector>

struct MIX_Audio;
struct MIX_Track;

VibeClass()
class AudioClip : public RefCounted
{
	GENERATED_BODY()
public:
	~AudioClip() override;

	VibeFunction()
	static SharedPtr<AudioClip> load(std::string path, bool predecode);
	VibeFunction()
	static double probeDuration(std::string path);
	VibeFunction()
	double duration() const;
	VibeFunction()
	std::string path() const { return path_; }

private:
	friend class AudioSource;
	MIX_Audio* audio_ = nullptr;
	std::uint64_t generation_ = 0;
	std::string path_;
};

VibeClass()
class AudioMixer
{
	GENERATED_BODY()
public:
	VibeFunction()
	static void setMasterVolume(float volume);
	VibeFunction()
	static float masterVolume();
	static void shutdown();
};

VibeClass()
class AudioSource : public Component
{
	GENERATED_BODY()
public:
	~AudioSource() override;

	VibeProperty({ Range: [0, 1], Step: 0.01, GetCall: "self->volume", SetCall: "self->setVolume((float)a0)" })
	float volume = 1.f;
	VibeProperty({ GetCall: "self->loop", SetCall: "self->setLoop(a0)" })
	bool loop = false;
	VibeProperty({ Name: "clip", Type: "AudioClip*", MetadataOnly: true, AssetReference: "audioClip" });
	void setVolume(float volume);
	void setLoop(bool value);

	VibeFunction()
	void setClip(AudioClip* clip);
	VibeFunction()
	std::string clipPath() const;
	VibeFunction()
	bool play();
	VibeFunction()
	bool playFrom(double seconds);
	VibeFunction()
	bool pause();
	VibeFunction()
	bool resume();
	VibeFunction()
	bool isPaused() const;
	VibeFunction()
	double playbackTime() const;
	VibeFunction()
	bool seek(double seconds);
	VibeFunction()
	bool playOneShot(AudioClip* clip);
	VibeFunction()
	void stop();
	VibeFunction()
	bool isPlaying() const;

protected:
	void onSceneSet(Scene* scene) override;

private:
	MIX_Track* startTrack(AudioClip* clip, bool repeat, std::int64_t startMs = 0);

	SharedPtr<AudioClip> clip_;
	MIX_Track* track_ = nullptr;
	std::vector<MIX_Track*> oneShots_;
	std::uint64_t generation_ = 0;
};
