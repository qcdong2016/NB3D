#include "Profiler.h"
#include "Audio.h"
#include "App.h"
#include "Camera.h"
#include "Node.h"
#include "Reverb.h"
#include <SDL3_mixer/SDL_mixer.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>

namespace {
bool initialized = false;
MIX_Mixer* mixer = nullptr;
std::uint64_t generation = 1;

struct Bus
{
	MIX_Group* group = nullptr;
	std::atomic<float> gain{1.f};
};

std::array<Bus, 3> buses;
std::atomic<float> masterGain{1.f};
std::atomic<float> wet{0.f};
Reverb reverb;
std::vector<AudioListener*> listeners;
std::vector<AudioReverbZone*> zones;
std::vector<AudioSource*> sources;
std::vector<MIX_Track*> fading;
WeakPtr<Node> listener;

Bus& getBusState(AudioBus bus)
{
	return buses[bus <= AudioBus::Ambience ? size_t(bus) : size_t(AudioBus::Effects)];
}

void SDLCALL mixBus(void* data, MIX_Group*, const SDL_AudioSpec* spec, float* pcm, int samples)
{
	auto* bus = static_cast<Bus*>(data);
	const float gain = bus->gain.load();
	if (gain != 1.f)
		for (int i = 0; i < samples; ++i) pcm[i] *= gain;
	if (bus != &getBusState(AudioBus::Music))
		reverb.send(pcm, spec->channels, samples / spec->channels, wet.load());
}

void SDLCALL mixOutput(void*, MIX_Mixer*, const SDL_AudioSpec* spec, float* pcm, int samples)
{
	reverb.mix(pcm, spec->channels, samples / spec->channels, wet.load());
	const float gain = masterGain.load();
	if (gain != 1.f)
		for (int i = 0; i < samples; ++i) pcm[i] *= gain;
}

bool openMixer()
{
	if (mixer) return true;
	auto* device = MIX_CreateMixerDevice(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, nullptr);
	if (!device) return false;
	SDL_AudioSpec spec{};
	bool ready = MIX_GetMixerFormat(device, &spec);
	if (ready) reverb.prepare(spec.freq);
	for (auto& bus : buses)
	{
		if (!ready) break;
		bus.group = MIX_CreateGroup(device);
		ready = bus.group && MIX_SetGroupPostMixCallback(bus.group, mixBus, &bus);
	}
	if (!ready || !MIX_SetPostMixCallback(device, mixOutput, nullptr))
	{
		MIX_DestroyMixer(device);
		reverb = {};
		return false;
	}
	mixer = device;
	return true;
}

Vector3 offset(Node* node, const Matrix& origin)
{
	const auto world = node->worldMatrix();
	return {world._41 - origin._41, world._42 - origin._42, world._43 - origin._43};
}

int fadeMilliseconds(float seconds)
{
	return std::isfinite(seconds) ? int(std::clamp(seconds, 0.f, 30.f) * 1000) : 0;
}

bool releaseFinishedTrack(MIX_Track* track)
{
	if (MIX_TrackPlaying(track) || MIX_TrackPaused(track)) return false;
	MIX_DestroyTrack(track);
	return true;
}

bool initialize()
{
	if (!initialized) initialized = MIX_Init();
	return initialized;
}

float normalizedVolume(float value)
{
	return std::isfinite(value) ? std::clamp(value, 0.f, 1.f) : 0.f;
}
}

class AudioSystem final : public System
{
	void onStart(Game& game) override { AudioMixer::update(game.camera()); }
	void onPause(Game& game) override { AudioMixer::setScenePaused(game.root(), true); }
	void onResume(Game& game) override { AudioMixer::setScenePaused(game.root(), false); }
	void onUpdate(Game& game, UpdatePhase, double) override { AudioMixer::update(game.camera()); }
	void onStop(Game& game, bool transition) override { AudioMixer::endScene(game.root(), transition); }
};

void audio_init(App& app)
{
	app.registerSystem<AudioSystem>({UpdatePhase::PostUpdate});
	app.addShutdownHook(AudioMixer::shutdown);
}

AudioClip::~AudioClip()
{
	if (audio_ && generation_ == generation) MIX_DestroyAudio(audio_);
}

