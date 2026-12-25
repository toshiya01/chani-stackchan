// Host-side setup: the camera, the front proximity sensor, face types and the display language. The logic they
// drive (vision.js, proximity.js) stays free of device modules so it can be tested.
import Modules from 'modules'
import { batteryNote, createBatteryWatch, readAxp2101Power } from 'openai-live-battery'
import { createBacklight, createIdleSleep, createLiftTap, createNightWatch } from 'openai-live-body-senses'
import { createFriendGreeter, FRIEND_SERVICE, HELLO, helloPayload } from 'openai-live-friends'
import { createPetting } from 'openai-live-head-tap'
import { createImuReaction, DIZZY_STEP_MS, DIZZY_STEPS } from 'openai-live-imu-reaction'
import { persona } from 'openai-live-persona'
import { createProximity } from 'openai-live-proximity'
import { createPuppet, createPuppetVoice } from 'openai-live-puppet'
import { createTiltAnswer } from 'openai-live-tilt-answer'
import { createVision } from 'openai-live-vision'
import { createVoiceRequest } from 'openai-live-voice-request'
import Timer from 'timer'

const CAMERA_WARMUP_FRAMES = 8
const CAMERA_WARMUP_MS = 150
const CAMERA_EXPOSURE = 2
const PROXIMITY_POLL_MS = 300
const BATTERY_EVERY_MS = 60 * 1000

const wait = (ms) => new Promise((resolve) => Timer.set(resolve, ms))

