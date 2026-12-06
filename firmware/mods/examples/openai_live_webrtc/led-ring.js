// Head LED ring during a session: the color follows the expression and the
// brightness follows Stack-chan's voice. Writes go over I2C, so only changes are sent.

const IDLE = Object.freeze([0, 255, 0]) // green = connected, as before
export const EXPRESSION_COLORS = Object.freeze({
  happy: [255, 140, 0],
  angry: [255, 0, 0],
  sad: [0, 60, 255],
  sleepy: [90, 0, 255],
  nervous: [255, 60, 0],
  cold: [0, 200, 255],
  squint: [160, 255, 0],
  surprised: [255, 255, 255],
  wink: [255, 220, 0],
  shy: [255, 40, 120],
})

const MAX = 80 // full brightness is glaring next to the face
const QUIET = 0.15 // brightness while nobody speaks
const SPEAK_FULL_LEVEL = 2000 // playback referenceLevel that counts as loud
const STEPS = 4 // speech brightness steps; fewer steps = fewer I2C writes

export function ledFrame({ expression = undefined, referenceLevel = 0 } = {}) {
  if (expression === 'singing') return 'rainbow'
  const color = EXPRESSION_COLORS[expression] ?? IDLE
  const loud = Math.min(1, referenceLevel / SPEAK_FULL_LEVEL)
  const step = Math.round(loud * STEPS) / STEPS
  const scale = (QUIET + (1 - QUIET) * step) * (MAX / 255)
  return color.map((c) => Math.round(c * scale))
}

const same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.every((v, i) => v === b[i]))

export function createLedRing({ on, rainbow }) {
  let last
  return {
    update(levels) {
      const next = ledFrame(levels)
      if (same(next, last)) return
      last = next
      if (next === 'rainbow') rainbow()
      else on(...next)
    },
    reset() {
      last = undefined
    },
  }
}
