// Head motion while an OpenAI Live session is connected: nod while the robot
// speaks, turn and raise the head while the user speaks, rest otherwise.
// Rotation is radians; pitch 0 is level and negative looks up (the servo
// driver clamps to the mechanical limits).

export const FORWARD = Object.freeze({ y: 0, p: 0, r: 0 })
export const BASE = Object.freeze({ y: 0, p: -0.1, r: 0 })
export const LISTEN = Object.freeze({ y: 0.12, p: -0.18, r: 0 })

const SPEAK_LEVEL = 150 // playback referenceLevel that counts as audible speech
const SPEAK_TAIL_MS = 300 // outputIdleMs below this still counts as speaking
const LISTEN_IDLE_MS = 500 // speaker must be quiet this long (mic sees echo before)
const LISTEN_LEVEL = 400 // raw mic level of a nearby voice; room noise is ~20-150
const LISTEN_HOLD_MS = 800 // keep listening through gaps between syllables
const NOD_MIN = 0.03
const NOD_RANGE = 0.04
const NOD_FULL_LEVEL = 2000
const SWAY = 0.05
const SWAY_PERIOD_MS = 1500
const MIN_STEP = 0.01
const STEP_SEC = 0.3
const RETRY_MS = 1000 // the servo bus misses 120 ms replies while WebRTC is busy
const MAX_FAILURES = 5

export function classify({ referenceLevel = 0, outputIdleMs = 10000, micLevel = 0 }) {
  if (referenceLevel > SPEAK_LEVEL || outputIdleMs < SPEAK_TAIL_MS) return 'speaking'
  if (outputIdleMs >= LISTEN_IDLE_MS && micLevel > LISTEN_LEVEL) return 'listening'
  return 'idle'
}

export function createConversationMotion({ move, setTorque, now, log = () => {} }) {
  let last
  let nodDown = false
  let listenedAt = -Infinity
  let pausedUntil = -Infinity
  let torqueOn = false
  let busy = false
  let failed = false
  let failures = 0

  function target(levels, t) {
    let mode = classify(levels)
    if (mode === 'listening') listenedAt = t
    else if (mode === 'idle' && t - listenedAt < LISTEN_HOLD_MS) mode = 'listening'
    if (mode === 'listening') return LISTEN
    if (mode === 'idle') return BASE
    nodDown = !nodDown
    const depth = NOD_MIN + NOD_RANGE * Math.min(1, (levels.referenceLevel ?? 0) / NOD_FULL_LEVEL)
    return {
      y: BASE.y + SWAY * Math.sin(t / SWAY_PERIOD_MS),
      p: BASE.p + (nodDown ? depth : 0),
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
      if (failed || busy || t < pausedUntil) return
      const next = target(levels, t)
      if (last && Math.abs(next.y - last.y) < MIN_STEP && Math.abs(next.p - last.p) < MIN_STEP) return
      await send(next, STEP_SEC)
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
    },
  }
}