// Wi-Fi signal in dBm (about -50 strong, below -75 weak); '-' when the host cannot tell.
export function wifiSignal() {
  try {
    return Modules.has('net') ? (Modules.importNow('net').get('RSSI') ?? '-') : '-'
  } catch {
    return '-'
  }
}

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
export function startProximity({ settings, busy, react, onLight = () => {} }) {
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
    let lightTicks = 0
    Timer.repeat(() => {
      if (busy()) return
      try {
        const reading = sensor.sample()
        const value = reading?.proximity?.distance
        onLight(reading?.lightmeter?.illuminance)
        if (settings.senseDebug && ++lightTicks % 3 === 0)
          trace(`[openai-live] light raw=${reading?.lightmeter?.illuminance}\n`)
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

// The SD card's chani.json (stored by the host as chani.settings) over the built-in config.
// The local manifest's own instructions win over the built-in persona, so a developer build keeps them.
export function withSdSettings(config) {
  let card = {}
  try {
    const Preference = Modules.has('preference') ? Modules.importNow('preference') : undefined
    card = JSON.parse(Preference?.get('chani', 'settings') ?? '{}') ?? {}
    // Values set from the phone (settings screen, Bluetooth) win over the SD card file.
    for (const key of ['apiKey', 'robotName', 'userName', 'voice']) {
      const value = Preference?.get('chani', key)
      if (typeof value === 'string' && value.trim()) card = { ...card, [key]: value.trim() }
    }
  } catch {
    card = {}
  }
  // Names fall back to the build's config (the card may only hold the key).
  const merged = { ...config, ...card }
  if (card.apiKey) trace('[openai-live] using the key from chani.json\n')
  merged.instructions = card.instructions
    ? persona({ ...merged, extra: card.instructions, calendar: !!merged.googleCalendar?.refreshToken })
    : config.instructions && !card.robotName && !card.userName
      ? config.instructions
      : persona({ ...merged, calendar: !!merged.googleCalendar?.refreshToken })
  return merged
}

const NIGHT_BACKLIGHT = 15

// Night mode and the screen saver share the backlight (AXP2101 DLDO1, 0-100).
const backlight = createBacklight({
  night: NIGHT_BACKLIGHT,
  apply: (level) => {
    try {
      if (globalThis.power) globalThis.power.brightness = level
      trace(`[openai-live] backlight ${globalThis.power ? level : 'unavailable'}\n`)
    } catch {
      // No backlight control on this host.
    }
  },
})

// Returns wake(): call it on any sign of someone (touch, a hand near, a conversation).
export function startScreenSaver({ settings }) {
  const minutes = Number(settings.sleepAfterMinutes ?? 5)
  const idle = createIdleSleep({
    now: () => Date.now(),
    sleepAfterMs: Number.isFinite(minutes) ? minutes * 60 * 1000 : 0,
    sleep: () => {
      trace('[openai-live] screen asleep\n')
      backlight.sleep(true)
    },
    wake: () => {
      trace('[openai-live] screen awake\n')
      backlight.sleep(false)
    },
  })
  Timer.repeat(() => idle.check(), 5000)
  return () => idle.poke()
}

const chime = (robot, notes) => {
  if (!robot.audio?.tone) return
  let playing = Promise.resolve()
  for (const [hz, ms] of notes) playing = playing.then(() => robot.audio.tone(hz, ms))
  void playing.catch(() => {})
}

// The room getting dark or light: sleepy and dim at night, bright again in the morning.
// Returns the light-reading handler, or undefined when nightMode is false.
export function startNightMode({ robot, settings, expressions, flashLed, say, idle, setNight }) {
  if (settings.nightMode === false) return undefined
  return createNightWatch({
    now: () => Date.now(),
    onNight: () => {
      trace('[openai-live] night\n')
      backlight.night(true)
      setNight?.(true)
      expressions?.show('sleepy')
      flashLed(20, 10, 40, 3000)
      say('방이 어두워졌어. 졸린 목소리로 잘 자라고 짧게 인사해.')
    },
    onMorning: () => {
      trace('[openai-live] morning\n')
      backlight.night(false)
      setNight?.(false)
      expressions?.show('happy')
      flashLed(80, 60, 10, 3000)
      if (idle())
        chime(robot, [
          [1047, 120],
          [1568, 200],
        ])
      say('방이 밝아졌어. 좋은 아침이라고 짧게 인사해.')
    },
  })
}

// Picked up → surprised look up; two taps on the desk → a nod. Skipped while the head moves.
export function startLiftTap({ robot, settings, expressions, flashLed, motion, moments, say, idle, wake = () => {} }) {
  if (settings.liftTap === false || !robot.imu) return
  let ticks = 0
  const onLiftTap = createLiftTap({
    now: () => Date.now(),
    onLift: () => {
      wake()
      trace('[openai-live] lifted\n')
      expressions?.show('surprised')
      flashLed(0, 60, 80)
      moments.headMovedAt = Date.now()
      void motion?.gesture('look_up')
      say('누가 너를 들어 올렸어. 놀라서 어디 가냐고 짧게 물어봐.')
    },
    onTap: () => {
      wake()
      trace('[openai-live] tapped\n')
      expressions?.show('happy')
      moments.headMovedAt = Date.now()
      void motion?.gesture('nod')
      if (idle()) chime(robot, [[1319, 80]])
    },
  })
  // In a conversation, tipping Chani twice answers 응/아니. Off unless tiltAnswer is true: the IMU sits
  // in the head, so the listening pose (26° up) and the lift reaction hide the user's tilts.
  const onTilt =
    settings.tiltAnswer !== true
      ? undefined
      : createTiltAnswer({
          now: () => Date.now(),
          onAnswer: (kind) => {
            trace(`[openai-live] tilt ${kind}\n`)
            flashLed(...(kind === 'yes' ? [0, 80, 20] : [80, 20, 0]), 1500)
            say(
              `사용자가 말 대신 채니를 들고 ${kind === 'yes' ? '앞뒤로 끄덕여서 "응"' : '옆으로 흔들어서 "아니"'}이라고 대답했어. 이 대답을 받아서 이어서 말해.`,
            )
          },
        })
  robot.imu.onSample = (sample) => {
    if (settings.senseDebug && ++ticks % 10 === 0) {
      const a = sample?.accelerometer
      if (a) trace(`[openai-live] imu g=${Math.hypot(a.x, a.y, a.z).toFixed(2)}\n`)
    }
    if (Date.now() - moments.headMovedAt < 3500) return
    if (!idle()) onTilt?.(sample)
    onLiftTap(sample)
  }
}

// Shaken → dizzy eyes and sweat; knocked over → tears and red LED; upside down → surprised and blue LED;
// picked up or tapped → see startLiftTap. Replaces the host's IMU emotion so the two do not fight.
export function startImuReactions({
  robot,
  settings,
  expressions,
  flashLed,
  setEyes,
  motion,
  moments,
  say,
  idle,
  wake,
}) {
  const wobbleEyes = () => {
    DIZZY_STEPS.forEach(([left, right], i) => {
      Timer.set(() => {
        if (expressions.current() !== 'nervous') return
        robot.setEyeOpen('left', left)
        robot.setEyeOpen('right', right)
      }, i * DIZZY_STEP_MS)
    })
    Timer.set(() => {
      if (expressions.current() === 'nervous') setEyes(1)
    }, DIZZY_STEPS.length * DIZZY_STEP_MS)
  }
  startLiftTap({
    robot,
    settings,
    expressions,
    flashLed,
    motion,
    moments,
    say,
    idle,
    wake,
  })
  robot.imu.onEvent = createImuReaction({
    react: (reaction) => {
      trace(`[openai-live] imu ${reaction}\n`)
      if (reaction === 'dizzy') {
        expressions.show('nervous')
        wobbleEyes()
      } else if (reaction === 'fallen') {
        expressions.show('sad')
        flashLed(80, 0, 0)
      } else {
        expressions.show('surprised')
        flashLed(0, 0, 80)
      }
    },
    now: () => Date.now(),
    quiet: () => Date.now() - moments.headMovedAt < 3500,
  })
}

// Experimental: robots running this MOD greet each other over ESP-NOW (friends: true turns it on).
const HELLO_EVERY_MS = 60 * 1000

export async function startFriends({ robot, settings, expressions, flashLed, say, idle }) {
  const localPeer = robot.connectivity?.localPeer
  if (settings.friends !== true || !localPeer) return
  try {
    const session = await localPeer.open({
      service: FRIEND_SERVICE,
      displayName: helloPayload(settings.robotName).name,
    })
    const receive = createFriendGreeter({
      now: () => Date.now(),
      greet: (name) => {
        trace('[openai-live] friend met\n')
        expressions?.show('happy')
        flashLed(80, 20, 80, 3000)
        if (idle())
          chime(robot, [
            [1319, 100],
            [1568, 100],
            [2093, 160],
          ])
        say(`근처에 있는 다른 로봇 친구 ${name}(이)가 인사했어. 반갑게 짧게 인사해.`)
      },
    })
    session.subscribe(HELLO, (message) => {
      if (receive(message)) void session.send(message.peer.id, HELLO, helloPayload(settings.robotName)).catch(() => {})
    })
    Timer.repeat(() => {
      if (idle()) void session.broadcast(HELLO, helloPayload(settings.robotName)).catch(() => {})
    }, HELLO_EVERY_MS)
    trace('[openai-live] friends ready\n')
  } catch (error) {
    trace(`[openai-live] friends not started: ${error?.message ?? error}\n`)
  }
}

// Puppet dances (puppet.js), when the host can read the head back. Returns learn/dance/hear.
export function startPuppet({ robot, motion, moments, reconnectSoon, read, write }) {
  if (!robot.readRotation || !motion?.perform) return undefined
  const puppet = createPuppet({
    readRotation: () => robot.readRotation(),
    setTorque: (on) => robot.setTorque(on),
    perform: (steps, sec) => motion.perform(steps, sec),
    pause: (ms) => motion.pause(ms),
    sleep: (ms) => new Promise((resolve) => Timer.set(resolve, ms)),
    read,
    write,
  })
  // The dance jolts the body; the fall reactions stay quiet until it ends.
  const quiet = (ms) => {
    moments.headMovedAt = Date.now() + ms
  }
  return createPuppetVoice({ puppet, reconnectSoon, quiet })
}

// One listener for everything the features want to hear in the user's own words.
export function createHearers(features) {
  const hearers = features.filter(Boolean).flatMap((feature) => feature.requests.map((r) => createVoiceRequest(r)))
  return (fragment) => {
    for (const hear of hearers) hear(fragment)
  }
}

// Being petted on the head: a happy face with hearts and a pink glow; in a conversation Chani
// says so, otherwise a small rising chime. Listens to the head panel itself (petting:false turns it off).
export function startPetting({ robot, settings, expressions, flashLed, say, idle, wake }) {
  const panel = robot.touchPanel ?? robot.input?.touchPanel
  if (settings.petting === false || !panel?.subscribe) return
  panel.subscribe(
    createPetting({
      onPet: () => {
        wake()
        trace('[openai-live] petted\n')
        expressions?.show('happy')
        flashLed(90, 30, 50, 3000)
        if (idle())
          chime(robot, [
            [1175, 90],
            [1568, 90],
            [2093, 160],
          ])
        else say('사용자가 방금 네 머리를 쓰다듬어 줬어. 기분 좋아서 짧게 좋아해.')
      },
    }),
  )
}

// Low battery: sleepy face and red LED; Stack-chan asks for a charge (or beeps low when idle).
// note() is the battery sentence for the instructions, read when a conversation starts.
// Returns undefined when the host cannot read a battery.
export function startBattery({ robot, expressions, flashLed, say, idle }) {
  const readLevel = Modules.has('battery-status') ? Modules.importNow('battery-status') : undefined
  if (typeof readLevel !== 'function') return undefined
  const read = () => {
    try {
      return readLevel()
    } catch {
      return undefined
    }
  }
  // Only the CoreS3 power chip is read for the charger; elsewhere the note keeps to the level.
  const chip = Modules.has('axp2101-power-capture') ? Modules.importNow('axp2101-power-capture') : undefined
  const power = () => {
    const axp = chip?.getAxp2101Power?.()
    return axp ? readAxp2101Power((register) => axp.readUint8(register)) : undefined
  }
  const watch = createBatteryWatch({
    read,
    alert: (level) => {
      expressions?.show('sleepy')
      flashLed(80, 0, 0, 8000)
      const said = say(`배터리가 ${level}%밖에 안 남았어. 졸린 목소리로 충전해 달라고 사용자에게 짧게 부탁해.`)
      trace(`[openai-live] battery low ${level}%${said ? ' said' : ''}\n`)
      if (idle())
        chime(robot, [
          [330, 400],
          [262, 600],
        ])
    },
  })
  watch.check()
  trace(`[openai-live] battery ${watch.level() ?? '-'}% ${power() ?? '-'}\n`)
  Timer.repeat(() => watch.check(), BATTERY_EVERY_MS)
  return { note: () => batteryNote(read() ?? watch.level(), power()) }
}