SharedPtr<AudioClip> AudioClip::load(std::string path, bool predecode)
{
	auto clip = makeShared<AudioClip>();
	return clip->open(path, predecode) ? clip : SharedPtr<AudioClip>{};
}

bool AudioClip::open(const std::string& path, bool predecode)
{
	NB3D_PROFILE_SCOPE(Audio);
	if (!initialize()) return false;
	auto* audio = MIX_LoadAudio(nullptr, path.c_str(), predecode);
	if (!audio) return false;
	if (audio_ && generation_ == generation) MIX_DestroyAudio(audio_);
	audio_ = audio;
	generation_ = generation;
	path_ = path;
	return true;
}

double AudioClip::duration() const
{
	NB3D_PROFILE_SCOPE(Audio);
	if (!audio_ || generation_ != generation) return 0;
	const auto frames = MIX_GetAudioDuration(audio_);
	return frames > 0 ? MIX_AudioFramesToMS(audio_, frames) / 1000.0 : 0;
}

double AudioClip::probeDuration(std::string path)
{
	const auto clip = load(std::move(path), false);
	return clip ? clip->duration() : -1.0;
}

void AudioMixer::setMasterVolume(float volume)
{
	NB3D_PROFILE_SCOPE(Audio);
	masterGain = normalizedVolume(volume);
}

float AudioMixer::masterVolume()
{
	return masterGain;
}

void AudioListener::onSceneSet(Scene* scene)
{
	if (scene) listeners.push_back(this);
	else std::erase(listeners, this);
}

void AudioReverbZone::onSceneSet(Scene* scene)
{
	if (scene) zones.push_back(this);
	else std::erase(zones, this);
}

void AudioMixer::setBusVolume(AudioBus bus, float volume)
{
	getBusState(bus).gain = normalizedVolume(volume);
}

float AudioMixer::getBusVolume(AudioBus bus)
{
	return getBusState(bus).gain.load();
}

void AudioMixer::update(Camera* camera)
{
	NB3D_PROFILE_SCOPE(Audio);
	std::erase_if(fading, releaseFinishedTrack);
	auto* scene = camera ? camera->getScene() : nullptr;
	if (!scene) return;
	AudioListener* selected = nullptr;
	for (auto* item : listeners)
		if (item->getScene() == scene && item->enabled && (!selected || item->priority > selected->priority))
			selected = item;
	listener = WeakPtr<Node>(selected ? selected->getNode() : camera->getNode());
	const auto world = listener->worldMatrix();
	float amount = 0;
	for (auto* zone : zones)
	{
		if (zone->getScene() != scene) continue;
		auto delta = offset(zone->getNode(), world);
		const float depth = zone->radius - glm_vec3_norm(delta.v);
		if (depth <= 0) continue;
		const float weight = zone->blendDistance > 0 ? normalizedVolume(depth / zone->blendDistance) : 1.f;
		amount = std::max(amount, normalizedVolume(zone->wet) * weight);
	}
	wet = amount;
	for (auto* source : sources)
	{
		if (source->getScene() != scene || source->generation_ != generation) continue;
		std::erase_if(source->oneShots_, releaseFinishedTrack);
		if (!source->spatial && !source->wasSpatial_) continue;
		source->wasSpatial_ = source->spatial;
		if (source->track_) source->applySpatial(source->track_);
		for (auto* track : source->oneShots_) source->applySpatial(track);
	}
}

void AudioMixer::setScenePaused(Node* root, bool paused)
{
	for (auto* source : sources)
	{
		if (source->getScene() != root->getScene() || source->pausedByScene_ == paused) continue;
		if (paused)
		{
			if (!source->isPlaying()) continue;
			source->resumeClip_ = !source->isPaused() && source->pause();
		}
		else if (source->resumeClip_) source->resume();
		source->setOneShotsPaused(paused);
		source->pausedByScene_ = paused;
	}
}

