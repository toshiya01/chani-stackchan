// Host-side setup: the camera, the front proximity sensor, face types and the display language. The logic they
// drive (vision.js, proximity.js) stays free of device modules so it can be tested.
import Modules from 'modules'
import { createProximity } from 'openai-live-proximity'
import { createVision } from 'openai-live-vision'
import Timer from 'timer'

const CAMERA_WARMUP_FRAMES = 8
const CAMERA_WARMUP_MS = 150
const CAMERA_EXPOSURE = 2
const PROXIMITY_POLL_MS = 300

const wait = (ms) => new Promise((resolve) => Timer.set(resolve, ms))

// look(question) resolves what the camera sees, or undefined when there is no camera or JPEG encoder.
export function createCameraLook({ robot, settings, request }) {
  const cameraJpeg = Modules.has('camera-jpeg') ? Modules.importNow('camera-jpeg') : undefined
  const Base64 = Modules.has('base64') ? Modules.importNow('base64') : undefined
  if (settings.camera === false || !cameraJpeg || !Base64 || robot.camera?.available === false) return undefined
  return createVision({
    capture: async (options) => {
      await robot.camera.start(options)
      // Rooms are dimmer than the sensor expects.
      cameraJpeg.setExposure(CAMERA_EXPOSURE)
      // The first frames after power-up come before the exposure settles; drop them.
      for (let i = 0; i < CAMERA_WARMUP_FRAMES; i++) {
        ;(await robot.camera.capture(options))?.close?.()
        await wait(CAMERA_WARMUP_MS)
      }
      const frame = await robot.camera.capture(options)
      const release = async () => {
        frame?.close?.()
        await robot.camera.stop()
      }
      if (!frame) await release()
      return frame && { ...frame, close: () => void release().catch(() => {}) }
    },
    encode: cameraJpeg.toJpeg,
    base64: (buffer) => {
      const text = Base64.encode(buffer)
      // openaiLive.cameraDebug: true writes the photo to the serial log, to check it on the Mac.
      if (settings.cameraDebug) {
        trace('[jpeg] begin\n')
        for (let i = 0; i < text.length; i += 96) trace(`[jpeg] ${text.slice(i, i + 96)}\n`)
        trace('[jpeg] end\n')
      }
      return text
    },
    request,
    settings,
    log: trace,
  })
}

// Samples only while busy() is false: synchronous I2C stutters live audio.
export function startProximity({ settings, busy, react }) {
  const Proximity = globalThis.device?.sensor?.Proximity
  if (!Proximity || settings.proximity === false) return
  try {
    const sensor = new Proximity({})
    const onProximity = createProximity({
      now: () => Date.now(),
      react: () => {
        trace('[openai-live] proximity near\n')
        react()
      },
    })
    let debugTicks = 0
    Timer.repeat(() => {
      if (busy()) return
      try {
        const value = sensor.sample()?.proximity?.distance
        // openaiLive.proximityDebug: true logs a raw reading about every second, to pick the thresholds.
        if (settings.proximityDebug && ++debugTicks % 3 === 0) trace(`[openai-live] proximity raw=${value}\n`)
        onProximity(value)
      } catch (error) {
        trace(`[openai-live] proximity error: ${error?.message ?? error}\n`)
      }
    }, PROXIMITY_POLL_MS)
    trace('[openai-live] proximity ready\n')
  } catch (error) {
    trace(`[openai-live] proximity start failed: ${error?.message ?? error}\n`)
  }
}

// The display language from the local config (ui.language) replaces an older saved choice once;
// it shows from the next start, and a later choice in the settings screen is kept.
export function applyConfiguredLanguage(Preference) {
  try {
    const wanted = Modules.has('mod/config') ? Modules.importNow('mod/config').ui?.language : undefined
    if (wanted && Preference && Preference.get('openaiLive', 'language') !== wanted) {
      Preference.set('ui', 'language', wanted)
      Preference.set('openaiLive', 'language', wanted)
      trace(`[openai-live] display language set to ${wanted}; restart to see it\n`)
    }
  } catch (error) {
    trace(`[openai-live] display language not set: ${error?.message ?? error}\n`)
  }
}

// A whole face from the host face types (the drawer's face menu); undefined when unsupported.
export function createFace(name) {
  if (name === 'dog') return new (Modules.importNow('behaviors/face').DogFace)({})
  if (name === 'sunglasses') return new (Modules.importNow('parts/image/deal-with-it-face').DealWithItFace)({})
  if (name === 'jitome') {
    const jitome = Modules.importNow('jitome-face')
    return jitome.isJitomeFaceSupported() ? jitome.createJitomeFace().content : undefined
  }
  return new (Modules.importNow('behaviors/face').SimpleFace)({})
}
