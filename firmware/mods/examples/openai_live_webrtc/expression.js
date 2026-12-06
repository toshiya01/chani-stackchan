// Facial expressions during a conversation, built only from what the host face
// already draws: 8 emotions, emoticon effects, music notes, per-eye openness,
// mouth openness and the primary (feature) color. Each expression holds for a
// few seconds and then the face returns to neutral by itself.

const WHITE = Object.freeze([0xff, 0xff, 0xff])
const face = (emotion, extra = {}) =>
  Object.freeze({
    emotion,
    effect: extra.effect,
    eyes: Object.freeze({ left: extra.left ?? 1, right: extra.right ?? 1 }),
    mouth: extra.mouth ?? 0, // 0 = leave the mouth to the speech level
    color: extra.color ?? WHITE,
  })

export const NEUTRAL = face('NEUTRAL')
export const EXPRESSIONS = Object.freeze({
  // HAPPY alone only trims the bottom of the eye; half-open eyes make it a smile.
  happy: face('HAPPY', { effect: 'heart', left: 0.5, right: 0.5 }),
  angry: face('ANGRY', { effect: 'angry' }),
  sad: face('SAD', { effect: 'tear' }),
  sleepy: face('SLEEPY', { effect: 'sleepy' }),
  nervous: face('HOT', { effect: 'sweat' }),
  cold: face('COLD', { color: Object.freeze([0xb4, 0xdc, 0xff]) }),
  squint: face('DOUBTFUL', { left: 0.4, right: 0.4 }),
  surprised: face('NEUTRAL', { mouth: 0.8 }),
  wink: face('NEUTRAL', { left: 0 }),
  shy: face('HAPPY', { left: 0.7, right: 0.7, color: Object.freeze([0xff, 0x96, 0xb4]) }),
  singing: face('HAPPY', { effect: 'notes' }),
})

const HOLD_MS = 4000

export function createExpressions({ apply, later, cancel }) {
  let current
  let chosen = false // the AI picked the current expression; cues must not replace it
  let timer
  const reset = () => {
    if (timer !== undefined) cancel(timer)
    timer = undefined
    current = undefined
    chosen = false
  }
  const play = (name, byAI) => {
    const next = Object.hasOwn(EXPRESSIONS, name) ? EXPRESSIONS[name] : undefined
    if (!next) return false
    reset()
    current = name
    chosen = byAI
    apply(next)
    timer = later(() => {
      timer = undefined
      current = undefined
      chosen = false
      apply(NEUTRAL)
    }, HOLD_MS)
    return true
  }
  return {
    show: (name) => play(name, true),
    showCue: (name) => !chosen && play(name, false),
    clear() {
      reset()
      apply(NEUTRAL)
    },
    current: () => current,
    // Blinking would reopen a wink or squint, so it waits while one is shown.
    holdsEyes: () =>
      current !== undefined && (EXPRESSIONS[current].eyes.left < 1 || EXPRESSIONS[current].eyes.right < 1),
  }
}

// Words Stack-chan itself says (assistant transcript) that call for a face.
const CUES = [
  { name: 'happy', pattern: /헤헤|히히|하하|신나|기뻐|야호/ },
  { name: 'angry', pattern: /(^|[^가-힣])흥(?![가-힣])|칫|화나|짜증|삐졌/ },
  { name: 'sad', pattern: /으앙|흑흑|훌쩍|슬퍼|속상/ },
  { name: 'sleepy', pattern: /하암|졸려|zzz/i },
  { name: 'surprised', pattern: /헉|깜짝|우와|와아|진짜\?|정말\?/ },
  { name: 'shy', pattern: /부끄|쑥스|수줍/ },
  { name: 'wink', pattern: /메롱|비밀이야|장난이야|윙크/ },
  { name: 'squint', pattern: /흐음|수상|글쎄|의심/ },
  { name: 'singing', pattern: /랄라|룰루|♪|노래할게/ },
  { name: 'cold', pattern: /덜덜|추워|으슬/ },
  { name: 'nervous', pattern: /땀|더워|당황/ },
]

// The earliest cue in the text wins.
function firstCue(text, cues = CUES) {
  let best
  for (const { name, pattern } of cues) {
    const match = pattern.exec(text)
    if (match && (best === undefined || match.index < best.index)) best = { name, index: match.index }
  }
  return best
}

export function cueFor(text) {
  return firstCue(text)?.name
}

const CUE_GAP_MS = 1500 // closer cues are dropped so the face does not flicker

// Feed it onTranscript fragments; each new cue in Stack-chan's answer shows once.
// Other features (hands) pass their own cue table.
export function createExpressionCues({ show, now, cues = CUES }) {
  let heard = ''
  let consumed = 0
  let shownAt = -Infinity
  return ({ role, delta }) => {
    if (role === 'user') {
      heard = ''
      consumed = 0
      return
    }
    if (role !== 'assistant' || typeof delta !== 'string') return
    heard += delta
    const cue = firstCue(heard.slice(consumed), cues)
    if (!cue) {
      // Keep only a short tail so a cue split across deltas still matches.
      if (heard.length - consumed > 40) consumed = heard.length - 10
      return
    }
    consumed = heard.length
    const t = now()
    if (t - shownAt < CUE_GAP_MS) return
    shownAt = t
    show(cue.name)
  }
}
