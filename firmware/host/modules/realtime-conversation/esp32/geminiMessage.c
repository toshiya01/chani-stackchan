#include "geminiMessage.h"
#include "geminiCodec.h"
#include "cJSON.h"
#include <stdlib.h>
#include <string.h>

static void dropIfEmpty(cJSON *parent, const char *name)
{
	cJSON *child = cJSON_GetObjectItemCaseSensitive(parent, name);
	if (child && !child->child) cJSON_DeleteItemFromObjectCaseSensitive(parent, name);
}

/* Decode every inlineData audio part, then remove it so JS never sees base64. */
static void playAndStripAudio(cJSON *modelTurn, const GeminiMessageSink *sink, void *ctx)
{
	cJSON *parts = cJSON_GetObjectItemCaseSensitive(modelTurn, "parts");
	if (!cJSON_IsArray(parts)) return;
	for (cJSON *part = parts->child, *next; part; part = next) {
		next = part->next;
		cJSON *inline_ = cJSON_GetObjectItemCaseSensitive(part, "inlineData");
		cJSON *data = cJSON_GetObjectItemCaseSensitive(inline_, "data");
		if (cJSON_IsString(data) && data->valuestring) {
			size_t n = strlen(data->valuestring);
			uint8_t *pcm = malloc(n * 3 / 4 + 2);
			if (pcm) {
				int bytes = geminiB64Decode(data->valuestring, n, pcm, n * 3 / 4 + 2);
				/* PCM16 little-endian, same as the S3; an odd trailing byte is dropped. */
				if (bytes > 1) sink->onAudio(ctx, (const int16_t *)pcm, (size_t)bytes / 2);
				free(pcm);
			}
			cJSON_DeleteItemFromObjectCaseSensitive(part, "inlineData");
		}
		if (!part->child) cJSON_DetachItemViaPointer(parts, part), cJSON_Delete(part);
	}
	dropIfEmpty(modelTurn, "parts");
}

int geminiHandleMessage(const char *json, size_t len, const GeminiMessageSink *sink, void *ctx)
{
	cJSON *root = cJSON_ParseWithLength(json, len);
	if (!root) return -1;
	if (cJSON_GetObjectItemCaseSensitive(root, "setupComplete")) sink->onSetupComplete(ctx);
	cJSON *content = cJSON_GetObjectItemCaseSensitive(root, "serverContent");
	if (content) {
		if (cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(content, "interrupted"))) sink->onInterrupted(ctx);
		if (cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(content, "turnComplete"))) sink->onTurnComplete(ctx);
		cJSON *turn = cJSON_GetObjectItemCaseSensitive(content, "modelTurn");
		if (turn) {
			playAndStripAudio(turn, sink, ctx);
			dropIfEmpty(content, "modelTurn");
		}
		dropIfEmpty(root, "serverContent");
	}
	if (root->child) {
		char *text = cJSON_PrintUnformatted(root);
		if (text) {
			sink->forward(ctx, text);
			cJSON_free(text);
		}
	}
	cJSON_Delete(root);
	return 0;
}