void AudioMixer::endScene(Node* root, bool transition)
{
	wet = 0;
	listener = {};
	if (!transition)
	{
		for (auto* track : fading) MIX_DestroyTrack(track);
		fading.clear();
		return;
	}
	if (!root || !root->getScene()) return;
	for (auto* source : sources)
	{
		if (source->getScene() != root->getScene() || source->getBus() != AudioBus::Music ||
			source->generation_ != generation || !source->track_ || !MIX_TrackPlaying(source->track_)) continue;
		auto* track = source->track_;
		const auto frames = MIX_TrackMSToFrames(track, fadeMilliseconds(source->fadeSeconds));
		if (frames > 0 && !MIX_TrackPaused(track) && MIX_StopTrack(track, frames))
		{
			// Keep the SDL track alive independently of the outgoing scene.
			fading.push_back(track);
			source->track_ = nullptr;
		}
	}
}

void AudioSource::setBus(AudioBus bus)
{
	bus_ = bus <= AudioBus::Ambience ? bus : AudioBus::Effects;
	if (generation_ != generation) return;
	auto* group = getBusState(bus_).group;
	if (track_) MIX_SetTrackGroup(track_, group);
	for (auto* track : oneShots_) MIX_SetTrackGroup(track, group);
}

void AudioSource::applySpatial(MIX_Track* track) const
{
	float gain = normalizedVolume(volume);
	if (spatial && listener.get() && getNode() && listener->getScene() == getScene())
	{
		const auto world = listener->worldMatrix();
		auto delta = offset(getNode(), world);
		const float distance = glm_vec3_norm(delta.v);
		const float nearDistance = std::max(0.01f, minDistance);
		const float farDistance = std::max(nearDistance + 0.01f, maxDistance);
		// SDL uses inverse distance beyond one unit and faces -Z. Remove
		// inherited scale before projecting onto the listener's axes.
		auto project = [&](Vector3 axis) {
			glm_vec3_normalize(axis.v);
			return glm_vec3_dot(delta.v, axis.v) / nearDistance;
		};
		const MIX_Point3D point{project({world._11, world._12, world._13}),
			project({world._21, world._22, world._23}), -project({world._31, world._32, world._33})};
		MIX_SetTrack3DPosition(track, &point);
		gain *= normalizedVolume((farDistance - distance) / (farDistance - nearDistance));
	}
	else MIX_SetTrack3DPosition(track, nullptr);
	MIX_SetTrackGain(track, gain);
}

void AudioMixer::shutdown()
{
	NB3D_PROFILE_SCOPE(Audio);
	if (initialized) MIX_Quit();
	fading.clear();
	listener = {};
	wet = 0;
	reverb = {};
	for (auto& bus : buses)
	{
		bus.group = nullptr;
		bus.gain = 1.f;
	}
	initialized = false;
	mixer = nullptr;
	masterGain = 1.f;
	++generation;
}

AudioSource::~AudioSource()
{
	stop();
}

void AudioSource::onSceneSet(Scene* scene)
{
	if (scene) sources.push_back(this);
	else
	{
		std::erase(sources, this);
		stop();
	}
}

void AudioSource::setClip(AudioClip* clip)
{
	NB3D_PROFILE_SCOPE(Audio);
	if (clip_.get() == clip) return;
	if (track_ && generation_ == generation) MIX_DestroyTrack(track_);
	track_ = nullptr;
	clip_ = SharedPtr<AudioClip>(clip);
}

std::string AudioSource::clipPath() const
{
	return clip_ && clip_->generation_ == generation ? clip_->Path() : std::string{};
}

void AudioSource::setVolume(float value)
{
	NB3D_PROFILE_SCOPE(Audio);
	volume = normalizedVolume(value);
	if (generation_ != generation) return;
	if (track_) applySpatial(track_);
	for (auto* track : oneShots_) applySpatial(track);
}

void AudioSource::setLoop(bool value)
{
	loop = value;
	if (track_ && generation_ == generation) MIX_SetTrackLoops(track_, loop ? -1 : 0);
}

