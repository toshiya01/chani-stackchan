// Timers ("3분 뒤에 알려줘") and alarms ("7시 반에 깨워줘"). They live in RAM, so a
// reset clears them. The AI tool and the user's own words can both ask for the
// same timer; a request for the same duration right after another is ignored.

const MAX_TIMERS = 5
const MAX_SECONDS = 24 * 60 * 60
const DUPLICATE_MS = 10000

const NATIVE = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 }
const number = (word) => (/^\d+$/.test(word) ? Number(word) : NATIVE[word])

// "3분 뒤에", "10초 후", "한 시간 뒤에" in the user's words → seconds, else undefined.
export function parseTimerRequest(text) {
  const match = /(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(시간|분|초)\s*(뒤|후|있다가)/.exec(text)
  if (!match) return undefined
  const n = number(match[1])
  const unit = match[2] === '시간' ? 3600 : match[2] === '분' ? 60 : 1
  return n > 0 ? n * unit : undefined
}

// Reads the user's turn when it ends (the first assistant fragment), since a
// half-heard "30초" streams in as "3" + "0초".
export function createVoiceTimer({ add }) {
  let heard = ''
  return ({ role, delta }) => {
    if (role === 'user') {
      if (typeof delta === 'string') heard = (heard + delta).slice(-200)
      return
    }
    const seconds = heard && parseTimerRequest(heard)
    heard = ''
    if (seconds) add(seconds)
  }
}

// Seconds from `date` until the next local HH:MM.
export function secondsUntil(at, date) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(at ?? '')
  if (!match) return undefined
  const [hour, minute] = [Number(match[1]), Number(match[2])]
  if (hour > 23 || minute > 59) return undefined
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute, 0, 0)
  if (target <= date) target.setDate(target.getDate() + 1)
  return Math.round((target.getTime() - date.getTime()) / 1000)
}

export function createTimers({ later, cancel, now, ring }) {
  let timers = []
  let lastAdd
  return {
    // Returns the seconds scheduled, or 0 when refused.
    add(seconds, label = '') {
      const s = Math.round(Number(seconds))
      if (!(s > 0 && s <= MAX_SECONDS) || timers.length >= MAX_TIMERS) return 0
      const t = now()
      if (lastAdd && lastAdd.seconds === s && t - lastAdd.at < DUPLICATE_MS) return s
      lastAdd = { seconds: s, at: t }
      const timer = { label, at: t + s * 1000 }
      timer.handle = later(() => {
        timers = timers.filter((other) => other !== timer)
        ring(label)
      }, s * 1000)
      timers = [...timers, timer]
      return s
    },
    cancelAll() {
      for (const timer of timers) cancel(timer.handle)
      const count = timers.length
      timers = []
      return count
    },
    // Remaining seconds per timer, soonest first.
    list: () =>
      timers
        .map((timer) => ({ label: timer.label, seconds: Math.max(0, Math.round((timer.at - now()) / 1000)) }))
        .sort((a, b) => a.seconds - b.seconds),
  }
}
