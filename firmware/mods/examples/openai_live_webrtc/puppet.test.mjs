import assert from 'node:assert/strict'
import test from 'node:test'
import { createPuppet, FRAME_MS, RECORD_MS } from './puppet.js'

const setup = ({ reads = [], stored = '' } = {}) => {
  const calls = []
  let text = stored
  let i = 0
  const puppet = createPuppet({
    readRotation: async () => reads[i++ % Math.max(1, reads.length)] ?? { success: false, reason: 'x' },
    setTorque: async (on) => calls.push(['torque', on]),
    perform: async (steps, sec) => {
      calls.push(['perform', steps.length, sec])
      return true
    },
    pause: (ms) => calls.push(['pause', ms]),
    sleep: async () => {},
    read: () => text,
    write: (t) => {
      text = t
    },
  })
  return { puppet, calls, stored: () => text }
}

test('learning relaxes the head, records the hand-moved poses and saves them', async () => {
  const { puppet, calls, stored } = setup({
    reads: [
      { success: true, value: { y: 0.123456, p: -0.2, r: 0 } },
      { success: true, value: { y: 0.3, p: -0.1, r: 0 } },
    ],
  })
  const note = await puppet.learn()
  assert.deepEqual(calls[0], ['pause', RECORD_MS + 2000])
  assert.deepEqual(calls[1], ['torque', false])
  const frames = JSON.parse(stored())
  assert.equal(frames.length, RECORD_MS / FRAME_MS)
  assert.deepEqual(frames[0], { y: 0.123, p: -0.2, r: 0 })
  assert.match(note, /기억했어/)
})

test('if the head cannot be read nothing is saved', async () => {
  const { puppet, stored } = setup()
  assert.match(await puppet.learn(), /못/)
  assert.equal(stored(), '')
})

test('dancing replays the saved poses; nothing saved means no dance', async () => {
  const saved = JSON.stringify([
    { y: 0, p: 0, r: 0 },
    { y: 0.2, p: 0, r: 0 },
  ])
  const { puppet, calls } = setup({ stored: saved })
  assert.equal(await puppet.dance(), true)
  assert.deepEqual(calls.at(-1), ['perform', 2, FRAME_MS / 1000])
  assert.equal(await setup().puppet.dance(), false)
  assert.equal(await setup({ stored: '{bad' }).puppet.dance(), false)
})
