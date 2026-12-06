// Moves the head straight from the user's own words, so a request like "왼쪽 봐"
// works even when the voice model answers without delegating to the move_head tool.
// Transcript text stays on the device and is never logged.

// First match wins; directions need a looking/turning verb nearby so a sentence that
// merely mentions a side ("왼쪽 다리가 아파") does not move the head.
const RULES = [
  { name: 'shake', pattern: /도리도리|절레|고개\s*(를)?\s*(저|흔들)/ },
  { name: 'nod', pattern: /끄덕/ },
  { name: 'look_left', pattern: /왼쪽.{0,6}(봐|보|돌|쳐다)/ },
  { name: 'look_right', pattern: /오른쪽.{0,6}(봐|보|돌|쳐다)/ },
  // 위 must not be part of 가위/바위 (가위바위보 is a game, not "look up").
  { name: 'look_up', pattern: /(?<![가바]\s?)(위|하늘)(?!\s?바위).{0,4}(봐|보|올려|쳐다)/ },
  { name: 'look_down', pattern: /(아래|밑).{0,4}(봐|보|내려|숙여|쳐다)/ },
  { name: 'nod', pattern: /고개\s*(좀)?\s*움직/ },
]

export function gestureFor(text) {
  for (const { name, pattern } of RULES) if (pattern.test(text)) return name
  return undefined
}

// Feed it onTranscript fragments. One gesture per user turn; the robot speaking ends the turn.
export function createVoiceGesture({ play }) {
  let heard = ''
  let played = false
  return ({ role, delta }) => {
    if (role !== 'user') {
      heard = ''
      played = false
      return
    }
    if (played || typeof delta !== 'string') return
    heard = (heard + delta).slice(-200)
    const name = gestureFor(heard)
    if (!name) return
    played = true
    play(name)
  }
}
