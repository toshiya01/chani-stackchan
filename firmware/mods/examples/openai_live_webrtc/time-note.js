// A line about the current local time, added to the instructions when a session
// starts, so Stack-chan greets by time of day and can answer "지금 몇 시야?".
// The device clock comes from SNTP; before it syncs the date is in 1970.

const MIN_VALID_MS = Date.UTC(2024, 0, 1)
const DAYS = ['일', '월', '화', '수', '목', '금', '토']

function period(hour) {
  if (hour < 5) return '새벽'
  if (hour < 11) return '아침'
  if (hour < 14) return '점심때'
  if (hour < 18) return '오후'
  if (hour < 22) return '저녁'
  return '밤'
}

export function timeNote(date) {
  if (!(date.getTime() >= MIN_VALID_MS)) return ''
  const hour = date.getHours()
  const h12 = hour % 12 === 0 ? 12 : hour % 12
  const ampm = hour < 12 ? '오전' : '오후'
  return (
    ` 지금은 ${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 ${DAYS[date.getDay()]}요일` +
    ` ${ampm} ${h12}시 ${date.getMinutes()}분(${period(hour)})이야.` +
    ' 대화를 시작하면 시간대에 맞게 인사하고, 시간을 물으면 대화 시작 후 흐른 시간을 감안해서 대답해.'
  )
}

// Settings whose instructions get the time line (and any extra note, e.g. weather)
// appended each time they are read (at session start).
export function withTime(settings, now = () => new Date(), extra = () => '') {
  return Object.create(settings, {
    instructions: {
      get: () => `${settings.instructions ?? ''}${timeNote(now())}${extra()}`,
    },
  })
}
