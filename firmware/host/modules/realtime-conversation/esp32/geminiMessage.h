/* Routes one Gemini Live server message (BidiGenerateContentServerMessage).
 * Audio is decoded and handed to onAudio (24 kHz mono PCM16, native side only);
 * everything else is forwarded to JS as compact JSON with the audio stripped. */
#pragma once
#include <stddef.h>
#include <stdint.h>

typedef struct {
	void (*onSetupComplete)(void *ctx);
	void (*onInterrupted)(void *ctx);
	void (*onAudio)(void *ctx, const int16_t *pcm, size_t samples);
	void (*forward)(void *ctx, const char *json);
	/* serverContent.turnComplete == true: the server has sent its whole answer */
	void (*onTurnComplete)(void *ctx);
} GeminiMessageSink;

/* Returns 0, or -1 when the payload is not valid JSON. */
int geminiHandleMessage(const char *json, size_t len, const GeminiMessageSink *sink, void *ctx);
