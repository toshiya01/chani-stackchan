// Voice and loudness the user picks by talking. Loudness is ten steps over the
// host's 0..2 software gain; a voice only changes with a new session.

export const VOICES = Object.freeze({
  noeul: '한국어 여성, 원래 목소리',
  marin: '밝은 여성',
  harema: '일본어 여성',
  shida: '일본어 남성',
  gleam: '영어 여성',
  meridian: '영어 남성',
  cedar: '차분한 목소리',
})
export const VOLUME_LEVELS = 10
const STEP = 2 / VOLUME_LEVELS

export const volumeFor = (level) =>
  Number.isInteger(level) && level >= 1 && level <= VOLUME_LEVELS ? Math.round(level * STEP * 10) / 10 : undefined

export const levelFor = (volume) =>
  Number.isFinite(volume) ? Math.min(VOLUME_LEVELS, Math.max(1, Math.round(volume / STEP))) : undefined

// Saved choices win over the config; anything unusable falls back to it.
export function chosen(saved, settings) {
  const voice = Object.hasOwn(VOICES, saved?.voice) ? saved.voice : settings.voice
  const volume = volumeFor(saved?.level) ?? settings.volume
  return { voice, volume }
}

// At night (the room went dark) Chani talks at half the chosen volume.
export const nightSound = (sound, night) => (night ? { ...sound, volume: sound.volume / 2 } : sound)

export function voiceNote({ voice, volume }) {
  const level = levelFor(volume)
  return (
    (level === undefined ? '' : ` 지금 음량은 ${VOLUME_LEVELS}단계 중 ${level}이야.`) +
    (Object.hasOwn(VOICES, voice) ? ` 지금 목소리는 ${voice}(${VOICES[voice]})야.` : '')
  )
}

// The user's own words, as a backup for when the voice model answers without calling the tool.
const SOUND_RULES = [
  { step: 2, pattern: /(소리|음량|볼륨|목소리).{0,8}(크게|키워|높여|올려)|더\s*크게/ },
  { step: -2, pattern: /(소리|음량|볼륨|목소리).{0,8}(작게|줄여|낮춰|내려)|더\s*작게/ },
  { voice: 'shida', pattern: /남자\s*목소리.{0,6}(바꿔|해\s*줘|해\s*봐|변경)/ },
  // Going back to the usual voice does nothing when it is already on, so this rule can be loose.
  {
    voice: 'noeul',
    pattern:
      /(여자|원래|한국|처음|예전|기존|아까)[^.?!]{0,10}목소리|목소리[^.?!]{0,10}(원래|여자|한국|처음|예전|기존|되돌|돌려|돌아)/,
  },
]

export function soundFor(text) {
  const rule = SOUND_RULES.find(({ pattern }) => pattern.test(text))
  return rule && (rule.voice ? { voice: rule.voice } : { step: rule.step })
}

// Feed it onTranscript fragments. One change per user turn; the robot speaking ends the turn.
// mention() is for the log: the user talked about the voice or loudness (never the words themselves).
export function createVoiceSound({ change, mention }) {
  let heard = ''
  let done = false
  let mentioned = false
  return ({ role, delta }) => {
    if (role !== 'user') {
      heard = ''
      done = false
      mentioned = false
      return
    }
    if (done || typeof delta !== 'string') return
    heard = (heard + delta).slice(-200)
    if (!mentioned && /목소리|소리|음량|볼륨/.test(heard)) {
      mentioned = true
      mention?.()
    }
    const wanted = soundFor(heard)
    if (!wanted) return
    done = true
    change(wanted)
  }
}
