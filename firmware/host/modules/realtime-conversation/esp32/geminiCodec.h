/* Gemini Live audio codec helpers: base64 for the JSON audio payloads and a
 * 24 kHz -> 48 kHz upsampler for the CoreS3 I2S clock. Plain C, no ESP-IDF,
 * so it is host-tested (npm run test:gemini-native). */
#pragma once
#include <stddef.h>
#include <stdint.h>

static const char kGeminiB64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

static inline size_t geminiB64EncodedLen(size_t n) { return 4 * ((n + 2) / 3); }

/* Writes a NUL-terminated string; returns its length or -1 if cap is too small. */
static inline int geminiB64Encode(const uint8_t *in, size_t n, char *out, size_t cap)
{
	size_t len = geminiB64EncodedLen(n);
	if (cap < len + 1) return -1;
	char *o = out;
	for (size_t i = 0; i < n; i += 3) {
		uint32_t v = (uint32_t)in[i] << 16;
		if (i + 1 < n) v |= (uint32_t)in[i + 1] << 8;
		if (i + 2 < n) v |= in[i + 2];
		*o++ = kGeminiB64[(v >> 18) & 63];
		*o++ = kGeminiB64[(v >> 12) & 63];
		*o++ = i + 1 < n ? kGeminiB64[(v >> 6) & 63] : '=';
		*o++ = i + 2 < n ? kGeminiB64[v & 63] : '=';
	}
	*o = 0;
	return (int)len;
}

static inline int geminiB64Value(char c)
{
	if (c >= 'A' && c <= 'Z') return c - 'A';
	if (c >= 'a' && c <= 'z') return c - 'a' + 26;
	if (c >= '0' && c <= '9') return c - '0' + 52;
	if (c == '+') return 62;
	if (c == '/') return 63;
	return -1;
}

/* Returns decoded byte count, or -1 on an invalid character or small buffer. */
static inline int geminiB64Decode(const char *in, size_t n, uint8_t *out, size_t cap)
{
	while (n && in[n - 1] == '=') n--;
	size_t len = n * 3 / 4;
	if (len > cap) return -1;
	uint32_t acc = 0;
	int bits = 0;
	size_t o = 0;
	for (size_t i = 0; i < n; i++) {
		int v = geminiB64Value(in[i]);
		if (v < 0) return -1;
		acc = (acc << 6) | (uint32_t)v;
		bits += 6;
		if (bits >= 8) {
			bits -= 8;
			out[o++] = (uint8_t)(acc >> bits);
		}
	}
	return (int)o;
}

/* Linear 2x upsample; *prev carries the last input sample between calls so
 * message boundaries do not click. out must hold 2 * n samples. */
static inline void geminiUpsample2x(const int16_t *in, size_t n, int16_t *out, int16_t *prev)
{
	int32_t p = *prev;
	for (size_t i = 0; i < n; i++) {
		out[2 * i] = (int16_t)((p + in[i]) / 2);
		out[2 * i + 1] = in[i];
		p = in[i];
	}
	*prev = (int16_t)p;
}
