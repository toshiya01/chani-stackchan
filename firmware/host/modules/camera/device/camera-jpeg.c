#include "xsmc.h"
#include "xsHost.h"
#include "mc.xs.h"
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include "img_converters.h"
#include <math.h>
#include <string.h>

// Lifts the shadows of a dark RGB565 big-endian frame in place. Seen on the device:
// indoor photos came out nearly black, because the sensor exposes for the brightest area.
static void liftShadows(uint8_t *pixels, size_t count)
{
	uint32_t sum = 0, sampled = 0;
	uint8_t lut[256];
	size_t i;

	for (i = 0; i < count; i += 4) {
		uint8_t hi = pixels[i * 2], lo = pixels[i * 2 + 1];
		uint32_t r = hi & 0xF8, g = ((hi & 0x07) << 5) | ((lo & 0xE0) >> 3), b = (lo & 0x1F) << 3;
		sum += (r * 3 + g * 6 + b) / 10;
		sampled++;
	}
	uint32_t mean = sampled ? sum / sampled : 255;
	if (mean >= 100)
		return;
	if (mean < 4)
		mean = 4;
	float gamma = logf(110.0f / 255.0f) / logf((float)mean / 255.0f);
	if (gamma < 0.4f)
		gamma = 0.4f;
	if (gamma >= 1.0f)
		return;
	for (i = 0; i < 256; i++)
		lut[i] = (uint8_t)(255.0f * powf((float)i / 255.0f, gamma) + 0.5f);
	for (i = 0; i < count; i++) {
		uint8_t hi = pixels[i * 2], lo = pixels[i * 2 + 1];
		uint8_t r = lut[hi & 0xF8], g = lut[((hi & 0x07) << 5) | ((lo & 0xE0) >> 3)], b = lut[(lo & 0x1F) << 3];
		pixels[i * 2] = (r & 0xF8) | (g >> 5);
		pixels[i * 2 + 1] = ((g << 3) & 0xE0) | (b >> 3);
	}
}

// toJpeg(rgb565be, width, height, quality): the CoreS3 camera (GC0308) has no JPEG
// output, so a captured RGB565 big-endian frame is encoded here in software.
void xs_camera_to_jpeg(xsMachine *the)
{
	void *data;
	xsUnsignedValue length;
	uint8_t *out = NULL;
	size_t outLength = 0;
	int width = xsmcToInteger(xsArg(1));
	int height = xsmcToInteger(xsArg(2));
	int quality = xsmcToInteger(xsArg(3));

	xsmcGetBufferReadable(xsArg(0), &data, &length);
	if (width <= 0 || height <= 0 || width > 1024 || height > 1024 ||
		(xsUnsignedValue)width * (xsUnsignedValue)height * 2 > length)
		xsRangeError("frame smaller than width x height");
	if (quality < 1 || quality > 100)
		xsRangeError("quality must be 1 to 100");

	// Work on a copy: the caller's frame stays as captured. Without memory for one, encode as is.
	size_t bytes = (size_t)width * (size_t)height * 2;
	uint8_t *copy = heap_caps_malloc(bytes, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
	if (copy) {
		memcpy(copy, data, bytes);
		liftShadows(copy, bytes / 2);
	}
	// The encoder does not touch the XS heap, so the frame cannot move under it.
	bool ok = fmt2jpg(copy ? copy : (uint8_t *)data, bytes, (uint16_t)width, (uint16_t)height, PIXFORMAT_RGB565, (uint8_t)quality, &out, &outLength);
	if (copy)
		heap_caps_free(copy);
	if (!ok || !out)
		xsUnknownError("jpeg encode failed");

	xsTry {
		xsmcSetArrayBuffer(xsResult, out, outLength);
	}
	xsCatch {
		free(out);
		xsThrow(xsException);
	}
	free(out);
}

// setExposure(level): exposure compensation of the running camera, -2 (darker) to 2 (brighter).
void xs_camera_set_exposure(xsMachine *the)
{
	int level = xsmcToInteger(xsArg(0));
	sensor_t *sensor = esp_camera_sensor_get();

	if (level < -2 || level > 2)
		xsRangeError("level must be -2 to 2");
	xsmcSetBoolean(xsResult, sensor && sensor->set_ae_level && (0 == sensor->set_ae_level(sensor, level)));
}
