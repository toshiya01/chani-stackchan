// Head touch panel tap detection. The host recognizer only marks a release as a
// tap when the finger position moves <=15, but the Si12T's three zones make the
// position jump when a tap lands between zones (the top of the head), so most
// taps there were dropped. Here a tap is any press released quickly with no swipe.

const TAP_MAX_MS = 500

export function createHeadTap({ onTap, onSwipe }) {
  let pressedAt
  let swiped = false
  return (event) => {
    switch (event.gesture) {
      case 'press':
        pressedAt = event.ticks
        swiped = false
        return
      case 'forwardSwipe':
      case 'backwardSwipe':
        if (!swiped) onSwipe?.()
        swiped = true
        return
      case 'release': {
        const quick = pressedAt !== undefined && event.ticks - pressedAt <= TAP_MAX_MS
        pressedAt = undefined
        if (quick && !swiped) onTap()
      }
    }
  }
}
