// The drawer's 대화 (start/stop) and 마이크 끄기 toggles.
export const SESSION = 'openai-live:session'
export const MUTE = 'openai-live:mute'

export function addSessionButtons({ drawer, session, korean }) {
  let changingMute = false
  drawer.addDrawerButton({
    key: SESSION,
    label: korean ? '대화' : 'OpenAI 会話',
    kind: 'toggle',
    initialState: false,
    callback: () => {
      if (session.active) void session.stop()
      else void session.start()
    },
  })
  drawer.addDrawerButton({
    key: MUTE,
    label: korean ? '마이크 끄기' : 'マイクミュート',
    kind: 'toggle',
    initialState: false,
    callback: () => {
      if (changingMute) return
      changingMute = true
      const muted = !session.active?.conversation?.muted
      void session.setMuted(muted).then((value) => {
        changingMute = false
        drawer.setDrawerButtonState(MUTE, value)
      })
    },
  })
}
