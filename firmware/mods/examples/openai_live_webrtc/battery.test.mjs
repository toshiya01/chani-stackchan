import assert from 'node:assert/strict'
import test from 'node:test'
import { batteryNote, createBatteryWatch, readAxp2101Power } from './battery.js'

test('the battery level becomes one Korean sentence', () => {
  assert.equal(batteryNote(57), ' 지금 배터리는 57%야. 배터리를 물으면 이걸로 대답해.')
  assert.equal(batteryNote(undefined), '')
  assert.equal(batteryNote(57, 'charging'), ' 지금 배터리는 57%이고 충전 중이야. 배터리를 물으면 이걸로 대답해.')
  assert.equal(
    batteryNote(100, 'full'),
    ' 지금 배터리는 100%이고 충전기에 꽂혀 있고 다 찼어. 배터리를 물으면 이걸로 대답해.',
  )
  assert.equal(
    batteryNote(40, 'battery'),
    ' 지금 배터리는 40%이고 충전기 없이 배터리로 움직이고 있어. 배터리를 물으면 이걸로 대답해.',
  )
  assert.equal(batteryNote(undefined, 'charging'), '')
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

test('the AXP2101 status registers say whether the battery is charging', () => {
  const registers = (status1, status2) => (register) => ({ 0: status1, 1: status2 })[register]
  // 0x00 bit 5: USB power good. 0x01 bits 6:5: 01 charging. 0x01 bits 2:0: 100 charge done.
  assert.equal(readAxp2101Power(registers(0x28, 0x22)), 'charging')
  assert.equal(readAxp2101Power(registers(0x28, 0x04)), 'full')
  assert.equal(readAxp2101Power(registers(0x28, 0x05)), 'plugged')
  assert.equal(readAxp2101Power(registers(0x08, 0x40)), 'battery')
  assert.equal(readAxp2101Power(registers(undefined, 0x40)), undefined)
  assert.equal(readAxp2101Power(registers(0x28, 300)), undefined)
  assert.equal(
    readAxp2101Power(() => {
      throw new Error('i2c')
    }),
    undefined,
  )
})
