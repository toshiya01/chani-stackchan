// Reactions to being shaken, knocked over or turned upside down (host IMU events).
// Stack-chan's own head gestures jolt the body and read as "fallenBackward", so
// events are ignored while the MOD is moving the head.

export const IMU_REACTIONS = Object.freeze({
  shake: 'dizzy',
  fallenForward: 'fallen',
  fallenBackward: 'fallen',
  fallenLeft: 'fallen',
  fallenRight: 'fallen',
  upsideDown: 'upside_down',
})

const REPEAT_MS = 3000 // one reaction per motion type while it keeps reporting

export function createImuReaction({ react, now, quiet = () => false }) {
  const lastAt = new Map()
  return (event) => {
    const reaction = IMU_REACTIONS[event?.motion]
    if (!reaction || quiet()) return undefined
    const t = now()
    if (t - (lastAt.get(reaction) ?? -Infinity) < REPEAT_MS) return undefined
    lastAt.set(reaction, t)
    react(reaction)
    return reaction
  }
}

// Eyes take turns closing: a cartoon "dizzy" wobble. Returns [left, right] per step.
export const DIZZY_STEPS = Object.freeze(Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? [0.2, 1] : [1, 0.2])))
export const DIZZY_STEP_MS = 250
