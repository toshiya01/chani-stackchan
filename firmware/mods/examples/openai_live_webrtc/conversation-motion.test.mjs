import assert from 'node:assert/strict'
import test from 'node:test'
import { BASE, classify, createConversationMotion, GESTURES, LISTEN } from './conversation-motion.js'

function fixture() {
  let clock = 0
  const moves = [],
    torque = []
  const motion = createConversationMotion({
    move: async (rotation, seconds) => moves.push({ ...rotation, seconds, at: clock }),
    setTorque: async (value) => torque.push(value),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms
    },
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

test('speaking nods up and down and sways visibly but within limits', async () => {
  const f = fixture()
  for (let i = 0; i < 6; i++) {
    await f.motion.tick(speaking)
    f.advance(300)
  }
  assert.equal(f.torque[0], true)
  const pitches = f.moves.map((m) => m.p)
  assert.ok(new Set(pitches.map((p) => p.toFixed(3))).size >= 2, 'pitch alternates')
  // the user found 0.03-0.07 rad nods too small to notice
  const depth = Math.max(...pitches) - Math.min(...pitches)
  assert.ok(depth >= 0.1, `nod depth ${depth}`)
  for (const m of f.moves) {
    assert.ok(Math.abs(m.p - BASE.p) <= 0.2 && Math.abs(m.y) <= 0.2, JSON.stringify(m))
  }
})

test('a long answer nods once every few seconds, not on every tick', async () => {
  const f = fixture()
  for (let i = 0; i < 40; i++) {
    await f.motion.tick(speaking) // 12 s of speech
    f.advance(300)
  }
  const pitches = f.moves.map((m) => m.p.toFixed(3))
  const nods = pitches.filter((p, i) => p !== pitches[i - 1] && Number(p) < BASE.p).length
  assert.equal(nods, 4)
})

test('listening turns to the listen pose and holds it between syllables', async () => {
  const f = fixture()
  await f.motion.tick(quiet) // settles at the base pose
  f.advance(1000)
  await f.motion.tick(listening)
  assert.equal(f.moves.length, 1) // one loud tick is not a voice yet
  f.advance(300)
  await f.motion.tick(listening)
  f.advance(300)
  await f.motion.tick(quiet) // short pause inside the user's sentence
  assert.deepEqual(
    f.moves.map(({ p }) => p),
    [BASE.p, LISTEN.p],
  )
  f.advance(1000)
  await f.motion.tick(quiet)
  assert.deepEqual(f.moves.at(-1).p, BASE.p)
})

// Seen on the device: with nobody talking the head kept swinging, each move's noise reading as a voice.
test('the noise of its own move does not turn the head to listen', async () => {
  const f = fixture()
  await f.motion.tick(speaking) // a nod: the servos just moved
  for (let i = 0; i < 2; i++) {
    f.advance(300)
    await f.motion.tick(listening)
  }
  assert.ok(
    f.moves.every((m) => m.p !== LISTEN.p),
    'still not listening 600 ms after the move',
  )
  for (let i = 0; i < 3; i++) {
    f.advance(300)
    await f.motion.tick(listening) // a real voice keeps going
  }
  assert.equal(f.moves.at(-1).p, LISTEN.p)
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

test('a gesture plays every step in order, then returns to the base pose', async () => {
  const f = fixture()
  assert.equal(await f.motion.gesture('shake'), true)
  const steps = GESTURES.shake.map(({ y, p }) => ({ y, p }))
  assert.deepEqual(
    f.moves.map(({ y, p }) => ({ y, p })),
    [...steps, { y: BASE.y, p: BASE.p }],
  )
  assert.ok(Math.max(...f.moves.map((m) => Math.abs(m.y))) >= 0.3, 'shake is a clear turn')
})

test('conversation ticks do not move the head while a gesture plays', async () => {
  let release
  const moves = []
  const motion = createConversationMotion({
    move: (rotation) => {
      moves.push(rotation)
      return moves.length === 1 ? new Promise((r) => (release = r)) : Promise.resolve()
    },
    setTorque: async () => {},
    now: () => 0,
    sleep: async () => {},
  })
  const playing = motion.gesture('nod')
  await Promise.resolve()
  await motion.tick(speaking)
  assert.equal(moves.length, 1)
  release()
  assert.equal(await playing, true)
  assert.equal(moves.length, GESTURES.nod.length + 1)
})

test('an unknown gesture or a failed servo reports false', async () => {
  const f = fixture()
  assert.equal(await f.motion.gesture('dance'), false)
  const broken = createConversationMotion({
    move: async () => {
      throw new Error('timeout')
    },
    setTorque: async () => {},
    now: () => 0,
    sleep: async () => {},
  })
  assert.equal(await broken.gesture('nod'), false)
})

// m5stackchan-servo.ts clamps pitch to 5-85 degrees (pitch angle = -p); anything
// below 5 degrees is silently cut off, which made every downward nod invisible.
const PITCH_MIN_DEG = 5
const PITCH_MAX_DEG = 85
const pitchDeg = (p) => (-p * 180) / Math.PI
function assertReachable(pose, label) {
  const deg = pitchDeg(pose.p)
  assert.ok(deg >= PITCH_MIN_DEG && deg <= PITCH_MAX_DEG, `${label} pitch ${deg.toFixed(1)} deg is clamped`)
}

test('every pose stays inside the servo pitch range, so nothing is clamped away', async () => {
  assertReachable(BASE, 'BASE')
  assertReachable(LISTEN, 'LISTEN')
  for (const [name, steps] of Object.entries(GESTURES))
    steps.forEach((s, i) => {
      assertReachable(s, `${name}[${i}]`)
    })
  const f = fixture()
  for (let i = 0; i < 10; i++) {
    await f.motion.tick({ ...speaking, referenceLevel: 5000 })
    f.advance(300)
  }
  f.moves.forEach((m, i) => {
    assertReachable(m, `speaking[${i}]`)
  })
})

test('gestures are big enough to see (at least 15 degrees of travel)', () => {
  // look_down is bounded by the 5 degree floor; it goes all the way down instead
  assert.ok(Math.abs(pitchDeg(GESTURES.look_down[0].p) - PITCH_MIN_DEG) < 1)
  for (const [name, steps] of Object.entries(GESTURES)) {
    if (name === 'look_down') continue
    const all = [...steps, BASE]
    const travel = Math.max(
      Math.max(...all.map((s) => s.y)) - Math.min(...all.map((s) => s.y)),
      Math.max(...all.map((s) => s.p)) - Math.min(...all.map((s) => s.p)),
    )
    assert.ok((travel * 180) / Math.PI >= 15, `${name} travels ${((travel * 180) / Math.PI).toFixed(1)} deg`)
  }
})

// robot.setPose resolves once the command is sent, not when the servo arrives, so a
// gesture must wait out each step or the next command overwrites it mid-turn.
test('each gesture step is given time to finish before the next one is sent', async () => {
  const f = fixture()
  await f.motion.gesture('look_left')
  const times = f.moves.map((m) => m.at)
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1]
    assert.ok(gap >= f.moves[i - 1].seconds * 1000, `step ${i} sent after ${gap} ms`)
  }
  // the look is held long enough to notice before returning
  const held = times[times.length - 1] - times[0]
  assert.ok(held >= 1200, `held ${held} ms`)
})

// Seen on the device: one 120 ms servo timeout aborted a whole nod.
test('a single servo timeout inside a gesture is retried, not fatal', async () => {
  let calls = 0
  const motion = createConversationMotion({
    move: async () => {
      if (++calls === 2) throw new Error('scservo command timed out after 120ms')
    },
    setTorque: async () => {},
    now: () => 0,
    sleep: async () => {},
  })
  assert.equal(await motion.gesture('nod'), true)
  assert.equal(calls, GESTURES.nod.length + 2)
})

test('a held gesture stays up, blocks the talking motion, and release brings it back', async () => {
  const f = fixture()
  assert.equal(await f.motion.gesture('look_up_max', { hold: true }), true)
  assert.equal(f.moves.at(-1).p, GESTURES.look_up_max.at(-1).p)
  assert.equal(f.motion.holding(), true)
  const count = f.moves.length
  await f.motion.tick(speaking)
  assert.equal(f.moves.length, count)
  assert.equal(await f.motion.release(), true)
  assert.equal(f.moves.at(-1).p, BASE.p)
  assert.equal(f.motion.holding(), false)
  assert.equal(await f.motion.release(), false)
})

test('keep() during a gesture stays at its end', async () => {
  const f = fixture()
  const playing = f.motion.gesture('look_up')
  assert.equal(f.motion.keep(), true)
  assert.equal(await playing, true)
  assert.equal(f.motion.holding(), true)
  assert.equal(f.moves.at(-1).p, GESTURES.look_up.at(-1).p)
  assert.equal(f.motion.keep(), false)
})
