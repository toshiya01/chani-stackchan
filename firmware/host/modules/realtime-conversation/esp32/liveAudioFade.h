/* Edge smoothing for playback gaps. A jump between a sample and digital
 * silence is heard as a click, so ramp into silence from the last sample and
 * ramp back up when playback resumes. Plain C, no ESP-IDF, so it can be
 * tested on the host (see __tests__/live-audio-fade). */
#pragma once
#include <stddef.h>
#include <stdint.h>

#define LIVE_AUDIO_FADE_SAMPLES 240 /* 5 ms at 48 kHz */

/* Scale the first LIVE_AUDIO_FADE_SAMPLES of a resumed block from 0 to 1. */
static inline void liveAudioFadeIn(int16_t *pcm, size_t count)
{
	for (size_t i = 0; i < count && i < LIVE_AUDIO_FADE_SAMPLES; i++)
		pcm[i] = (int16_t)((int32_t)pcm[i] * (int32_t)i / LIVE_AUDIO_FADE_SAMPLES);
}

/* pcm holds `got` real samples followed by padding up to `total`. Replace the
 * padding with a linear ramp from the last audible value down to 0. `from` is
 * used when got == 0 (the previous block ended with audio). Returns the last
 * sample written so the next block can continue an unfinished ramp. */
static inline int16_t liveAudioFadeOut(int16_t *pcm, size_t got, size_t total, int16_t from)
{
	if (got) from = pcm[got - 1];
	for (size_t i = got; i < total; i++) {
		size_t k = i - got + 1;
		pcm[i] = k >= LIVE_AUDIO_FADE_SAMPLES ? 0
			: (int16_t)((int32_t)from * (int32_t)(LIVE_AUDIO_FADE_SAMPLES - k) / LIVE_AUDIO_FADE_SAMPLES);
	}
	return total ? pcm[total - 1] : from;
}