MIX_Track* AudioSource::startTrack(AudioClip* clip, bool repeat, std::int64_t startMs, bool fade)
{
	NB3D_PROFILE_SCOPE(Audio);
	if (!clip || !clip->audio_ || clip->generation_ != generation) return nullptr;
	if (generation_ != generation)
	{
		stop();
		generation_ = generation;
	}
	if (!openMixer()) return nullptr;
	auto* track = MIX_CreateTrack(mixer);
	if (!track) return nullptr;

	const int fadeMs = fade && bus_ == AudioBus::Music ? fadeMilliseconds(fadeSeconds) : 0;
	applySpatial(track);
	wasSpatial_ |= spatial;
	const bool needsOptions = repeat || startMs > 0 || fadeMs > 0;
	const SDL_PropertiesID options = needsOptions ? SDL_CreateProperties() : 0;
	const bool played = (!needsOptions || options) &&
		(!repeat || SDL_SetNumberProperty(options, MIX_PROP_PLAY_LOOPS_NUMBER, -1)) &&
		(!startMs || SDL_SetNumberProperty(options, MIX_PROP_PLAY_START_MILLISECOND_NUMBER, startMs)) &&
		(!fadeMs || SDL_SetNumberProperty(options, MIX_PROP_PLAY_FADE_IN_MILLISECONDS_NUMBER, fadeMs)) &&
		MIX_SetTrackGroup(track, getBusState(bus_).group) &&
		MIX_SetTrackAudio(track, clip->audio_) && MIX_PlayTrack(track, options);
	if (options) SDL_DestroyProperties(options);
	if (played) return track;
	MIX_DestroyTrack(track);
	return nullptr;
}

bool AudioSource::play()
{
	return playFrom(0);
}

bool AudioSource::playFrom(double seconds)
{
	NB3D_PROFILE_SCOPE(Audio);
	if (!clip_ || !std::isfinite(seconds) || seconds < 0 || (seconds > 0 && seconds >= clip_->duration()))
		return false;
	if (track_ && generation_ == generation) MIX_DestroyTrack(track_);
	track_ = startTrack(clip_.get(), loop, static_cast<std::int64_t>(seconds * 1000), true);
	return track_ != nullptr;
}

bool AudioSource::pause()
{
	NB3D_PROFILE_SCOPE(Audio);
	return track_ && generation_ == generation && MIX_PauseTrack(track_);
}

bool AudioSource::resume()
{
	NB3D_PROFILE_SCOPE(Audio);
	return isPaused() && MIX_ResumeTrack(track_);
}

bool AudioSource::isPaused() const
{
	NB3D_PROFILE_SCOPE(Audio);
	return track_ && generation_ == generation && MIX_TrackPaused(track_);
}

double AudioSource::playbackTime() const
{
	NB3D_PROFILE_SCOPE(Audio);
	if (!track_ || generation_ != generation) return 0;
	const auto frames = MIX_GetTrackPlaybackPosition(track_);
	return frames > 0 ? MIX_TrackFramesToMS(track_, frames) / 1000.0 : 0;
}

bool AudioSource::seek(double seconds)
{
	NB3D_PROFILE_SCOPE(Audio);
	if (!track_ || generation_ != generation || !clip_ || !std::isfinite(seconds) || seconds < 0 ||
		seconds > clip_->duration()) return false;
	const auto frames = MIX_TrackMSToFrames(track_, static_cast<std::int64_t>(seconds * 1000));
	return frames >= 0 && MIX_SetTrackPlaybackPosition(track_, frames);
}

bool AudioSource::playOneShot(AudioClip* clip)
{
	NB3D_PROFILE_SCOPE(Audio);
	if (generation_ == generation) std::erase_if(oneShots_, releaseFinishedTrack);
	if (auto* track = startTrack(clip, false, 0, false))
	{
		oneShots_.push_back(track);
		return true;
	}
	return false;
}

void AudioSource::setOneShotsPaused(bool paused)
{
	NB3D_PROFILE_SCOPE(Audio);
	if (generation_ != generation) return;
	for (auto* track : oneShots_)
	{
		if (paused) MIX_PauseTrack(track);
		else MIX_ResumeTrack(track);
	}
}

void AudioSource::stop()
{
	pausedByScene_ = false;
	resumeClip_ = false;
	NB3D_PROFILE_SCOPE(Audio);
	if (generation_ == generation)
	{
		if (track_) MIX_DestroyTrack(track_);
		for (auto* track : oneShots_) MIX_DestroyTrack(track);
	}
	track_ = nullptr;
	oneShots_.clear();
}

bool AudioSource::isPlaying() const
{
	NB3D_PROFILE_SCOPE(Audio);
	return generation_ == generation && ((track_ && MIX_TrackPlaying(track_)) ||
		std::any_of(oneShots_.begin(), oneShots_.end(), MIX_TrackPlaying));
}
