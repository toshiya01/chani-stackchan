// Head motion while an OpenAI Live session is connected: nod while the robot
// speaks, turn and raise the head while the user speaks, rest otherwise.
// Rotation is radians; negative pitch looks up. The servo driver clamps pitch to
// 5-85 degrees up (p -0.087 to -1.48), so the head cannot go below level: the
// conversation base pose sits ~10 degrees up and speaking nods lift above it.

export const FORWARD = Object.freeze({ y: 0, p: 0, r: 0 })
export const BASE = Object.freeze({ y: 0, p: -0.17, r: 0 })
export const LISTEN = Object.freeze({ y: 0.3, p: -0.45, r: 0 })

// Gestures the AI can ask for (move_head tool). Each step takes GESTURE_STEP_SEC;
// repeated poses hold the look. look_down only has ~5 degrees above the floor.
const pose = (y, p) => Object.freeze({ y, p, r: 0 })
export const GESTURES = Object.freeze({
  nod: [pose(0, -0.09), pose(0, -0.6), pose(0, -0.09), pose(0, -0.6)],
  shake: [pose(0.6, -0.17), pose(-0.6, -0.17), pose(0.6, -0.17), pose(-0.6, -0.17)],
  look_left: [pose(0.9, -0.17), pose(0.9, -0.17), pose(0.9, -0.17)],
  look_right: [pose(-0.9, -0.17), pose(-0.9, -0.17), pose(-0.9, -0.17)],
  look_up: [pose(0, -0.8), pose(0, -0.8), pose(0, -0.8)],
  // As high as the servo goes (it stops near 85 degrees up).
  look_up_max: [pose(0, -1.4), pose(0, -1.4), pose(0, -1.4)],
  look_down: [pose(0, -0.09), pose(0, -0.09), pose(0, -0.09)],
})

const SPEAK_LEVEL = 150 // playback referenceLevel that counts as audible speech
const SPEAK_TAIL_MS = 300 // outputIdleMs below this still counts as speaking
const LISTEN_IDLE_MS = 500 // speaker must be quiet this long (mic sees echo before)
const LISTEN_LEVEL = 400 // raw mic level of a nearby voice; room noise is ~20-150
const LISTEN_HOLD_MS = 800 // keep listening through gaps between syllables
// The servos are loud enough at the mic to read as a voice, which made the head swing between
// BASE and LISTEN on its own: the mic is ignored right after a move, and a voice must last two ticks.
const MOVE_DEAF_MS = 900
const LISTEN_TICKS = 2
const NOD_MIN = 0.1
const NOD_RANGE = 0.08 // nods lift up to BASE.p - 0.18; the floor is only 5 degrees below BASE
const NOD_FULL_LEVEL = 2000
// The user found a nod on every tick too busy: one nod every few seconds, with a slow small sway.
const NOD_EVERY_MS = 3000
const NOD_UP_MS = 450
const SWAY = 0.08
const SWAY_PERIOD_MS = 3000
const MIN_STEP = 0.01
const STEP_SEC = 0.3
const GESTURE_STEP_SEC = 0.4
const RETRY_MS = 1000 // the servo bus misses 120 ms replies while WebRTC is busy
const MAX_FAILURES = 5

export function classify({ referenceLevel = 0, outputIdleMs = 10000, micLevel = 0 }) {
  if (referenceLevel > SPEAK_LEVEL || outputIdleMs < SPEAK_TAIL_MS) return 'speaking'
  if (outputIdleMs >= LISTEN_IDLE_MS && micLevel > LISTEN_LEVEL) return 'listening'
  return 'idle'
}

