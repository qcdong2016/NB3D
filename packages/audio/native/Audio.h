#pragma once

#include "Component.h"
#include "Resource.h"
#include "Audio.generated.h"
#include <cstdint>
#include <string>
#include <vector>

class Camera;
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

NB3DEnum()
enum class AudioBus : uint8_t
{
	Music,
	Effects,
	Ambience,
};

NB3DClass()
class AudioListener : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty()
	bool enabled = true;
	NB3DProperty()
	int priority = 0;

protected:
	void onSceneSet(Scene* scene) override;
};

NB3DClass()
class AudioReverbZone : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty({ Range: [0.1, 1000], Step: 0.1 })
	float radius = 10.f;
	NB3DProperty({ Range: [0, 1000], Step: 0.1 })
	float blendDistance = 2.f;
	NB3DProperty({ Range: [0, 1], Step: 0.01 })
	float wet = 0.4f;

protected:
	void onSceneSet(Scene* scene) override;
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
	NB3DFunction()
	static void setBusVolume(AudioBus bus, float volume);
	NB3DFunction()
	static float getBusVolume(AudioBus bus);
	static void update(Camera* camera);
	static void setScenePaused(Node* root, bool paused);
	static void endScene(Node* root, bool transition);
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
	NB3DProperty({ Name: "bus", Type: "AudioBus", Get: "getBus", GetCall: "static_cast<int>(self->getBus())", Set: "setBus" });
	AudioBus getBus() const { return bus_; }
	void setBus(AudioBus bus);
	NB3DProperty({ EditCondition: "bus=Music", Range: [0, 30], Step: 0.05 })
	float fadeSeconds = 0.5f;
	NB3DProperty()
	bool spatial = false;
	NB3DProperty({ EditCondition: "spatial=true", Range: [0.01, 1000], Step: 0.1 })
	float minDistance = 1.f;
	NB3DProperty({ EditCondition: "spatial=true", Range: [0.01, 10000], Step: 0.1 })
	float maxDistance = 50.f;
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
	void stop();
	NB3DFunction()
	bool isPlaying() const;

protected:
	void onSceneSet(Scene* scene) override;

private:
	friend class AudioMixer;
	AudioBus bus_ = AudioBus::Effects;
	bool wasSpatial_ = false;
	bool pausedByScene_ = false;
	bool resumeClip_ = false;
	void setOneShotsPaused(bool paused);
	void applySpatial(MIX_Track* track) const;
	MIX_Track* startTrack(AudioClip* clip, bool repeat, std::int64_t startMs, bool fade);

	SharedPtr<AudioClip> clip_;
	MIX_Track* track_ = nullptr;
	std::vector<MIX_Track*> oneShots_;
	std::uint64_t generation_ = 0;
};
