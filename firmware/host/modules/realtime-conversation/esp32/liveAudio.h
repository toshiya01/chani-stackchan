// Copyright (c) 2026 Shinya Ishikawa
// SPDX-License-Identifier: Apache-2.0

#ifndef MOD_LIVE_AUDIO_H
#define MOD_LIVE_AUDIO_H

#include <stdatomic.h>
#include "esp_webrtc.h"

typedef struct LiveAudio LiveAudio;
typedef struct {
	unsigned captured, rendered, underruns, overruns;
	unsigned micLevel, cleanLevel, referenceLevel;
	unsigned outputIdleMs, silenceMs, maxSilenceMs, sourceSamples;
	unsigned requestedRate, requestedChannels, sourceFrameBytes;
	unsigned audibleMs;
	unsigned prefillMs; /* direct mode: current playback prefill */
} LiveAudioStats;

/* provider == NULL opens direct mode (no esp_capture/av_render) for non-WebRTC
 * transports, which then use liveAudioReadCapture/liveAudioWritePlayback. */
int liveAudioOpen(LiveAudio **audio, esp_webrtc_media_provider_t *provider);
/* Direct mode: 16 kHz mono PCM16 microphone, gated while the speaker is active.
 * Returns samples read (count) or 0 on timeout/stop. */
size_t liveAudioReadCapture(LiveAudio *audio, int16_t *pcm, size_t count, uint32_t timeoutMs);
/* Direct mode: 48 kHz mono PCM16 playback; blocks while the 1 s buffer is full. */
int liveAudioWritePlayback(LiveAudio *audio, const int16_t *pcm, size_t count);
/* Drop queued playback (server barge-in). */
void liveAudioFlushPlayback(LiveAudio *audio);
/* Direct mode: the server finished its answer. A later starvation is the normal end of
 * playback, not a stall, so it does not grow the prefill. Cleared by the next write. */
void liveAudioTurnComplete(LiveAudio *audio);
void liveAudioStop(LiveAudio *audio);
/* Stops without flushing the renderer, for a peer that is already gone. */
void liveAudioAbandon(LiveAudio *audio);
void liveAudioClose(LiveAudio *audio);
void liveAudioMute(LiveAudio *audio, bool mute);
void liveAudioVolume(LiveAudio *audio, unsigned volume);
void liveAudioStats(LiveAudio *audio, LiveAudioStats *stats);
int liveAudioError(LiveAudio *audio);
const char *liveAudioStage(LiveAudio *audio);
/* Optional native capture transform: mono PCM16 at 16 kHz, before encoding.
 * No-op by default. A strong application symbol may override the weak hook. */
void liveAudioTransformCapture(int16_t *samples, size_t count);

#endif
