// Busan weather from Open-Meteo (free, no key; only the city coordinates are sent).
// Fetched while idle and added to the instructions at session start, so no extra
// TLS connection competes with live audio for the ~55 KB of free memory.

export const WEATHER_HOST = 'api.open-meteo.com'
export const WEATHER_PATH =
  '/v1/forecast?latitude=35.18&longitude=129.08' +
  '&current=temperature_2m,weather_code' +
  '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
  '&timezone=Asia%2FSeoul&forecast_days=1'

// WMO weather codes, grouped.
function sky(code) {
  if (code === 0) return '맑음'
  if (code <= 2) return '구름 조금'
  if (code === 3) return '흐림'
  if (code <= 48) return '안개'
  if (code <= 57) return '이슬비'
  if (code <= 67) return '비'
  if (code <= 77) return '눈'
  if (code <= 82) return '소나기'
  if (code <= 86) return '눈보라'
  return '천둥번개'
}

const round = (n) => Math.round(Number(n))

export function weatherNote(data) {
  const current = data?.current
  const daily = data?.daily
  if (!current || !Number.isFinite(Number(current.temperature_2m))) return ''
  const parts = [`${sky(Number(current.weather_code))}, 지금 ${round(current.temperature_2m)}도`]
  const max = daily?.temperature_2m_max?.[0]
  const min = daily?.temperature_2m_min?.[0]
  if (Number.isFinite(Number(max)) && Number.isFinite(Number(min)))
    parts.push(`최고 ${round(max)}도 최저 ${round(min)}도`)
  const rain = daily?.precipitation_probability_max?.[0]
  if (Number.isFinite(Number(rain))) parts.push(`강수확률 ${round(rain)}%`)
  return ` 오늘 부산 날씨는 ${parts.join(', ')}야. 날씨를 물으면 이걸로 대답하고, 표정도 날씨에 맞춰.`
}

const STALE_MS = 3 * 60 * 60 * 1000 // an old forecast is worse than none

// Keeps the latest note; refresh() is called by the owner while no session is running.
export function createWeather({ fetchJson, now, log = () => {} }) {
  let note = ''
  let fetchedAt = -Infinity
  let inflight
  const fetchOnce = async () => {
    try {
      const next = weatherNote(await fetchJson(WEATHER_HOST, WEATHER_PATH))
      if (next) {
        note = next
        fetchedAt = now()
      }
      log(`[openai-live] weather ${next ? 'ok' : 'empty'}\n`)
    } catch (error) {
      log(`[openai-live] weather failed: ${error?.message ?? error}\n`)
    } finally {
      inflight = undefined
    }
  }
  return {
    refresh() {
      inflight ??= fetchOnce()
      return inflight
    },
    // Resolves once no fetch is running; a session waits on it so two TLS handshakes never overlap.
    settled: () => inflight ?? Promise.resolve(),
    note: () => (now() - fetchedAt < STALE_MS ? note : ''),
  }
}
