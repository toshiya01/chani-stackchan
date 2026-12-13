import assert from 'node:assert/strict'
import test from 'node:test'
import { createWeather, DEFAULT_CITY, WEATHER_HOST, weatherCity, weatherNote, weatherPath } from './weather.js'

const SAMPLE = {
  current: { temperature_2m: 5.4, weather_code: 61 },
  daily: { temperature_2m_max: [9.2], temperature_2m_min: [0.6], precipitation_probability_max: [70] },
}

test('the request asks Open-Meteo for the chosen city only, Seoul by default', () => {
  assert.equal(WEATHER_HOST, 'api.open-meteo.com')
  assert.match(weatherPath(DEFAULT_CITY), /latitude=37\.57&longitude=126\.98/)
  assert.deepEqual(weatherCity({ name: ' 부산 ', latitude: '35.1796', longitude: 129.0756 }), {
    name: '부산',
    latitude: 35.18,
    longitude: 129.08,
  })
  assert.equal(weatherCity({ latitude: 200, longitude: 0 }), DEFAULT_CITY)
  assert.equal(weatherCity(undefined), DEFAULT_CITY)
})

test('a forecast becomes one Korean sentence', () => {
  assert.equal(
    weatherNote(SAMPLE, '부산'),
    ' 오늘 부산 날씨는 비, 지금 5도, 최고 9도 최저 1도, 강수확률 70%야. 날씨를 물으면 이걸로 대답하고, 표정도 날씨에 맞춰.',
  )
  assert.match(weatherNote({ current: { temperature_2m: 20, weather_code: 0 } }), /맑음, 지금 20도야/)
  assert.equal(weatherNote({}), '')
  assert.equal(weatherNote(undefined), '')
})

test('failures keep the last note, and old notes expire', async () => {
  let clock = 0
  let reply = SAMPLE
  const weather = createWeather({
    fetchJson: async () => {
      if (reply instanceof Error) throw reply
      return reply
    },
    now: () => clock,
  })
  assert.equal(weather.note(), '')
  await weather.refresh()
  assert.match(weather.note(), /비, 지금 5도/)
  reply = new Error('offline')
  clock += 60 * 60 * 1000
  await weather.refresh()
  assert.match(weather.note(), /비, 지금 5도/)
  clock += 3 * 60 * 60 * 1000
  assert.equal(weather.note(), '')
})

test('settled() waits for a fetch in flight, so a session never opens TLS beside it', async () => {
  let release
  const weather = createWeather({
    fetchJson: () => new Promise((resolve) => (release = () => resolve(SAMPLE))),
    now: () => 0,
  })
  await weather.settled() // nothing in flight
  void weather.refresh()
  let done = false
  const waiting = weather.settled().then(() => (done = true))
  await Promise.resolve()
  assert.equal(done, false)
  release()
  await waiting
  assert.match(weather.note(), /비/)
})
