// "누가 왔네": when something comes close to the front sensor, Chani takes one photo and
// only asks whether a person is in it; if so it greets them. Off unless visitorPhoto is true,
// because each check sends a photo to OpenAI. Never tells people apart; nothing is logged.
export const MAX_PER_DAY = 10
const GAP_MS = 10 * 60 * 1000
const QUESTION = '사진에 사람이 보여? 사람이 보이면 "있음", 아니면 "없음" 한 단어로만 대답해.'

export function createVisitorCheck({ look, greet, now, ready }) {
  let lastAt = -Infinity
  let day
  let count = 0
  let running = false
  return async () => {
    const t = now()
    const today = new Date(t).toDateString()
    if (today !== day) {
      day = today
      count = 0
    }
    if (running || !ready() || t - lastAt < GAP_MS || count >= MAX_PER_DAY) return false
    running = true
    lastAt = t
    count++
    try {
      const answer = await look(QUESTION)
      if (!/있음/.test(answer)) return false
      await greet()
      return true
    } finally {
      running = false
    }
  }
}

// The check for this robot; undefined unless visitorPhoto is on and the camera works.
export const startVisitor = ({ settings, look, greet, ready }) =>
  settings.visitorPhoto === true && look
    ? createVisitorCheck({ look: (question) => look(question), greet, now: () => Date.now(), ready })
    : undefined