// move() resolves when the command is sent, not when the servo arrives; sleep(ms) waits.
export function createConversationMotion({ move, setTorque, now, sleep, log = () => {} }) {
  let last
  let nodAt = -Infinity
  let listenedAt = -Infinity
  let movedAt = -Infinity
  let voiceTicks = 0
  let pausedUntil = -Infinity
  let torqueOn = false
  let busy = false
  let failed = false
  let failures = 0
  let gesturing = false
  let keepAsked = false
  let held // a gesture's last pose, kept until release() ("계속 고개 들고 있어")

  function target(levels, t) {
    let mode = classify(levels)
    if (mode === 'listening' && last !== LISTEN) {
      // Not yet turned to the user: make sure it is a voice and not our own motors.
      voiceTicks = t - movedAt < MOVE_DEAF_MS ? 0 : voiceTicks + 1
      if (voiceTicks < LISTEN_TICKS) mode = 'idle'
    } else if (mode !== 'listening') voiceTicks = 0
    if (mode === 'listening') listenedAt = t
    else if (mode === 'idle' && t - listenedAt < LISTEN_HOLD_MS) mode = 'listening'
    if (mode === 'listening') return LISTEN
    if (mode === 'idle') return BASE
    if (t - nodAt >= NOD_EVERY_MS) nodAt = t
    const nodUp = t - nodAt < NOD_UP_MS
    const depth = NOD_MIN + NOD_RANGE * Math.min(1, (levels.referenceLevel ?? 0) / NOD_FULL_LEVEL)
    return {
      y: BASE.y + SWAY * Math.sin(t / SWAY_PERIOD_MS),
      p: BASE.p - (nodUp ? depth : 0),
      r: 0,
    }
  }

  async function send(rotation, seconds) {
    busy = true
    try {
      if (!torqueOn) {
        await setTorque(true)
        torqueOn = true
      }
      await move(rotation, seconds)
      last = rotation
      movedAt = now()
      failures = 0
    } catch (error) {
      // Back off instead of hammering the bus; give up only on a persistent fault.
      failures++
      torqueOn = false
      pausedUntil = now() + RETRY_MS
      if (failures >= MAX_FAILURES) {
        failed = true
        log(`[openai-live] motion disabled: ${error?.message ?? error}\n`)
      }
    } finally {
      busy = false
    }
  }

  return {
    async tick(levels) {
      const t = now()
      if (failed || busy || gesturing || held || t < pausedUntil) return
      const next = target(levels, t)
      if (last && Math.abs(next.y - last.y) < MIN_STEP && Math.abs(next.p - last.p) < MIN_STEP) return
      await send(next, STEP_SEC)
    },
    // Plays a named gesture now; resolves false if it is unknown or the servos fail.
    // hold: stay in the gesture's last pose instead of coming back, until release().
    async gesture(name, { hold = false } = {}) {
      const steps = Object.hasOwn(GESTURES, name) ? GESTURES[name] : undefined
      return steps ? this.perform(steps, GESTURE_STEP_SEC, { hold, name }) : false
    },
    // Plays any list of poses (a gesture, a taught dance) stepSec apart, then comes back.
    async perform(steps, stepSec = GESTURE_STEP_SEC, { hold = false, name = 'dance' } = {}) {
      if (!steps.length || failed || gesturing) return false
      gesturing = true
      keepAsked = hold
      try {
        if (!torqueOn) {
          await setTorque(true)
          torqueOn = true
        }
        held = undefined
        for (const step of steps) {
          // The bus drops an occasional 120 ms reply; one retry keeps the gesture whole.
          await move(step, stepSec).catch(() => move(step, stepSec))
          await sleep(stepSec * 1000)
        }
        // "계속" may be heard after the gesture began ("최대한 위로 … 계속 들고 있어").
        if (keepAsked) {
          held = last = steps.at(-1)
          return true
        }
        await move(BASE, GESTURE_STEP_SEC).catch(() => move(BASE, GESTURE_STEP_SEC))
        await sleep(GESTURE_STEP_SEC * 1000)
        last = BASE
        return true
      } catch (error) {
        torqueOn = false
        log(`[openai-live] gesture ${name} failed: ${error?.message ?? error}\n`)
        return false
      } finally {
        gesturing = false
      }
    },
    // Back to the resting pose after a held gesture.
    async release() {
      if (!held) return false
      held = undefined
      if (!failed) await send(BASE, GESTURE_STEP_SEC)
      return true
    },
    holding: () => held !== undefined,
    // Keep the running gesture's last pose; false when no gesture is running.
    keep() {
      if (!gesturing) return false
      keepAsked = true
      return true
    },
    // Another behavior (petting) owns the servos for a while; it may release torque.
    pause(ms) {
      pausedUntil = now() + ms
      torqueOn = false
      last = undefined
    },
    async stop() {
      if (!failed && !busy) await send(FORWARD, 0.5)
      try {
        await setTorque(false)
      } catch {
        // Torque release failure leaves the servos holding; nothing else to do.
      }
      torqueOn = false
      last = undefined
      listenedAt = -Infinity
      held = undefined
    },
  }
}
