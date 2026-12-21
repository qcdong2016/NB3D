#include "Profiler.h"
#include "Audio.h"
#include "App.h"
#include <SDL3_mixer/SDL_mixer.h>
#include <algorithm>
#include <cmath>

namespace {
bool initialized = false;
MIX_Mixer* mixer = nullptr;
std::uint64_t generation = 1;
float masterGain = 1.f;

bool initialize()
{
	if (!initialized)
	{
		initialized = MIX_Init();
		if (initialized) App::get()->addShutdownHook(AudioMixer::shutdown);
	}
	return initialized;
}

float normalizedVolume(float value)
{
	return std::isfinite(value) ? std::clamp(value, 0.f, 1.f) : 0.f;
}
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
	App::get()->addShutdownHook(AudioMixer::shutdown);
	masterGain = normalizedVolume(volume);
	if (mixer) MIX_SetMixerGain(mixer, masterGain);
}

float AudioMixer::masterVolume()
{
	return masterGain;
}

void AudioMixer::shutdown()
{
	NB3D_PROFILE_SCOPE(Audio);
	if (initialized) MIX_Quit();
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
	if (!scene) stop();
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
	if (track_) MIX_SetTrackGain(track_, volume);
	for (auto* track : oneShots_) MIX_SetTrackGain(track, volume);
}

void AudioSource::setLoop(bool value)
{
	loop = value;
	if (track_ && generation_ == generation) MIX_SetTrackLoops(track_, loop ? -1 : 0);
}

MIX_Track* AudioSource::startTrack(AudioClip* clip, bool repeat, std::int64_t startMs)
{
	NB3D_PROFILE_SCOPE(Audio);
	if (!clip || !clip->audio_ || clip->generation_ != generation) return nullptr;
	if (generation_ != generation)
	{
		stop();
		generation_ = generation;
	}
	if (!mixer)
	{
		mixer = MIX_CreateMixerDevice(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, nullptr);
		if (!mixer) return nullptr;
		MIX_SetMixerGain(mixer, masterGain);
	}
	auto* track = MIX_CreateTrack(mixer);
	if (!track) return nullptr;

	const bool needsOptions = repeat || startMs > 0;
	const SDL_PropertiesID options = needsOptions ? SDL_CreateProperties() : 0;
	const bool played = (!needsOptions || options) &&
		(!repeat || SDL_SetNumberProperty(options, MIX_PROP_PLAY_LOOPS_NUMBER, -1)) &&
		(!startMs || SDL_SetNumberProperty(options, MIX_PROP_PLAY_START_MILLISECOND_NUMBER, startMs)) &&
		MIX_SetTrackAudio(track, clip->audio_) && MIX_SetTrackGain(track, normalizedVolume(volume)) && MIX_PlayTrack(track, options);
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
	track_ = startTrack(clip_.get(), loop, static_cast<std::int64_t>(seconds * 1000));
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
	if (generation_ == generation)
	{
		std::erase_if(oneShots_, [](MIX_Track* track) {
			if (MIX_TrackPlaying(track) || MIX_TrackPaused(track)) return false;
			MIX_DestroyTrack(track);
			return true;
		});
	}
	if (auto* track = startTrack(clip, false))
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
