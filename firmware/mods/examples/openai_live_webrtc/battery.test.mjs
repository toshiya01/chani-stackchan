import assert from 'node:assert/strict'
import test from 'node:test'
import { batteryNote, createBatteryWatch } from './battery.js'

test('the battery level becomes one Korean sentence', () => {
  assert.equal(batteryNote(57), ' 지금 배터리는 57%야. 배터리를 물으면 이걸로 대답해.')
  assert.equal(batteryNote(undefined), '')
})

test('alerts once at 20% and once at 10%, again only after charging', () => {
  let level = 50
  const alerts = []
  const watch = createBatteryWatch({ read: () => level, alert: (l) => alerts.push(l) })
  for (const l of [50, 21, 20, 19, 15, 10, 8, 5]) {
    level = l
    watch.check()
  }
  assert.deepEqual(alerts, [20, 10])
  level = 30 // charged
  watch.check()
  level = 18
  watch.check()
  assert.deepEqual(alerts, [20, 10, 18])
  assert.equal(watch.level(), 18)
})

test('an unreadable battery never alerts', () => {
  const alerts = []
  const watch = createBatteryWatch({ read: () => undefined, alert: (l) => alerts.push(l) })
  watch.check()
  assert.deepEqual(alerts, [])
  assert.equal(watch.level(), undefined)
})
