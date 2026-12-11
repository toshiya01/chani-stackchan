// Gemini Live transport: one WSS connection carrying JSON. Audio never reaches
// JavaScript: the WebSocket task decodes base64 24 kHz PCM, upsamples to 48 kHz
// and feeds liveAudio; the uplink task base64-encodes 16 kHz microphone chunks.
// JS only sees small control events (setupComplete, transcripts, turnComplete,
// toolCall, goAway) through the same poll protocol as the WebRTC transport.

#include "xsmc.h"
#include "xsHost.h"
#include "esp_websocket_client.h"
#include "geminiRoots.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "liveAudio.h"
#include "geminiCodec.h"
#include "geminiMessage.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/queue.h"
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define EVENT_BYTES 65536
#define EVENT_COUNT 64
#define COMMAND_COUNT 8
#define MESSAGE_MAX (1024 * 1024)
/* 100 ms per message: 40 ms chunks (25 TLS records/s) stalled the 5.7 KB TCP send buffer. */
#define MIC_SAMPLES 1600
#define MIC_TIMEOUT_MS 250
#define SEND_TIMEOUT_MS 1000
#define MAX_SEND_FAILURES 5
#define URL_PREFIX "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key="

enum { kOpen = 1, kMessage, kError, kClosed, kSend };
typedef struct { int type, size, code; char *data; } GeminiEvent;
typedef struct {
	QueueHandle_t events, commands;
	atomic_bool stopping, done, muted, connected, setupDone, closedSent, rxBusy;
	atomic_uint rxSamples, lastAudioTick;
	/* receive-path timing (diagnostics): bytes, frames, slowest handler, longest mid-frame stall */
	atomic_uint rxBytes, rxFrames, handleMaxUs, midFrameGapMaxMs;
	int64_t lastChunkUs;
	atomic_int failure;
	atomic_uint queuedBytes, volume, audioMessages, interruptions, micChunks, micDrops, lastPollTick;
	int sendFailures;
	bool started, errorRead;
	_Atomic(const char *) failureStage;
	char errorText[160]; /* esp_websocket_client's own error message (numbers only, no URL) */
	char *key;
	bool discard; /* bench: count received bytes, skip parse/playback */
	char *endpoint; /* optional ws:// or wss:// override (bench servers); NULL = Google */
	esp_websocket_client_handle_t ws;
	LiveAudio *audio;
	char *rx;
	size_t rxCap;
	int16_t upsamplePrev;
	int16_t *upsampled;
	size_t upsampledCap;
	LiveAudioStats stats;
	portMUX_TYPE lock;
} GeminiTransport;

static _Atomic(GeminiTransport *) gOwner;

static void fail(GeminiTransport *t, int code, const char *stage)
{
	int expected = 0;
	if (atomic_compare_exchange_strong(&t->failure, &expected, code ? code : -1)) {
		atomic_store(&t->failureStage, stage);
		ESP_LOGE("gemini", "failed at %s: 0x%x", stage, code); /* never the URL: it carries the key */
	}
}
static void enqueue(GeminiTransport *t, int type, const char *data)
{
	if (atomic_load(&t->stopping) && type != kClosed) return;
	int size = data ? strlen(data) : 0;
	if (size > EVENT_BYTES) { fail(t, ESP_ERR_INVALID_SIZE, "event_size"); return; }
	if (atomic_fetch_add(&t->queuedBytes, size) + size > EVENT_BYTES) {
		atomic_fetch_sub(&t->queuedBytes, size); fail(t, ESP_ERR_NO_MEM, "event_queue"); return;
	}
	GeminiEvent ev = {.type = type, .size = size};
	if (size && !(ev.data = strdup(data))) { atomic_fetch_sub(&t->queuedBytes, size); fail(t, ESP_ERR_NO_MEM, "event_alloc"); return; }
	if (xQueueSend(t->events, &ev, 0) != pdPASS) {
		free(ev.data); atomic_fetch_sub(&t->queuedBytes, size); fail(t, ESP_ERR_NO_MEM, "event_queue");
	}
}

