// The front proximity sensor (LTR-553, a few centimetres of range): Stack-chan
// notices a hand or a face coming close. Reading it is synchronous I2C, which
// stutters live audio, so the owner samples only while no conversation is on.
//
// Measured on the device: with nothing in front it reads 6-58 depending on what
// stands further away (a wall, a laptop, the user), and a hand at a few
// centimetres adds 100-200. So "close" is a reading well above the resting level,
// and the resting level drops at once and rises only slowly.

const COOLDOWN_MS = 8000
const NEAR_ABOVE = 60 // this far above the resting level is an approach
const FAR_ABOVE = 30 // back under this before the next approach counts
const RISE = 0.05 // how fast the resting level follows a higher quiet reading

// Feed it readings; react() runs once per approach, not while the hand stays.
export function createProximity({ now, react }) {
  let rest
  let close = false
  let reactedAt = -Infinity
  return (value) => {
    if (!Number.isFinite(value)) return
    if (rest === undefined || value < rest) rest = value
    if (close) {
      if (value < rest + FAR_ABOVE) close = false
      return
    }
    if (value < rest + NEAR_ABOVE) {
      rest += (value - rest) * RISE
      return
    }
    close = true
    if (now() - reactedAt < COOLDOWN_MS) return
    reactedAt = now()
    react()
  }
}
