/* Host test for liveAudioFade.h: cc -I../../esp32 fade_test.c && ./a.out */
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include "liveAudioFade.h"

#define BLOCK 480

static void testFadeInStartsAtZeroAndReachesFull(void) {
	int16_t pcm[BLOCK];
	for (int i = 0; i < BLOCK; i++) pcm[i] = 10000;
	liveAudioFadeIn(pcm, BLOCK);
	assert(pcm[0] == 0);
	assert(pcm[120] == 5000);
	for (int i = 1; i < LIVE_AUDIO_FADE_SAMPLES; i++) assert(pcm[i] >= pcm[i - 1]);
	assert(pcm[LIVE_AUDIO_FADE_SAMPLES] == 10000 && pcm[BLOCK - 1] == 10000);
}

static void testFadeOutPartialBlockHasNoJump(void) {
	int16_t pcm[BLOCK] = {0};
	for (int i = 0; i < 100; i++) pcm[i] = -20000;
	int16_t last = liveAudioFadeOut(pcm, 100, BLOCK, 0);
	assert(pcm[99] == -20000);
	for (int i = 100; i < BLOCK; i++) assert(abs(pcm[i] - pcm[i - 1]) <= 20000 / LIVE_AUDIO_FADE_SAMPLES + 1);
	assert(pcm[100 + LIVE_AUDIO_FADE_SAMPLES - 1] == 0 && pcm[BLOCK - 1] == 0 && last == 0);
}

static void testFadeOutEmptyBlockContinuesFromPrevious(void) {
	int16_t pcm[BLOCK];
	int16_t last = liveAudioFadeOut(pcm, 0, BLOCK, 12000);
	assert(abs(pcm[0] - 12000) <= 12000 / LIVE_AUDIO_FADE_SAMPLES + 1);
	assert(pcm[BLOCK - 1] == 0 && last == 0);
}

static void testFadeOutRampCrossesBlockBoundary(void) {
	int16_t pcm[BLOCK];
	for (int i = 0; i < BLOCK; i++) pcm[i] = 8000;
	int16_t last = liveAudioFadeOut(pcm, BLOCK - 10, BLOCK, 0);
	assert(last > 0 && last < 8000);
	int16_t next[BLOCK];
	assert(liveAudioFadeOut(next, 0, BLOCK, last) == 0);
	assert(next[0] <= last);
}

int main(void) {
	testFadeInStartsAtZeroAndReachesFull();
	testFadeOutPartialBlockHasNoJump();
	testFadeOutEmptyBlockContinuesFromPrevious();
	testFadeOutRampCrossesBlockBoundary();
	puts("live-audio-fade: 4 tests passed");
	return 0;
}
