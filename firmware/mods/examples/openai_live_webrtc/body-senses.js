// Two quiet senses: the room getting dark or light (the front light sensor), and
// being picked up or tapped twice (the IMU). Thresholds are first guesses from the
// datasheets; openaiLive.senseDebug logs raw values to tune them on the device.

// Night after it stays dark this long, morning after it stays light this long.
// Measured on the device: a lit room reads 60-360, a dark one 0-3.
const NIGHT_LUX = 8
const MORNING_LUX = 40
const NIGHT_AFTER_MS = 20 * 1000
const MORNING_AFTER_MS = 5 * 1000

export function createNightWatch({ now, onNight, onMorning, night = false }) {
  let isNight = night
  let since
  return (lux) => {
    if (!Number.isFinite(lux)) return
    const turning = isNight ? lux >= MORNING_LUX : lux <= NIGHT_LUX
    if (!turning) {
      since = undefined
      return
    }
    since ??= now()
    if (now() - since < (isNight ? MORNING_AFTER_MS : NIGHT_AFTER_MS)) return
    since = undefined
    isNight = !isNight
    if (isNight) onNight()
    else onMorning()
  }
}

// The CoreS3 host reports m/s² (about 9.8 at rest); other hosts may report g.
const magnitude = (v) => {
  const m = Math.hypot(v?.x ?? 0, v?.y ?? 0, v?.z ?? 0)
  return m > 4 ? m / 9.80665 : m
}

// Picked up: the pull drifts off 1 g for a few samples in a row (a lift, not a knock).
const LIFT_DELTA = 0.12
const LIFT_SAMPLES = 3
// Tapped: one sharp spike out of stillness; two within TAP_PAIR_MS count.
const TAP_DELTA = 0.35
const TAP_PAIR_MS = 900
const TAP_GAP_MS = 150
const COOLDOWN_MS = 6000

export function createLiftTap({ now, onLift, onTap }) {
  let rest // the pull at rest, following slowly
  let drift = 0
  let lastSpikeAt = -Infinity
  let firstTapAt = -Infinity
  let reactedAt = -Infinity
  return (sample) => {
    const g = magnitude(sample?.accelerometer)
    if (!(g > 0.3 && g < 4)) return
    if (rest === undefined) {
      rest = g
      return
    }
    const delta = Math.abs(g - rest)
    const t = now()
    if (delta >= TAP_DELTA) {
      drift = 0
      if (t - lastSpikeAt < TAP_GAP_MS) return // the same knock ringing on
      lastSpikeAt = t
      if (t - firstTapAt <= TAP_PAIR_MS) {
        firstTapAt = -Infinity
        if (t - reactedAt >= COOLDOWN_MS) {
          reactedAt = t
          onTap()
        }
      } else firstTapAt = t
      return
    }
    if (delta >= LIFT_DELTA) {
      drift++
      if (drift === LIFT_SAMPLES && t - reactedAt >= COOLDOWN_MS) {
        reactedAt = t
        onLift()
      }
      return
    }
    drift = 0
    rest += (g - rest) * 0.05
  }
}

// Screen saver: after a while with nothing happening the screen goes dark; any sign of
// someone (touch, a hand near, being picked up, a conversation) brings it back.
export function createIdleSleep({ now, sleepAfterMs, sleep, wake }) {
  let lastActiveAt = now()
  let asleep = false
  return {
    poke() {
      lastActiveAt = now()
      if (!asleep) return
      asleep = false
      wake()
    },
    check() {
      if (asleep || !(sleepAfterMs > 0) || now() - lastActiveAt < sleepAfterMs) return
      asleep = true
      sleep()
    },
    asleep: () => asleep,
  }
}

// The backlight level from the night mode and the screen saver together.
export function createBacklight({ apply, day = 100, night = 15 }) {
  let isNight = false
  let asleep = false
  let current
  const update = () => {
    const level = asleep ? 0 : isNight ? night : day
    if (level === current) return
    current = level
    apply(level)
  }
  return {
    night(value) {
      isNight = value
      update()
    },
    sleep(value) {
      asleep = value
      update()
    },
  }
}
