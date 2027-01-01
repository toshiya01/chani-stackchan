import assert from 'node:assert/strict'
import test from 'node:test'
import { createServoRecovery } from '../servo-recovery.ts'

type Done = (error?: unknown) => void

function fixture() {
  const events: string[] = []
  const timers: (() => void)[] = []
  // As seen on the device: only power revives the servos, and powering up jams the port.
  const bus = { silent: false, jammed: false, broken: false }
  const reply = (done: Done) => done(bus.silent || bus.jammed || bus.broken ? new Error('timeout') : undefined)
  const recovery = createServoRecovery({
    setPower(enabled) {
      events.push(enabled ? 'on' : 'off')
      if (!enabled) return
      bus.silent = false
      bus.jammed = true
    },
    reopenPort() {
      events.push('reopen')
      bus.jammed = false
    },
    writeTorque(torque, done) {
      events.push(`torque ${torque}`)
      reply(done)
    },
    setTimer: (handler) => timers.push(handler),
    log() {},
  })
  const move = (done: Done) => {
    events.push('move')
    reply(done)
  }
  const flush = () => {
    while (timers.length) timers.shift()?.()
  }
  recovery.attach()
  bus.jammed = false
  events.length = 0
  return { recovery, events, bus, move, flush, timers }
}

test('a single missed reply is reported without touching servo power', () => {
  const f = fixture()
  const failed: boolean[] = []
  for (const silent of [true, false, true]) {
    f.bus.silent = silent
    f.recovery.run(f.move, (e) => failed.push(e != null))
  }
  assert.equal(f.timers.length, 0)
  assert.deepEqual(failed, [true, false, true])
})

test('two in a row reset power and port, restore torque and finish the move', () => {
  const f = fixture()
  const results: unknown[] = []
  f.recovery.setTorque(true)
  f.bus.silent = true
  f.recovery.run(f.move)
  f.events.length = 0
  f.recovery.run(f.move, (e) => results.push(e))
  assert.deepEqual(results, []) // the caller waits for the recovery
  f.flush()
  assert.deepEqual(f.events, ['move', 'off', 'on', 'reopen', 'torque true', 'move'])
  assert.deepEqual(results, [undefined])
})

test('servos that stay dead report the error once per command', () => {
  const f = fixture()
  f.bus.broken = true
  const results: unknown[] = []
  f.recovery.run(f.move)
  f.recovery.run(f.move, (e) => results.push(e))
  f.flush()
  assert.equal(results.length, 1)
  assert.ok(results[0])
})

test('detaching during recovery leaves the servos off', () => {
  const f = fixture()
  f.bus.silent = true
  const results: unknown[] = []
  f.recovery.run(f.move)
  f.recovery.run(f.move, (e) => results.push(e))
  f.recovery.detach()
  f.flush()
  assert.equal(f.events.at(-1), 'off')
  assert.ok(results[0])
})
