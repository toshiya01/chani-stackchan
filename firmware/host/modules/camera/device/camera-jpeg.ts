/**
 * The CoreS3 camera cannot output JPEG, so a captured frame is encoded in software.
 */

/** Encodes one RGB565 big-endian frame as JPEG; a dark frame gets its shadows lifted first. */
function toJpeg(frame: ArrayBuffer, width: number, height: number, quality: number): ArrayBuffer {
  return native('xs_camera_to_jpeg').call(undefined, frame, width, height, quality)
}

/** Exposure compensation of the running camera, -2 (darker) to 2 (brighter); false when unsupported. */
function setExposure(level: number): boolean {
  return native('xs_camera_set_exposure').call(undefined, level)
}

export default Object.freeze({ toJpeg, setExposure })
