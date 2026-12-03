import assert from 'node:assert/strict'
import test from 'node:test'
import { createHeadTap } from './head-tap.js'

function run(events) {
  let taps = 0,
    swipes = 0
  const handle = createHeadTap({ onTap: () => taps++, onSwipe: () => swipes++ })
  for (const [gesture, ticks] of events) handle({ gesture, ticks })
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
