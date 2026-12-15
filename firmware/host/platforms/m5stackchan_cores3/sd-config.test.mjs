import assert from 'node:assert/strict'
import test from 'node:test'
import { planSdConfig } from './sd-config.js'

const value = (plan, domain, key) => plan.writes.find(([d, k]) => d === domain && k === key)?.[2]

test('a full file becomes Wi-Fi, language, time and 채니 settings', () => {
  const plan = planSdConfig(
    JSON.stringify({
      openaiApiKey: ' sk-test ',
      wifi: { ssid: 'home', password: 'pw' },
      wifiNetworks: [{ ssid: 'office', password: 'x' }, { ssid: '' }, 'bad'],
      language: 'ko',
      timezone: 'Asia/Seoul',
      voice: 'noeul',
      robotName: '채니',
      userName: '민지',
      weatherCity: { name: '부산', latitude: 35.18, longitude: 129.08 },
      webSearch: false,
      radio: false,
      tiltAnswer: true,
      nightQuiet: false,
      visitorPhoto: true,
      petting: false,
      mcpToken: ' tttttttttttttttttttttttttttttttttttttttt ',
      googleCalendar: { clientId: 'a', clientSecret: 'b', refreshToken: 'c' },
      unknown: 1,
    }),
  )
  assert.equal(value(plan, 'wifi', 'ssid'), 'home')
  assert.equal(value(plan, 'wifi', 'password'), 'pw')
  assert.deepEqual(JSON.parse(value(plan, 'wifi', 'saved')), [{ ssid: 'office', password: 'x' }])
  assert.equal(value(plan, 'ui', 'language'), 'ko')
  assert.equal(value(plan, 'time', 'timezone'), 'Asia/Seoul')
  const settings = JSON.parse(value(plan, 'chani', 'settings'))
  assert.equal(settings.apiKey, 'sk-test')
  assert.equal(settings.webSearch, false)
  assert.equal(settings.radio, false)
  assert.equal(settings.tiltAnswer, true)
  assert.equal(settings.nightQuiet, false)
  assert.equal(settings.visitorPhoto, true)
  assert.equal(settings.petting, false)
  assert.equal(settings.mcpToken, 'tttttttttttttttttttttttttttttttttttttttt')
  assert.deepEqual(settings.weatherCity, { name: '부산', latitude: 35.18, longitude: 129.08 })
  assert.deepEqual(settings.googleCalendar, { clientId: 'a', clientSecret: 'b', refreshToken: 'c' })
  assert.equal(settings.unknown, undefined)
})

test('missing or unusable parts are left alone', () => {
  assert.deepEqual(planSdConfig('{}'), { writes: [] })
  const plan = planSdConfig(
    JSON.stringify({ wifi: { password: 'no ssid' }, weatherCity: { latitude: 99, longitude: 0 } }),
  )
  assert.deepEqual(plan, { writes: [] })
  assert.deepEqual(planSdConfig(JSON.stringify({ googleCalendar: { clientId: 'a' } })), { writes: [] })
})

test('a broken file is refused without storing anything', () => {
  assert.ok(planSdConfig('{ not json').error)
  assert.ok(planSdConfig('[]').error)
  assert.ok(
    planSdConfig(
      JSON.stringify({
        extraInstructions: 'x'.repeat(1500),
        userName: 'y',
        voice: 'z',
        openaiApiKey: 'k'.repeat(300),
        googleCalendar: { clientId: 'a'.repeat(200), clientSecret: 'b'.repeat(200), refreshToken: 'c'.repeat(600) },
        robotName: '가'.repeat(12),
      }),
    ).error === undefined,
  )
})
