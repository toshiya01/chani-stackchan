import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_SAVED_WIFI, parseSavedWiFi, pickWiFi, rememberWiFi } from '../saved-wifi.js'

test('parseSavedWiFi keeps only well-formed entries from JSON text or an array', () => {
  assert.deepEqual(parseSavedWiFi('[{"ssid":"home","password":"pw"},{"ssid":""},{"ssid":"x"},7]'), [
    { ssid: 'home', password: 'pw' },
  ])
  assert.deepEqual(parseSavedWiFi([{ ssid: 'cafe', password: 'latte' }]), [{ ssid: 'cafe', password: 'latte' }])
  assert.deepEqual(parseSavedWiFi('not json'), [])
  assert.deepEqual(parseSavedWiFi(undefined), [])
})

test('rememberWiFi puts the newest first, replaces the same SSID and keeps ten', () => {
  let list = rememberWiFi([], { ssid: 'home', password: 'old' })
  list = rememberWiFi(list, { ssid: 'office', password: 'pw' })
  list = rememberWiFi(list, { ssid: 'home', password: 'new' })
  assert.deepEqual(list, [
    { ssid: 'home', password: 'new' },
    { ssid: 'office', password: 'pw' },
  ])
  for (let i = 0; i < 12; i += 1) list = rememberWiFi(list, { ssid: `ap${i}`, password: 'pw' })
  assert.equal(list.length, MAX_SAVED_WIFI)
  assert.equal(list[0]?.ssid, 'ap11')
  assert.equal(
    list.some((entry) => entry.ssid === 'home'),
    false,
  )
})

test('pickWiFi chooses the strongest saved network in range', () => {
  const known = [
    { ssid: 'home', password: 'a' },
    { ssid: 'hotspot', password: 'b' },
  ]
  assert.deepEqual(
    pickWiFi(known, [
      { ssid: 'stranger', rssi: -30 },
      { ssid: 'home', rssi: -80 },
      { ssid: 'hotspot', rssi: -50 },
    ]),
    { ssid: 'hotspot', password: 'b' },
  )
  assert.equal(pickWiFi(known, [{ ssid: 'stranger', rssi: -30 }]), undefined)
})

test('pickWiFi leaves a network that just failed for last', () => {
  const known = [
    { ssid: 'home', password: 'a' },
    { ssid: 'hotspot', password: 'b' },
  ]
  const seen = [
    { ssid: 'home', rssi: -80 },
    { ssid: 'hotspot', rssi: -50 },
  ]
  assert.deepEqual(pickWiFi(known, seen, ['hotspot']), { ssid: 'home', password: 'a' })
  // With every network in range already failed, the strongest gets another try.
  assert.deepEqual(pickWiFi(known, seen, ['hotspot', 'home']), { ssid: 'hotspot', password: 'b' })
})

test('parseSavedWiFi keeps an open network (empty password)', () => {
  assert.deepEqual(parseSavedWiFi('[{"ssid":"cafe","password":""}]'), [{ ssid: 'cafe', password: '' }])
})
