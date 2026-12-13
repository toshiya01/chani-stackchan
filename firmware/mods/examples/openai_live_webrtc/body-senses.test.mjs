import assert from 'node:assert/strict'
import test from 'node:test'
import { createLiftTap, createNightWatch } from './body-senses.js'

test('night after twenty seconds of darkness, morning after five seconds of light', () => {
  let clock = 0
  const events = []
  const feed = createNightWatch({
    now: () => clock,
    onNight: () => events.push('night'),
    onMorning: () => events.push('morning'),
  })
  for (let i = 0; i < 30; i++, clock += 1000) feed(i === 15 ? 100 : 3) // a lamp flicker restarts the count
  assert.deepEqual(events, [])
  for (let i = 0; i < 10; i++, clock += 1000) feed(3)
  assert.deepEqual(events, ['night'])
  for (let i = 0; i < 7; i++, clock += 1000) feed(200)
  assert.deepEqual(events, ['night', 'morning'])
  feed(undefined)
})

const at = (z) => ({ accelerometer: { x: 0, y: 0, z } })

test('a lift is a few samples off 1 g; resting and one knock are not', () => {
  let clock = 0
  const events = []
  const feed = createLiftTap({ now: () => clock, onLift: () => events.push('lift'), onTap: () => events.push('tap') })
  for (let i = 0; i < 20; i++, clock += 100) feed(at(1 + (i % 2) * 0.02))
  feed(at(1.5)) // one knock
  clock += 100
  for (let i = 0; i < 5; i++, clock += 100) feed(at(1))
  assert.deepEqual(events, [])
  for (let i = 0; i < 4; i++, clock += 100) feed(at(1.18))
  assert.deepEqual(events, ['lift'])
})

test('two knocks close together are a double tap', () => {
  let clock = 0
  const events = []
  const feed = createLiftTap({ now: () => clock, onLift: () => events.push('lift'), onTap: () => events.push('tap') })
  for (let i = 0; i < 10; i++, clock += 100) feed(at(1))
  feed(at(1.6))
  clock += 100
  feed(at(1))
  clock += 300
  feed(at(0.5))
  assert.deepEqual(events, ['tap'])
  feed({})
})

test('readings in m/s² work the same as in g', () => {
  let clock = 0
  const events = []
  const feed = createLiftTap({ now: () => clock, onLift: () => events.push('lift'), onTap: () => events.push('tap') })
  for (let i = 0; i < 10; i++, clock += 100) feed(at(9.81))
  for (let i = 0; i < 4; i++, clock += 100) feed(at(9.81 * 1.18))
  assert.deepEqual(events, ['lift'])
})

test('the screen sleeps after the idle time, and any poke wakes it once', async () => {
  const { createIdleSleep } = await import('./body-senses.js')
  let clock = 0
  const events = []
  const idle = createIdleSleep({
    now: () => clock,
    sleepAfterMs: 1000,
    sleep: () => events.push('sleep'),
    wake: () => events.push('wake'),
  })
  clock = 900
  idle.check()
  idle.poke()
  clock = 1800
  idle.check()
  assert.deepEqual(events, [])
  clock = 2000
  idle.check()
  idle.check()
  idle.poke()
  idle.poke()
  assert.deepEqual(events, ['sleep', 'wake'])
  const never = createIdleSleep({ now: () => clock, sleepAfterMs: 0, sleep: () => events.push('x'), wake: () => {} })
  clock = 1e9
  never.check()
  assert.deepEqual(events, ['sleep', 'wake'])
})

test('the backlight is off asleep, dim at night, full by day, and set only on change', async () => {
  const { createBacklight } = await import('./body-senses.js')
  const levels = []
  const light = createBacklight({ apply: (level) => levels.push(level) })
  light.night(false)
  light.night(true)
  light.sleep(true)
  light.night(false)
  light.sleep(false)
  assert.deepEqual(levels, [100, 15, 0, 100])
})
