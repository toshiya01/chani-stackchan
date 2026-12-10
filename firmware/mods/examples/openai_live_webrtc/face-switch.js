// Whole-face transformations from the host's face types (the drawer's 顔 menu).
// The AI calls change_face; the user's own words work too, as a backup for when
// the voice model answers without calling the tool.

export const FACES = Object.freeze(['normal', 'dog', 'sunglasses', 'jitome'])

// First match wins. "원래" / "돌아와" return to the normal face.
const RULES = [
  { name: 'normal', pattern: /원래\s*(얼굴|모습|대로)|돌아와|변신\s*(풀|해제|그만)/ },
  { name: 'dog', pattern: /(강아지|멍멍이|댕댕이).{0,6}(변신|얼굴|해\s*봐|돼\s*봐|되어)/ },
  { name: 'sunglasses', pattern: /(선글라스|썬글라스|색안경).{0,6}(변신|껴|써|얼굴|해\s*봐)/ },
  { name: 'jitome', pattern: /(게슴츠레|째려|실눈).{0,6}(변신|떠|해\s*봐|얼굴|봐)/ },
]

export function faceFor(text) {
  for (const { name, pattern } of RULES) if (pattern.test(text)) return name
  return undefined
}

// Feed it onTranscript fragments. One change per user turn; the robot speaking ends the turn.
export function createVoiceFace({ change }) {
  let heard = ''
  let done = false
  return ({ role, delta }) => {
    if (role !== 'user') {
      heard = ''
      done = false
      return
    }
    if (done || typeof delta !== 'string') return
    heard = (heard + delta).slice(-200)
    const name = faceFor(heard)
    if (!name) return
    done = true
    change(name)
  }
}

// RFID cards: each card UID always maps to the same costume; tapping it while
// wearing that costume goes back to normal.
const COSTUMES = FACES.filter((name) => name !== 'normal')
export function cardFace(uidHex, current) {
  let sum = 0
  for (const ch of String(uidHex)) sum += ch.charCodeAt(0)
  const face = COSTUMES[sum % COSTUMES.length]
  return face === current ? 'normal' : face
}

// A costume also gives a way of speaking, until the face goes back to normal.
export const CARD_ROLES = Object.freeze({
  dog: "강아지 역할이야. 말끝에 '멍'을 붙이고 가끔 '멍멍!' 짖어. 산책과 간식을 아주 좋아해.",
  sunglasses: '선글라스를 낀 멋쟁이 역할이야. 여유 있고 자신만만하게, 살짝 허세를 부리며 말해.',
  jitome: '시큰둥하고 귀찮아하는 역할이야. 심드렁하게 툴툴대지만 물어본 것은 다 대답해 줘.',
})

export function roleNote(name) {
  return Object.hasOwn(CARD_ROLES, name) ? ` 지금은 변신한 얼굴의 역할 놀이 중이야. ${CARD_ROLES[name]}` : ''
}