/* --- downlink (runs on the esp_websocket_client task) --- */
static void onSetupComplete(void *ctx) { atomic_store(&((GeminiTransport *)ctx)->setupDone, true); }
static void onInterrupted(void *ctx)
{
	GeminiTransport *t = ctx;
	atomic_fetch_add(&t->interruptions, 1);
	liveAudioFlushPlayback(t->audio);
	liveAudioTurnComplete(t->audio); /* a barge-in ends the answer; the empty queue is not a stall */
}
static void onAudio(void *ctx, const int16_t *pcm, size_t n)
{
	GeminiTransport *t = ctx;
	if (n * 2 > t->upsampledCap) {
		int16_t *next = heap_caps_realloc(t->upsampled, n * 2 * sizeof(int16_t), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
		if (!next) { fail(t, ESP_ERR_NO_MEM, "upsample_alloc"); return; }
		t->upsampled = next;
		t->upsampledCap = n * 2;
	}
	geminiUpsample2x(pcm, n, t->upsampled, &t->upsamplePrev);
	atomic_fetch_add(&t->audioMessages, 1);
	atomic_fetch_add(&t->rxSamples, n);
	atomic_store(&t->lastAudioTick, xTaskGetTickCount());
	liveAudioWritePlayback(t->audio, t->upsampled, n * 2);
}
static void onForward(void *ctx, const char *json) { enqueue(ctx, kMessage, json); }
static void onTurnComplete(void *ctx) { liveAudioTurnComplete(((GeminiTransport *)ctx)->audio); }
static const GeminiMessageSink sink = {onSetupComplete, onInterrupted, onAudio, onForward, onTurnComplete};

static void onWebSocket(void *arg, esp_event_base_t base, int32_t id, void *data)
{
	GeminiTransport *t = arg;
	esp_websocket_event_data_t *ev = data;
	switch (id) {
	case WEBSOCKET_EVENT_CONNECTED:
		atomic_store(&t->connected, true);
		enqueue(t, kOpen, NULL);
		break;
	case WEBSOCKET_EVENT_DISCONNECTED:
	case WEBSOCKET_EVENT_CLOSED:
		atomic_store(&t->connected, false);
		if (!atomic_exchange(&t->closedSent, true)) enqueue(t, kClosed, NULL);
		break;
	case WEBSOCKET_EVENT_ERROR: {
		if (atomic_load(&t->stopping)) break;
		/* ESP_LOG goes to UART0 on this board, so surface the cause as the code JS logs. */
		/* The client fills the TLS/socket fields only for TCP_TRANSPORT errors; they are
		 * uninitialized stack otherwise, so branch on error_type first. */
		const esp_websocket_error_codes_t *e = &ev->error_handle;
		if (ev->data_ptr && ev->data_len > 0 && !t->errorText[0])
			snprintf(t->errorText, sizeof t->errorText, "%.*s", ev->data_len, ev->data_ptr);
		if (e->error_type == WEBSOCKET_ERROR_TYPE_HANDSHAKE)
			fail(t, e->esp_ws_handshake_status_code, "ws_handshake_http");
		else if (e->error_type == WEBSOCKET_ERROR_TYPE_TCP_TRANSPORT) {
			if (e->esp_tls_last_esp_err) fail(t, e->esp_tls_last_esp_err, e->esp_tls_cert_verify_flags ? "tls_cert" : "tls");
			else fail(t, e->esp_transport_sock_errno, "socket_errno");
		}
		else fail(t, 0x10000 + e->error_type, e->error_type == WEBSOCKET_ERROR_TYPE_PONG_TIMEOUT ? "pong_timeout" : "websocket");
		break;
	}
	case WEBSOCKET_EVENT_DATA:
		if (ev->op_code == 0x8 && ev->data_len >= 2) {
			/* Server close frame: 2-byte code + reason (e.g. invalid model or setup). */
			int code = ((uint8_t)ev->data_ptr[0] << 8) | (uint8_t)ev->data_ptr[1];
			ESP_LOGE("gemini", "server closed %d: %.*s", code, ev->data_len - 2, ev->data_ptr + 2);
			if (!atomic_load(&t->stopping) && code != 1000) fail(t, code, "server_close");
			break;
		}
		if (ev->op_code != 0x1 && ev->op_code != 0x2 && ev->op_code != 0x0) break;
		if (ev->payload_len <= 0 || ev->payload_len > MESSAGE_MAX) { fail(t, ESP_ERR_INVALID_SIZE, "message_size"); break; }
		if ((size_t)ev->payload_len + 1 > t->rxCap) {
			char *next = heap_caps_realloc(t->rx, ev->payload_len + 1, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
			if (!next) { fail(t, ESP_ERR_NO_MEM, "message_alloc"); break; }
			t->rx = next;
			t->rxCap = ev->payload_len + 1;
		}
		memcpy(t->rx + ev->payload_offset, ev->data_ptr, ev->data_len);
		{
			int64_t now = esp_timer_get_time();
			if (ev->payload_offset && t->lastChunkUs) {
				unsigned gap = (unsigned)((now - t->lastChunkUs) / 1000);
				if (gap > atomic_load(&t->midFrameGapMaxMs)) atomic_store(&t->midFrameGapMaxMs, gap);
			}
			t->lastChunkUs = now;
			atomic_fetch_add(&t->rxBytes, ev->data_len);
		}
		/* bench: drop audio frames (kilobytes) but still process small control messages */
		if (t->discard && ev->payload_len > 1000) break;
		/* esp_websocket_client holds its lock until a whole frame is read; see worker. */
		atomic_store(&t->rxBusy, ev->payload_offset + ev->data_len < ev->payload_len);
		if (ev->payload_offset + ev->data_len < ev->payload_len) break;
		t->rx[ev->payload_len] = 0;
		{
			int64_t start = esp_timer_get_time();
			if (geminiHandleMessage(t->rx, ev->payload_len, &sink, t)) fail(t, ESP_ERR_INVALID_RESPONSE, "message_json");
			unsigned us = (unsigned)(esp_timer_get_time() - start);
			if (us > atomic_load(&t->handleMaxUs)) atomic_store(&t->handleMaxUs, us);
			atomic_fetch_add(&t->rxFrames, 1);
		}
		break;
	}
}

/* --- uplink and lifecycle (own task) --- */
static void sendText(GeminiTransport *t, const char *text, int len)
{
	/* A timed-out write drops this chunk; only a persistent stall ends the session. */
	if (esp_websocket_client_send_text(t->ws, text, len, pdMS_TO_TICKS(SEND_TIMEOUT_MS)) >= len) {
		t->sendFailures = 0;
		return;
	}
	atomic_fetch_add(&t->micDrops, 1);
	if (++t->sendFailures >= MAX_SEND_FAILURES) fail(t, ESP_ERR_TIMEOUT, "websocket_send");
}
static void worker(void *ctx)
{
	GeminiTransport *t = ctx;
	int16_t *mic = heap_caps_malloc(MIC_SAMPLES * 2, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
	size_t jsonCap = geminiB64EncodedLen(MIC_SAMPLES * 2) + 96;
	char *json = heap_caps_malloc(jsonCap, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
	char *url = malloc((t->endpoint ? strlen(t->endpoint) : sizeof(URL_PREFIX) + strlen(t->key)) + 1);
	int err = (!mic || !json || !url) ? ESP_ERR_NO_MEM : liveAudioOpen(&t->audio, NULL);
	if (err) { fail(t, err, t->audio ? liveAudioStage(t->audio) : "audio_open"); goto done; }
	if (t->endpoint) strcpy(url, t->endpoint);
	else { strcpy(url, URL_PREFIX); strcat(url, t->key); }
	/* The key rides in the URL; keep the client from ever printing it. */
	esp_log_level_set("websocket_client", ESP_LOG_WARN);
	esp_log_level_set("transport_ws", ESP_LOG_WARN);
	esp_websocket_client_config_t cfg = {
		.uri = url, .cert_pem = strncmp(url, "wss://", 6) ? NULL : kGeminiRootsPem,
		.buffer_size = 16 * 1024, .task_stack = 10 * 1024, .task_prio = 12,
		.disable_auto_reconnect = true, .network_timeout_ms = 10000, .ping_interval_sec = 15,
	};
	t->ws = esp_websocket_client_init(&cfg);
	memset(url, 0, strlen(url));
	if (!t->ws) { fail(t, ESP_ERR_NO_MEM, "websocket_init"); goto done; }
	esp_websocket_register_events(t->ws, WEBSOCKET_EVENT_ANY, onWebSocket, t);
	if ((err = esp_websocket_client_start(t->ws))) { fail(t, err, "websocket_start"); goto done; }
	atomic_store(&t->lastPollTick, xTaskGetTickCount());
	while (!atomic_load(&t->stopping) && !atomic_load(&t->failure)) {
		TickType_t lastPoll = atomic_load(&t->lastPollTick);
		if ((int32_t)(xTaskGetTickCount() - lastPoll) > (int32_t)pdMS_TO_TICKS(10000)) {
			fail(t, ESP_ERR_TIMEOUT, "event_loop_watchdog"); break;
		}
		GeminiEvent cmd;
		while (xQueueReceive(t->commands, &cmd, 0) == pdPASS) {
			if (atomic_load(&t->connected)) sendText(t, cmd.data, cmd.size);
			free(cmd.data);
		}
		liveAudioMute(t->audio, atomic_load(&t->muted));
		liveAudioVolume(t->audio, atomic_load(&t->volume));
		/* Always drain the microphone so stale audio never queues before setup. */
		size_t got = liveAudioReadCapture(t->audio, mic, MIC_SAMPLES, MIC_TIMEOUT_MS);
		/* While the speaker plays (or muted) liveAudio sends zeros; skip them to save uplink. */
		bool gated = atomic_load(&t->muted) || t->stats.outputIdleMs < 500;
		/* The client lock is held for an entire incoming frame, so a send now would
		 * wait (and time out) behind the server's audio. The robot is about to speak
		 * anyway, so skip the uplink until the downlink has been quiet for 800 ms. */
		bool serverTalking = atomic_load(&t->rxBusy)
			|| (TickType_t)(xTaskGetTickCount() - atomic_load(&t->lastAudioTick)) < pdMS_TO_TICKS(800);
		gated = gated || serverTalking;
		if (got && !gated && atomic_load(&t->setupDone) && atomic_load(&t->connected)) {
			int n = snprintf(json, jsonCap, "{\"realtimeInput\":{\"audio\":{\"mimeType\":\"audio/pcm;rate=16000\",\"data\":\"");
			int b = geminiB64Encode((const uint8_t *)mic, got * 2, json + n, jsonCap - n);
			if (b > 0) {
				n += b;
				n += snprintf(json + n, jsonCap - n, "\"}}}");
				sendText(t, json, n);
				atomic_fetch_add(&t->micChunks, 1);
			}
		}
		else if (!got) vTaskDelay(pdMS_TO_TICKS(10));
		LiveAudioStats stats = {0};
		liveAudioStats(t->audio, &stats);
		portENTER_CRITICAL(&t->lock);
		t->stats = stats;
		portEXIT_CRITICAL(&t->lock);
		if ((err = liveAudioError(t->audio))) { fail(t, err, liveAudioStage(t->audio)); break; }
	}
done:
	atomic_store(&t->stopping, true);
	if (t->audio) liveAudioStop(t->audio);
	if (t->ws) {
		if (esp_websocket_client_is_connected(t->ws)) esp_websocket_client_close(t->ws, pdMS_TO_TICKS(2000));
		esp_websocket_client_destroy(t->ws);
		t->ws = NULL;
	}
	if (!atomic_exchange(&t->closedSent, true)) enqueue(t, kClosed, NULL);
	liveAudioClose(t->audio);
	t->audio = NULL;
	free(url);
	free(mic);
	free(json);
	atomic_store(&t->done, true);
	vTaskDelete(NULL);
}

/* --- XS bindings (same shape as xs_live_transport_*) --- */
static void dispose(GeminiTransport *t)
{
	GeminiEvent ev;
	if (t->events) { while (xQueueReceive(t->events, &ev, 0) == pdPASS) free(ev.data); vQueueDelete(t->events); }
	if (t->commands) { while (xQueueReceive(t->commands, &ev, 0) == pdPASS) free(ev.data); vQueueDelete(t->commands); }
	if (t->key) { memset(t->key, 0, strlen(t->key)); free(t->key); }
	free(t->endpoint);
	heap_caps_free(t->rx);
	heap_caps_free(t->upsampled);
	GeminiTransport *expected = t;
	atomic_compare_exchange_strong(&gOwner, &expected, NULL);
	free(t);
}
void xs_gemini_transport_destructor(void *data)
{
	GeminiTransport *t = data;
	if (!t) return;
	atomic_store(&t->stopping, true);
	while (t->started && !atomic_load(&t->done)) vTaskDelay(pdMS_TO_TICKS(10));
	dispose(t);
}
void xs_gemini_transport_constructor(xsMachine *the)
{
	GeminiTransport *t = calloc(1, sizeof(*t));
	if (!t) xsUnknownError("No memory for Gemini");
	GeminiTransport *expected = NULL;
	if (!atomic_compare_exchange_strong(&gOwner, &expected, t)) { free(t); xsUnknownError("CoreS3 audio is already in use"); }
	t->lock = (portMUX_TYPE)portMUX_INITIALIZER_UNLOCKED;
	t->events = xQueueCreate(EVENT_COUNT, sizeof(GeminiEvent));
	t->commands = xQueueCreate(COMMAND_COUNT, sizeof(GeminiEvent));
	if (!t->events || !t->commands) { dispose(t); xsUnknownError("No memory for Gemini queues"); }
	atomic_store(&t->volume, 512);
	xsmcSetHostData(xsThis, t);
}
/* start(captureOnly, apiKey): captureOnly is the WebRTC transport's flag and is ignored. */
void xs_gemini_transport_start(xsMachine *the)
{
	GeminiTransport *t = xsmcGetHostData(xsThis);
	if (!t || t->started || atomic_load(&t->stopping)) xsUnknownError("Transport cannot start");
	if (xsmcArgc < 2) xsTypeError("apiKey required");
	const char *key = xsmcToString(xsArg(1));
	size_t len = strlen(key);
	if (len < 20 || len > 256 || strspn(key, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.") != len)
		xsRangeError("Invalid apiKey");
	if (!(t->key = strdup(key))) xsUnknownError("No memory for Gemini");
	if (xsmcArgc > 2 && xsmcTest(xsArg(2))) {
		const char *endpoint = xsmcToString(xsArg(2));
		if (strlen(endpoint) > 200 || (strncmp(endpoint, "ws://", 5) && strncmp(endpoint, "wss://", 6)))
			xsRangeError("Invalid endpoint");
		if (!(t->endpoint = strdup(endpoint))) xsUnknownError("No memory for Gemini");
	}
	t->discard = xsmcArgc > 3 && xsmcToBoolean(xsArg(3));
	t->started = true;
	if (xTaskCreatePinnedToCore(worker, "gemini_up", 6144, t, 11, NULL, 1) != pdPASS) {
		t->started = false;
		xsUnknownError("No memory for Gemini task");
	}
}
void xs_gemini_transport_send(xsMachine *the)
{
	GeminiTransport *t = xsmcGetHostData(xsThis);
	if (!t || !t->started || atomic_load(&t->stopping)) xsUnknownError("Transport is closed");
	const char *text = xsmcToString(xsArg(0));
	int size = strlen(text);
	if (!size || size > 65536) xsRangeError("Invalid message size");
	GeminiEvent cmd = {.type = kSend, .size = size, .data = strdup(text)};
	if (!cmd.data) xsUnknownError("No memory for message");
	if (xQueueSend(t->commands, &cmd, 0) != pdPASS) { free(cmd.data); xsmcSetBoolean(xsResult, false); return; }
	xsmcSetBoolean(xsResult, true);
}
void xs_gemini_transport_mute(xsMachine *the)
{
	GeminiTransport *t = xsmcGetHostData(xsThis);
	if (!t) xsUnknownError("Transport is closed");
	atomic_store(&t->muted, xsmcToBoolean(xsArg(0)));
}
void xs_gemini_transport_volume(xsMachine *the)
{
	GeminiTransport *t = xsmcGetHostData(xsThis);
	if (!t) xsUnknownError("Transport is closed");
	xsNumberValue value = xsmcToNumber(xsArg(0));
	if (!(value >= 0 && value <= 2)) xsRangeError("Invalid volume");
	atomic_store(&t->volume, (unsigned)(value * 1024));
}
void xs_gemini_transport_close(xsMachine *the)
{
	GeminiTransport *t = xsmcGetHostData(xsThis);
	if (!t) return;
	atomic_store(&t->stopping, true);
	if (!t->started) atomic_store(&t->done, true);
}
void xs_gemini_audio_quiesce(xsMachine *the) {}
void xs_gemini_transport_read(xsMachine *the)
{
	GeminiTransport *t = xsmcGetHostData(xsThis);
	if (!t) return;
	atomic_store(&t->lastPollTick, xTaskGetTickCount());
	GeminiEvent ev = {0};
	/* Report the native failure before the queued socket close it caused. */
	if (!t->errorRead && atomic_load(&t->failure)) { ev.type = kError; ev.code = atomic_load(&t->failure); t->errorRead = true; }
	else if (xQueueReceive(t->events, &ev, 0) == pdPASS) atomic_fetch_sub(&t->queuedBytes, ev.size);
	else if (!atomic_load(&t->done)) return;
	xsTry {
		xsmcVars(1);
		xsmcSetNewObject(xsResult);
		xsmcSetString(xsVar(0), ev.type == kOpen ? "open" : ev.type == kMessage ? "message" : ev.type == kError ? "error" : ev.type == kClosed ? "closed" : "released");
		xsmcSet(xsResult, xsID("type"), xsVar(0));
		if (ev.data) { xsmcSetString(xsVar(0), ev.data); xsmcSet(xsResult, xsID("data"), xsVar(0)); }
		if (ev.type == kError) {
			const char *stage = atomic_load(&t->failureStage);
			xsmcSetInteger(xsVar(0), ev.code); xsmcSet(xsResult, xsID("code"), xsVar(0));
			xsmcSetString(xsVar(0), (char *)(stage ? stage : "gemini")); xsmcSet(xsResult, xsID("stage"), xsVar(0));
			if (t->errorText[0]) { xsmcSetString(xsVar(0), t->errorText); xsmcSet(xsResult, xsID("detail"), xsVar(0)); }
		}
	}
	xsCatch { free(ev.data); xsThrow(xsException); }
	free(ev.data);
}
void xs_gemini_transport_release(xsMachine *the)
{
	GeminiTransport *t = xsmcGetHostData(xsThis);
	if (!t) return;
	if (!atomic_load(&t->done)) xsUnknownError("Transport is still running");
	xsmcSetHostData(xsThis, NULL);
	dispose(t);
}
void xs_gemini_transport_stats(xsMachine *the)
{
	GeminiTransport *t = xsmcGetHostData(xsThis);
	if (!t) return;
	LiveAudioStats s;
	portENTER_CRITICAL(&t->lock);
	s = t->stats;
	portEXIT_CRITICAL(&t->lock);
	xsmcVars(1);
	xsmcSetNewObject(xsResult);
#define STAT(name, value) xsmcSetNumber(xsVar(0), value); xsmcSet(xsResult, xsID(name), xsVar(0))
	STAT("audioMessages", atomic_load(&t->audioMessages));
	STAT("interruptions", atomic_load(&t->interruptions));
	STAT("micChunks", atomic_load(&t->micChunks));
	STAT("micDrops", atomic_load(&t->micDrops));
	STAT("rxSamples", atomic_load(&t->rxSamples));
	STAT("prefillMs", s.prefillMs);
	STAT("rxBytes", atomic_load(&t->rxBytes));
	STAT("rxFrames", atomic_load(&t->rxFrames));
	STAT("handleMaxUs", atomic_load(&t->handleMaxUs));
	STAT("midFrameGapMaxMs", atomic_load(&t->midFrameGapMaxMs));
	STAT("renderedSamples", s.rendered);
	STAT("audibleMs", s.audibleMs);
	STAT("underruns", s.underruns);
	STAT("overruns", s.overruns);
	STAT("micLevel", s.micLevel);
	STAT("referenceLevel", s.referenceLevel);
	STAT("outputIdleMs", s.outputIdleMs);
	STAT("silenceMs", s.silenceMs);
	STAT("maxSilenceMs", s.maxSilenceMs);
	STAT("freeHeap", heap_caps_get_free_size(MALLOC_CAP_8BIT));
	STAT("freeInternalHeap", heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT));
#undef STAT
}
void xs_gemini_transport_diagnostics(xsMachine *the) {}
