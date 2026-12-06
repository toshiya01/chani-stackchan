// Reactions to touching the face on screen. Coordinates are screen pixels
// (320x240); the default face sits at (60, 60) with eyes near (90, 93) and
// (230, 96) and the mouth near (160, 148).

const EYES = [
  [90, 93],
  [230, 96],
]
const MOUTH = [160, 148]
const NEAR = 35

const near = ([cx, cy], x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= NEAR * NEAR

export function regionAt(x, y) {
  if (EYES.some((eye) => near(eye, x, y))) return 'eye'
  if (near(MOUTH, x, y)) return 'mouth'
  if (y < 70) return 'forehead'
  if (y >= 110 && y <= 190 && (x < 125 || x > 195)) return 'cheek'
  return 'face'
}

const REACTIONS = Object.freeze({
  eye: 'squint', // poked in the eye
  mouth: 'surprised',
  cheek: 'shy',
  forehead: 'happy',
  face: 'happy',
})

const POKE_WINDOW_MS = 2000
const POKES_TO_ANGER = 3
const DUPLICATE_MS = 150 // the touch driver often reports one tap twice at the same moment
export const STATUS_BAR_HEIGHT = 30 // taps here still open the host status bar (clock, battery, menu)

// Many pokes in a row make Stack-chan angry.
export function createFaceTouch({ show, now }) {
  let pokes = []
  return (x, y) => {
    const t = now()
    if (pokes.length > 0 && t - pokes[pokes.length - 1] < DUPLICATE_MS) return undefined
    pokes = [...pokes.filter((at) => t - at < POKE_WINDOW_MS), t]
    const region = regionAt(x, y)
    const angry = pokes.length >= POKES_TO_ANGER
    // After getting angry the count starts over, so the next tap reacts to its region again.
    if (angry) pokes = []
    const reaction = angry ? 'angry' : REACTIONS[region]
    show(reaction, region)
    return reaction
  }
}
