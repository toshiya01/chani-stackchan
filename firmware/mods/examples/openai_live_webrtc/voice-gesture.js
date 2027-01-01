// Moves the head straight from the user's own words, so a request like "왼쪽 봐"
// works even when the voice model answers without delegating to the move_head tool.
// Transcript text stays on the device and is never logged.

// First match wins; directions need a looking/turning verb nearby so a sentence that
// merely mentions a side ("왼쪽 다리가 아파") does not move the head.
const RULES = [
  { name: 'rest', pattern: /고개.{0,6}(내려|원래|그만|풀어|편하게)|원래\s*자세|자세\s*풀어/ },
  {
    name: 'look_up_max',
    pattern:
      /(최대한|끝까지|제일|가장|최고로|높이).{0,8}(위|들어|올려)|고개.{0,6}(최대한|끝까지|제일|가장|최고로|높이|높게).{0,8}(들어|들고|올려|올리고)|높[이게]\s*(들어|들고)/,
  },
  { name: 'shake', pattern: /도리\s*도리|절레|고개\s*(를)?\s*(좀\s*)?(저|흔들)/ },
  { name: 'nod', pattern: /끄덕/ },
  { name: 'look_left', pattern: /왼쪽.{0,6}(봐|보|돌|쳐다)/ },
  { name: 'look_right', pattern: /오른쪽.{0,6}(봐|보|돌|쳐다)/ },
  // 위 must not be part of 가위/바위 (가위바위보 is a game, not "look up").
  {
    name: 'look_up',
    pattern:
      /(?<![가바]\s?)(위|하늘)(?!\s?바위).{0,6}(봐|보|올려|들어|쳐다)|고개(를)?\s*((좀|계속|그대로|쭉|위로)\s*)*(들어|들고|올려|올리고)/,
  },
  { name: 'look_down', pattern: /(아래|밑).{0,4}(봐|보|내려|숙여|쳐다)/ },
  { name: 'nod', pattern: /고개\s*(좀)?\s*움직/ },
]

// "계속 고개 들고 있어": stay there instead of coming back.
export const holdFor = (text) => /계속|그대로|쭉|있어/.test(text)

export function gestureFor(text) {
  for (const { name, pattern } of RULES) if (pattern.test(text)) return name
  return undefined
}

const TURN_GAP_MS = 3000

// Feed it onTranscript fragments. One gesture per user turn; the robot speaking or a silence ends the turn.
export function createVoiceGesture({ play, keep = () => {}, now = Date.now }) {
  let heard = ''
  let played = false
  let kept = false
  let heardAt = 0
  const endTurn = () => {
    heard = ''
    played = false
    kept = false
  }
  return ({ role, delta }) => {
    if (role !== 'user') {
      endTurn()
      return
    }
    if (typeof delta !== 'string') return
    // The robot does not always answer; without this the next request was ignored.
    if (now() - heardAt > TURN_GAP_MS) endTurn()
    heardAt = now()
    heard = (heard + delta).slice(-200)
    if (played) {
      // The words arrive in pieces: "계속" can come after the gesture already started.
      if (!kept && holdFor(heard)) {
        kept = true
        keep(played)
      }
      return
    }
    const name = gestureFor(heard)
    if (!name) return
    played = name
    kept = holdFor(heard)
    play(name, kept)
  }
}
