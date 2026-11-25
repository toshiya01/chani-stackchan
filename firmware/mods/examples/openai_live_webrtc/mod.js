import Modules from 'modules'
import Net from 'net'
import { LiveSession } from 'openai-live-session'
import Timer from 'timer'

const SESSION = 'openai-live:session'
const MUTE = 'openai-live:mute'
let session

export function onContextCreated(robot) {
  // AW88298 boots at 250/256; take the last hardware step before software gain
  if (globalThis.amp) globalThis.amp.volume = 256
  if (!Modules.has('realtimeConversation') || !robot.audio.acquireExclusive || !globalThis.amp) {
    robot.ui.showBalloon('OpenAI WebRTC 対応ホストが必要です')
    return
  }
  const Conversation = Modules.importNow('realtimeConversation')
  const power = Modules.importNow('network-power')
  const levels = Modules.has('io-performance') ? Modules.importNow('io-performance') : undefined
  const drawer = robot.ui.drawer
  let changingMute = false
  let mouthTimer,
    lastMouth = 0
  function updateMouth(value) {
    if (value === lastMouth) return
    lastMouth = value
    try {
      robot.setMouthOpen?.(value, true)
    } catch {
      // A rendering failure must not prevent session cleanup.
    }
  }
  const settings = (Modules.has('mod/config') ? Modules.importNow('mod/config').openaiLive : undefined) ?? {}
  session = new LiveSession({
    Conversation,
    audio: robot.audio,
    networkReady: robot.connectivity.network?.ready,
    acquireLowLatency: () => power.acquireLowLatency(),
    amp: globalThis.amp,
    settings,
    onState(state) {
      const active = ['connecting', 'connected', 'closing'].includes(state)
      // Opt-in audio stats every 2 s (config openaiLive.diagnostics: true); read with diag_log.py
      if (settings.diagnostics && state === 'connected' && globalThis.__diagTimer === undefined) {
        globalThis.__diagTimer = Timer.repeat(() => {
          const s = session.active?.conversation?.stats
          if (s)
            trace(
              `[diag] ur=${s.underruns} or=${s.overruns} sil=${s.silenceMs} maxSil=${s.maxSilenceMs} aud=${s.audibleMs} ref=${s.referenceLevel} mic=${s.micLevel} heap=${s.freeInternalHeap} rssi=${Net.get('RSSI')}\n`,
            )
        }, 2000)
      } else if (state !== 'connected' && globalThis.__diagTimer !== undefined) {
        Timer.clear(globalThis.__diagTimer)
        globalThis.__diagTimer = undefined
      }
      if (state === 'connected' && mouthTimer === undefined && levels && robot.setMouthOpen) {
        mouthTimer = Timer.repeat(() => {
          const level = levels.levels().referenceLevel ?? 0
          updateMouth(Math.min(10, Math.round(level / 200)) / 10)
        }, 100)
      } else if (state !== 'connected') {
        if (mouthTimer !== undefined) Timer.clear(mouthTimer)
        mouthTimer = undefined
        updateMouth(0)
      }
      try {
        robot.ui.setFaceMotionEnabled?.(!active)
      } catch {
        // Optional face controls must not prevent session cleanup.
      }
      try {
        drawer.setDrawerButtonState(SESSION, active)
        drawer.setDrawerButtonState(MUTE, false)
        // Sakura: state balloon removed (covers face)
      } catch {
        // Display failures must not prevent native audio/radio cleanup.
      }
      // Never log credentials, server error bodies, SDP or transcripts.
      trace(`[openai-live] ${state}\n`)
    },
  })
  // Sakura: tap the head touch panel to start/stop the session
  // host exposes the head panel as robot.touchPanel (see default-behavior/on-context-created.ts)
  const touchPanel = robot.touchPanel ?? robot.input?.touchPanel
  trace(`[openai-live] head touch ${touchPanel ? 'ready' : 'missing'}\n`)
  const onHeadTap = (event) => {
    if (event.gesture !== 'release' || !event.tap) return
    if (session.active) void session.stop()
    else void session.start()
  }
  if (touchPanel?.subscribe) touchPanel.subscribe(onHeadTap)
  else if (touchPanel) touchPanel.onEvent = onHeadTap
  drawer.addDrawerButton({
    key: SESSION,
    label: 'OpenAI 会話',
    kind: 'toggle',
    initialState: false,
    callback: () => {
      if (session.active) void session.stop()
      else void session.start()
    },
  })
  drawer.addDrawerButton({
    key: MUTE,
    label: 'マイクミュート',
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

export function onClose() {
  return session?.stop()
}
