import assert from 'node:assert/strict'
import test from 'node:test'
import { createImuReaction, DIZZY_STEPS } from './imu-reaction.js'

test('IMU motions map to reactions, once per type while they keep reporting', () => {
  let clock = 0
  const reacted = []
  const onEvent = createImuReaction({ react: (r) => reacted.push(r), now: () => clock })
  onEvent({ motion: 'shake' })
  onEvent({ motion: 'shake' })
  onEvent({ motion: 'fallenLeft' })
  onEvent({ motion: 'fallenRight' })
  onEvent({ motion: 'upsideDown' })
  onEvent({ motion: 'unknown' })
  assert.deepEqual(reacted, ['dizzy', 'fallen', 'upside_down'])
  clock += 3000
  onEvent({ motion: 'shake' })
  assert.deepEqual(reacted, ['dizzy', 'fallen', 'upside_down', 'dizzy'])
})

// Seen on the device: look_up gestures were reported as fallenBackward.
test('events are ignored while the robot moves its own head', () => {
  let moving = true
  const reacted = []
  const onEvent = createImuReaction({ react: (r) => reacted.push(r), now: () => 0, quiet: () => moving })
  onEvent({ motion: 'fallenBackward' })
  moving = false
  onEvent({ motion: 'fallenBackward' })
  assert.deepEqual(reacted, ['fallen'])
})

test('the dizzy wobble alternates which eye is closed', () => {
  for (let i = 1; i < DIZZY_STEPS.length; i++) assert.notDeepEqual(DIZZY_STEPS[i], DIZZY_STEPS[i - 1])
})
