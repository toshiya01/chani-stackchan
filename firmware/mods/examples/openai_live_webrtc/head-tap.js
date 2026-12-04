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
