import assert from 'node:assert/strict'
import test from 'node:test'
import { createHeadTap } from './head-tap.js'

// Events carry ticks; the fake clock fires pending timers as time passes.
function run(events, endAt = 10000) {
  let taps = 0,
    swipes = 0
  let timers = []
  const later = (fn, ms, at) => {
    const timer = { fn, at: at + ms }
    timers.push(timer)
    return timer
  }
  const fire = (until) => {
    const due = timers.filter((t) => t.at <= until)
    timers = timers.filter((t) => t.at > until)
    for (const t of due) t.fn()
  }
  let clock = 0
  const handle = createHeadTap({
    onTap: () => taps++,
    onSwipe: () => swipes++,
    later: (fn, ms) => later(fn, ms, clock),
    cancel: (timer) => {
      timers = timers.filter((t) => t !== timer)
    },
  })
  for (const [gesture, ticks] of events) {
    fire(ticks)
    clock = ticks
    handle({ gesture, ticks })
  }
  fire(endAt)
  return { taps, swipes }
}

test('a quick press/release is a tap even when the zone position jumps', () => {
  // The recognizer withholds event.tap when the position moves >15 between zones.
  assert.deepEqual(
    run([
      ['press', 0],
      ['release', 120],
    ]),
    { taps: 1, swipes: 0 },
  )
})

test('a long press is not a tap', () => {
  assert.deepEqual(
    run([
      ['press', 0],
      ['release', 900],
    ]),
    { taps: 0, swipes: 0 },
  )
})

test('a swipe is never a tap and is reported once', () => {
  assert.deepEqual(
    run([
      ['press', 0],
      ['forwardSwipe', 80],
      ['release', 200],
    ]),
    { taps: 0, swipes: 1 },
  )
})

test('a stray release without a press is ignored', () => {
  assert.deepEqual(run([['release', 100]]), { taps: 0, swipes: 0 })
})

// Petting on the device: the panel splits one stroke into a bare press/release
// and a separate press/swipe/release (seen in both orders). Neither half may hang up.
test('a quick touch right after a swipe is part of the stroke, not a tap', () => {
  assert.deepEqual(
    run([
      ['press', 0],
      ['backwardSwipe', 100],
      ['release', 250],
      ['press', 600],
      ['release', 700],
    ]),
    { taps: 0, swipes: 1 },
  )
})

test('a quick touch right before a swipe is part of the stroke, not a tap', () => {
  assert.deepEqual(
    run([
      ['press', 0],
      ['release', 120],
      ['press', 400],
      ['forwardSwipe', 500],
      ['release', 650],
    ]),
    { taps: 0, swipes: 1 },
  )
})

test('a tap well after petting still counts', () => {
  assert.deepEqual(
    run([
      ['press', 0],
      ['backwardSwipe', 100],
      ['release', 250],
      ['press', 3000],
      ['release', 3100],
    ]),
    { taps: 1, swipes: 1 },
  )
})

// Seen on the device: petting often has no swipe at all, just bare touches in a row.
test('quick touches in a row are petting, not a tap', () => {
  assert.deepEqual(
    run([
      ['press', 0],
      ['release', 150],
      ['press', 900],
      ['release', 1050],
      ['press', 1800],
      ['release', 1950],
    ]),
    { taps: 0, swipes: 0 },
  )
})

test('the first bare touch of petting is not a tap when another follows within a second', () => {
  assert.deepEqual(
    run([
      ['press', 0],
      ['release', 150],
      ['press', 950],
      ['backwardSwipe', 1050],
      ['release', 1200],
    ]),
    { taps: 0, swipes: 1 },
  )
})

// The panel reports every ~0.5 s, so gaps inside petting land on 0, 0.5 or 1.0 s.
test('a touch exactly one report gap (1.0 s) after petting is still petting', () => {
  assert.deepEqual(
    run([
      ['press', 0],
      ['release', 0],
      ['press', 500],
      ['release', 500],
      ['press', 1500],
      ['release', 1500],
      ['press', 2500],
      ['release', 2500],
    ]),
    { taps: 0, swipes: 0 },
  )
})
