import assert from 'node:assert/strict'
import test from 'node:test'
import { BASE, classify, createConversationMotion, LISTEN } from './conversation-motion.js'

function fixture() {
  let clock = 0
  const moves = [],
    torque = []
  const motion = createConversationMotion({
    move: async (rotation, seconds) => moves.push({ ...rotation, seconds }),
    setTorque: async (value) => torque.push(value),
    now: () => clock,
  })
  return {
    motion,
    moves,
    torque,
    advance(ms) {
      clock += ms
    },
  }
}

const speaking = { referenceLevel: 2000, outputIdleMs: 0, micLevel: 3000 }
const listening = { referenceLevel: 0, outputIdleMs: 2000, micLevel: 5000 }
const quiet = { referenceLevel: 0, outputIdleMs: 2000, micLevel: 30 }

test('classify separates robot speech, user speech and silence', () => {
  assert.equal(classify(speaking), 'speaking')
  // echo of the robot's own voice reaches the mic while it speaks
  assert.equal(classify({ referenceLevel: 0, outputIdleMs: 100, micLevel: 5000 }), 'speaking')
  assert.equal(classify(listening), 'listening')
  assert.equal(classify(quiet), 'idle')
})

test('speaking nods up and down and sways within small angles', async () => {
  const f = fixture()
  for (let i = 0; i < 6; i++) {
    await f.motion.tick(speaking)
    f.advance(300)
  }
  assert.equal(f.torque[0], true)
  const pitches = f.moves.map((m) => m.p)
  assert.ok(new Set(pitches.map((p) => p.toFixed(3))).size >= 2, 'pitch alternates')
  for (const m of f.moves) {
    assert.ok(Math.abs(m.p - BASE.p) <= 0.08 && Math.abs(m.y) <= 0.06, JSON.stringify(m))
  }
})

test('listening turns to the listen pose and holds it between syllables', async () => {
  const f = fixture()
  await f.motion.tick(listening)
  f.advance(300)
  await f.motion.tick(quiet) // short pause inside the user's sentence
  assert.deepEqual(
    f.moves.map(({ y, p }) => ({ y, p })),
    [{ y: LISTEN.y, p: LISTEN.p }],
  )
  f.advance(1000)
  await f.motion.tick(quiet)
  assert.deepEqual(f.moves.at(-1).p, BASE.p)
})

test('pause suppresses motion and re-enables torque afterwards', async () => {
  const f = fixture()
  await f.motion.tick(listening)
  f.motion.pause(4000)
  f.advance(300)
  await f.motion.tick(speaking)
  assert.equal(f.moves.length, 1)
  f.advance(4000)
  await f.motion.tick(speaking)
  assert.equal(f.moves.length, 2)
  assert.deepEqual(f.torque, [true, true])
})

test('stop returns to forward and releases torque', async () => {
  const f = fixture()
  await f.motion.tick(speaking)
  await f.motion.stop()
  assert.deepEqual({ y: f.moves.at(-1).y, p: f.moves.at(-1).p }, { y: 0, p: 0 })
  assert.equal(f.torque.at(-1), false)
})

test('a servo timeout backs off and retries; five in a row disable motion', async () => {
  let clock = 0,
    calls = 0,
    failing = true
  const motion = createConversationMotion({
    move: async () => {
      calls++
      if (failing) throw new Error('scservo command timed out')
    },
    setTorque: async () => {},
    now: () => clock,
  })
  await motion.tick(speaking)
  await motion.tick(speaking) // inside the back-off window
  assert.equal(calls, 1)
  clock += 1000
  failing = false
  await motion.tick(speaking)
  assert.equal(calls, 2, 'retried after back-off')

  failing = true
  for (let i = 0; i < 5; i++) {
    clock += 1000
    await motion.tick(speaking)
  }
  const before = calls
  clock += 1000
  await motion.tick(speaking)
  assert.equal(calls, before, 'disabled after five consecutive failures')
})
