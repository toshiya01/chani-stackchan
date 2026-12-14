// Answering without words: hold Chani and tip it forward twice for "응", or to the side
// twice for "아니". Upright is +y on the CoreS3; z is front/back, x is left/right (the host's
// own posture code uses the same axes).
// shortcut: thresholds are first guesses (about 20° out, 9° back); tune on the device.
const TILTED = 0.34
const UPRIGHT = 0.16
const PAIR_MS = 2000
const COOLDOWN_MS = 4000

export function createTiltAnswer({ now, onAnswer }) {
  let tilted // 'yes' | 'no' while tipped out, undefined while upright
  let first // { kind, at } for the first tip of a pair
  let answeredAt = -Infinity
  return (sample) => {
    const a = sample?.accelerometer
    const m = Math.hypot(a?.x ?? 0, a?.y ?? 0, a?.z ?? 0)
    if (!(m > 0)) return
    const x = Math.abs(a.x / m)
    const z = Math.abs(a.z / m)
    if (tilted === undefined) {
      if (Math.max(x, z) < TILTED) return
      tilted = z >= x ? 'yes' : 'no'
      const t = now()
      if (first && first.kind === tilted && t - first.at <= PAIR_MS && t - answeredAt >= COOLDOWN_MS) {
        first = undefined
        answeredAt = t
        onAnswer(tilted)
      } else first = { kind: tilted, at: t }
      return
    }
    if (Math.max(x, z) < UPRIGHT) tilted = undefined
  }
}
