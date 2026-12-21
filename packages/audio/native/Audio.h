#pragma once

#include "Component.h"
#include "Resource.h"
#include "Audio.generated.h"
#include <cstdint>
#include <string>
#include <vector>

struct MIX_Audio;
struct MIX_Track;

NB3DClass()
class AudioClip : public Resource
{
	GENERATED_BODY()
public:
	AudioClip() : Resource({}) {}
	~AudioClip() override;

	NB3DFunction()
	static SharedPtr<AudioClip> load(std::string path, bool predecode);
	NB3DFunction()
	static double probeDuration(std::string path);
	NB3DFunction()
	double duration() const;
	NB3DFunction()
	std::string path() const { return Path(); }

private:
	bool load(const std::string& path) override { return open(path, false); }
	bool open(const std::string& path, bool predecode);
	friend class AudioSource;
	MIX_Audio* audio_ = nullptr;
	std::uint64_t generation_ = 0;
};

NB3DClass()
class AudioMixer
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static void setMasterVolume(float volume);
	NB3DFunction()
	static float masterVolume();
	static void shutdown();
};

NB3DClass()
class AudioSource : public Component
{
	GENERATED_BODY()
public:
	~AudioSource() override;

	NB3DProperty({ Range: [0, 1], Step: 0.01, GetCall: "self->volume", SetCall: "self->setVolume((float)a0)" })
	float volume = 1.f;
	NB3DProperty({ GetCall: "self->loop", SetCall: "self->setLoop(a0)" })
	bool loop = false;
	NB3DProperty({ Name: "clip", Type: "AudioClip*", Get: "getClip", Set: "setClip", Optional: true });
	AudioClip* getClip() const { return clip_.get(); }
	void setVolume(float volume);
	void setLoop(bool value);

	NB3DFunction()
	void setClip(AudioClip* clip);
	NB3DFunction()
	std::string clipPath() const;
	NB3DFunction()
	bool play();
	NB3DFunction()
	bool playFrom(double seconds);
	NB3DFunction()
	bool pause();
	NB3DFunction()
	bool resume();
	NB3DFunction()
	bool isPaused() const;
	NB3DFunction()
	double playbackTime() const;
	NB3DFunction()
	bool seek(double seconds);
	NB3DFunction()
	bool playOneShot(AudioClip* clip);
	NB3DFunction()
	void setOneShotsPaused(bool paused);
	NB3DFunction()
	void stop();
	NB3DFunction()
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
