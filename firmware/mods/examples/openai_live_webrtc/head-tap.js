// Head touch panel tap detection. The host recognizer only marks a release as a
// tap when the finger position moves <=15, but the Si12T's three zones make the
// position jump when a tap lands between zones (the top of the head), so most
// taps there were dropped. Here a tap is any press released quickly with no swipe.
// Petting shows up as several quick touches in a row, often without any swipe,
// so a tap must also be isolated: no other touch shortly before or after it.

const TAP_MAX_MS = 500
// The panel reports every ~0.5 s, so petting gaps are 0, 0.5 or 1.0 s; keep a margin above 1.0 s.
const BEFORE_MS = 1500 // a touch this soon after another one is petting
const SETTLE_MS = 1200 // wait this long for a following touch before calling it a tap

export function createHeadTap({ onTap, onSwipe, later, cancel }) {
  let pressedAt
  let swiped = false
  let lastTouchEnd = -Infinity
  let pending

  const dropPending = () => {
    if (pending !== undefined) cancel(pending)
    pending = undefined
  }

  return (event) => {
    switch (event.gesture) {
      case 'press':
        dropPending()
        pressedAt = event.ticks
        swiped = false
        return
      case 'forwardSwipe':
      case 'backwardSwipe':
        dropPending()
        if (!swiped) onSwipe?.()
        swiped = true
        return
      case 'release': {
        if (pressedAt === undefined) return
        const quick = event.ticks - pressedAt <= TAP_MAX_MS
        const isolated = pressedAt - lastTouchEnd >= BEFORE_MS
        pressedAt = undefined
        lastTouchEnd = event.ticks
        if (!quick || swiped || !isolated) return
        pending = later(() => {
          pending = undefined
          onTap()
        }, SETTLE_MS)
      }
    }
  }
}

// Petting. The host only sees it when a forward and a backward swipe both arrive within 1.5 s,
// which the three-zone panel rarely reports, so stroking one way never counted. Here a stroke is
// a swipe or a touch held longer than a tap, and petting is two strokes, or three pats, in a row.
const PET_WINDOW_MS = 3000
const PET_AGAIN_MS = 6000

export function createPetting({ onPet }) {
  let pressedAt
  let stroked = false // this touch already counted as a stroke
  let strokes = []
  let pats = []
  let pettedAt = -Infinity
  const recent = (times, t) => times.filter((at) => t - at <= PET_WINDOW_MS)
  const check = (t) => {
    strokes = recent(strokes, t)
    pats = recent(pats, t)
    if (strokes.length < 2 && pats.length < 3) return
    strokes = []
    pats = []
    if (t - pettedAt < PET_AGAIN_MS) return
    pettedAt = t
    onPet()
  }
  return (event) => {
    const t = event.ticks
    if (event.gesture === 'press') {
      pressedAt = t
      stroked = false
    } else if (event.gesture === 'forwardSwipe' || event.gesture === 'backwardSwipe') {
      if (stroked) return
      stroked = true
      strokes.push(t)
      check(t)
    } else if (event.gesture === 'release' && pressedAt !== undefined) {
      const held = t - pressedAt
      pressedAt = undefined
      if (!stroked && held > TAP_MAX_MS) strokes.push(t)
      else if (!stroked) pats.push(t)
      check(t)
    }
  }
}
