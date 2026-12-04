/* Host test for the Gemini Live native helpers (no ESP-IDF).
 * npm run test:gemini-native   (needs a host build once, for managed cJSON) */
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "geminiCodec.h"
#include "geminiMessage.h"

static void testBase64RoundTrip(void) {
	const char *cases[] = {"", "f", "fo", "foo", "foob", "fooba", "foobar"};
	const char *encoded[] = {"", "Zg==", "Zm8=", "Zm9v", "Zm9vYg==", "Zm9vYmE=", "Zm9vYmFy"};
	for (int i = 0; i < 7; i++) {
		char out[16];
		size_t n = strlen(cases[i]);
		assert(geminiB64EncodedLen(n) == strlen(encoded[i]));
		assert(geminiB64Encode((const uint8_t *)cases[i], n, out, sizeof out) == (int)strlen(encoded[i]));
		assert(!strcmp(out, encoded[i]));
		uint8_t back[16];
		assert(geminiB64Decode(encoded[i], strlen(encoded[i]), back, sizeof back) == (int)n);
		assert(!memcmp(back, cases[i], n));
	}
	uint8_t tiny[1];
	assert(geminiB64Decode("Zm9v", 4, tiny, sizeof tiny) == -1); /* buffer too small */
	assert(geminiB64Decode("Zm9!", 4, tiny, 3) == -1);           /* invalid character */
}

static void testUpsampleIsContinuousAcrossCalls(void) {
	int16_t prev = 0, out[8];
	const int16_t a[2] = {100, 200}, b[2] = {300, 400};
	geminiUpsample2x(a, 2, out, &prev);
	geminiUpsample2x(b, 2, out + 4, &prev);
	const int16_t expect[8] = {50, 100, 150, 200, 250, 300, 350, 400};
	assert(!memcmp(out, expect, sizeof expect));
	assert(prev == 400);
}

typedef struct { int setup, interrupted, turns, samples; char forwarded[512]; } Sink;
static void onTurnComplete(void *c) { ((Sink *)c)->turns++; }
static void onSetup(void *c) { ((Sink *)c)->setup++; }
static void onInterrupted(void *c) { ((Sink *)c)->interrupted++; }
static void onAudio(void *c, const int16_t *pcm, size_t n) {
	Sink *s = c;
	s->samples += n;
	assert(pcm[0] == 0x0201); /* little-endian bytes 01 02 */
}
static void onForward(void *c, const char *json) { snprintf(((Sink *)c)->forwarded, sizeof ((Sink *)c)->forwarded, "%s", json); }
static const GeminiMessageSink sinkOps = {onSetup, onInterrupted, onAudio, onForward, onTurnComplete};

static void testMessageRouting(void) {
	Sink s = {0};
	/* setupComplete is consumed natively and also forwarded so JS can resolve connect() */
	assert(geminiHandleMessage("{\"setupComplete\":{}}", 20, &sinkOps, &s) == 0);
	assert(s.setup == 1 && strstr(s.forwarded, "setupComplete"));

	/* audio is played natively and stripped; an audio-only message is not forwarded */
	s.forwarded[0] = 0;
	const char *audio = "{\"serverContent\":{\"modelTurn\":{\"parts\":[{\"inlineData\":{\"mimeType\":\"audio/pcm;rate=24000\",\"data\":\"AQIDBA==\"}}]}}}";
	assert(geminiHandleMessage(audio, strlen(audio), &sinkOps, &s) == 0);
	assert(s.samples == 2 && s.forwarded[0] == 0);

	/* transcripts / turnComplete survive the strip and reach JS without audio */
	const char *mixed = "{\"serverContent\":{\"modelTurn\":{\"parts\":[{\"inlineData\":{\"data\":\"AQI=\"}}]},\"outputTranscription\":{\"text\":\"hi\"},\"turnComplete\":true}}";
	assert(geminiHandleMessage(mixed, strlen(mixed), &sinkOps, &s) == 0);
	assert(strstr(s.forwarded, "turnComplete") && strstr(s.forwarded, "hi") && !strstr(s.forwarded, "AQI"));
	/* the router reports the end of a turn once, and JS still sees it */
	assert(s.turns == 1);
	const char *notDone = "{\"serverContent\":{\"turnComplete\":false}}";
	assert(geminiHandleMessage(notDone, strlen(notDone), &sinkOps, &s) == 0 && s.turns == 1);

	/* barge-in flushes playback */
	const char *cut = "{\"serverContent\":{\"interrupted\":true}}";
	assert(geminiHandleMessage(cut, strlen(cut), &sinkOps, &s) == 0);
	assert(s.interrupted == 1);

	assert(geminiHandleMessage("{not json", 9, &sinkOps, &s) == -1);
}

int main(void) {
	testBase64RoundTrip();
	testUpsampleIsContinuousAcrossCalls();
	testMessageRouting();
	puts("gemini-native: 3 tests passed");
	return 0;
}
