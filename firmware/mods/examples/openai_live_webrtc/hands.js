// On-screen hands from the host (robot.ui.setHandAnimation): clap, thinking and
// rock-paper-scissors. Each plays for a few seconds and then the hands hide, so
// the extra redraw stays short while live audio is running.

export const HAND_ANIMATIONS = Object.freeze({
  clap: { animation: 'clap', ms: 3000 },
  thinking: { animation: 'thinking', ms: 4000 },
  rock_paper_scissors: { animation: 'rock-paper-scissors', ms: 3000 },
})

export function createHands({ play, later, cancel }) {
  let timer
  let current
  const hide = () => {
    if (timer !== undefined) cancel(timer)
    timer = undefined
    current = undefined
    play('none')
  }
  return {
    show(name) {
      const spec = Object.hasOwn(HAND_ANIMATIONS, name) ? HAND_ANIMATIONS[name] : undefined
      if (!spec) return false
      if (timer !== undefined) cancel(timer)
      current = name
      play(spec.animation)
      timer = later(() => {
        timer = undefined
        current = undefined
        play('none')
      }, spec.ms)
      return true
    },
    hide,
    current: () => current,
  }
}

// Words in Stack-chan's own answer that bring out the hands.
export const HAND_CUES = Object.freeze([
  { name: 'rock_paper_scissors', pattern: /가위\s*바위\s*보/ },
  { name: 'clap', pattern: /짝짝|박수|축하/ },
  { name: 'thinking', pattern: /음{2,}|생각해\s*볼게|고민/ },
])
