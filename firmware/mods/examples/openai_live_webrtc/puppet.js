// Puppet: "춤 가르쳐 줄게" relaxes the head motors for a few seconds while the user moves the
// head by hand; the angles read back from the servos become a dance that "춤 춰" replays.
// One dance is kept on the device.
export const FRAME_MS = 250
export const RECORD_MS = 8000
const SETTLE_MS = 1500
const REPLY_MS = 400
const round = (n) => Math.round(n * 1000) / 1000

export function createPuppet({ readRotation, setTorque, perform, pause, sleep, read, write }) {
  const log = (text) => globalThis.trace?.(`[openai-live] ${text}\n`)
  // The bus sometimes drops a reply and the host never calls back; give up on that one and go on.
  const answered = (asking) =>
    Promise.race([Promise.resolve(asking).catch(() => undefined), sleep(REPLY_MS).then(() => undefined)])
  const load = () => {
    try {
      const frames = JSON.parse(read() || '[]')
      return Array.isArray(frames) ? frames : []
    } catch {
      return []
    }
  }
  return {
    // Resolves what Chani should say afterwards.
    async learn() {
      pause(SETTLE_MS + RECORD_MS + 2000)
      // The closing conversation is still parking the head; the servo bus takes one talker at a time.
      await sleep(SETTLE_MS)
      log('dance lesson start')
      await answered(setTorque(false))
      const frames = []
      for (let t = 0; t < RECORD_MS; t += FRAME_MS) {
        const result = await answered(readRotation())
        if (result?.success) {
          const { y, p, r } = result.value
          frames.push({ y: round(y), p: round(p), r: round(r ?? 0) })
        }
        await sleep(FRAME_MS)
      }
      await answered(setTorque(true))
      log(`dance lesson frames ${frames.length}`)
      if (frames.length < 4) return '고개 움직임을 읽지 못해서 춤을 못 배웠어. 미안하다고 짧게 말해.'
      write(JSON.stringify(frames))
      return '방금 사용자가 손으로 움직여 준 고개 춤을 다 기억했어. 기억했다고, "춤 춰" 하면 춘다고 짧게 말해.'
    },
    async dance() {
      const frames = load()
      return frames.length > 0 && perform(frames, FRAME_MS / 1000)
    },
  }
}

// What the user's own words ask for: 'learn' (춤 가르쳐 줄게), 'dance' (춤 춰) or undefined.
export function danceRequest(text) {
  // Speech-to-text also writes 가르켜/가리켜, 댄스 and 추어.
  if (!/(춤|댄스)/.test(text)) return undefined
  if (/(가르[쳐켜치]|가리[켜키]|알려|배[워우]|따라\s*해|연습)/.test(text)) return 'learn'
  return /(춰|추어|춰\s*봐|춰\s*줘|보여)/.test(text) ? 'dance' : undefined
}

const SAME_REQUEST_MS = 20000

// learn()/dance() for the tools, and hear() for transcript fragments: the voice model often says
// it will dance without calling the tool, so the user's words start it too. quiet(ms) keeps the
// fall reactions still while the dance jolts the body.
export function createPuppetVoice({ puppet, reconnectSoon, quiet, now = () => Date.now() }) {
  let learnAt = -Infinity
  let danceAt = -Infinity
  let heard = ''
  const learn = () => {
    if (now() - learnAt < SAME_REQUEST_MS) return false
    learnAt = now()
    reconnectSoon(() => puppet.learn())
    return true
  }
  const dance = async () => {
    if (now() - danceAt < SAME_REQUEST_MS) return true
    danceAt = now()
    quiet(RECORD_MS)
    return puppet.dance()
  }
  return {
    learn,
    dance,
    hear({ role, delta }) {
      if (role === 'user') {
        if (typeof delta === 'string') heard = (heard + delta).slice(-200)
        return
      }
      const asked = heard && danceRequest(heard)
      // Whether a mention of dancing was understood; the words themselves are not logged.
      if (/(춤|댄스)/.test(heard)) globalThis.trace?.(`[openai-live] dance heard: ${asked ?? 'no request'}\n`)
      heard = ''
      if (asked === 'learn') learn()
      else if (asked === 'dance') void dance()
    },
  }
}
