import { Emoticon } from 'effects/emoticon'
import { MusicNotes } from 'effects/music-notes'
import { Emotion } from 'face-state'
import Modules from 'modules'
import Net from 'net'
import { batteryNote, createBatteryWatch } from 'openai-live-battery'
import { createCalendar } from 'openai-live-calendar'
import {
  applyConfiguredLanguage,
  createCameraLook,
  createFace,
  createHearers,
  startFriends,
  startImuReactions,
  startNightMode,
  startPetting,
  startProximity,
  startPuppet,
  startScreenSaver,
  withSdSettings,
} from 'openai-live-device-senses'
import { addSessionButtons, MUTE, SESSION } from 'openai-live-drawer-buttons'
import { createExpressionCues, createExpressions, EXPRESSIONS } from 'openai-live-expression'
import { CARD_ROLES, cardFace, createVoiceFace, FACES, roleNote } from 'openai-live-face-switch'
import { createFaceTouch, STATUS_BAR_HEIGHT } from 'openai-live-face-touch'
import { createHands, HAND_CUES } from 'openai-live-hands'
import { createHeadTap } from 'openai-live-head-tap'
import { fetchJson } from 'openai-live-https-json'
import { createLedRing } from 'openai-live-led-ring'
import { startNotifyServer } from 'openai-live-mcp-notify'
import { createMemory, memoryNote } from 'openai-live-memory'
import { createConversationMotion } from 'openai-live-motion'
import { diaryNote, startPhotoDiary } from 'openai-live-photo-diary'
import { startRadio } from 'openai-live-radio'
import { createReconnect } from 'openai-live-reconnect'
import { createRoutines, createSpeakUp } from 'openai-live-routines'
import { LiveSession } from 'openai-live-session'
import { startSongs } from 'openai-live-songs'
import { withTime } from 'openai-live-time-note'
import { createTimers, createVoiceTimer } from 'openai-live-timers'
import { createTodos, todoNote } from 'openai-live-todos'
import { createTools } from 'openai-live-tools'
import { startVisitor } from 'openai-live-visitor'
import { createVoiceGesture } from 'openai-live-voice-gesture'
import {
  chosen,
  createVoiceSound,
  levelFor,
  nightSound,
  VOICES,
  VOLUME_LEVELS,
  voiceNote,
  volumeFor,
} from 'openai-live-voice-settings'
import { createWeather, weatherCity } from 'openai-live-weather'
import { Content } from 'piu/MC'
import Timer from 'timer'

const MOTION_INTERVAL_MS = 300
const LED_INTERVAL_MS = 200
const PETTING_PAUSE_MS = 4000
const BLINK_MIN_MS = 3000
const BLINK_JITTER_MS = 3000
const BLINK_CLOSED_MS = 120
const HEAD_LED = 'head'
let session

const WEATHER_FIRST_MS = 15000
// A session Chani opened to say something closes when nobody answers within this.
const SPEAK_UP_LISTEN_MS = 45000
const RECONNECT_MS = 3000
const CALENDAR_SAVE_MS = 2000
// A read that missed something is not tried again at every head tap: each try held the conversation back ~20 s.
const CALENDAR_RETRY_MS = 5 * 60 * 1000
const CALENDAR_FRESH_MS = 40 * 60 * 1000 // the idle refresh runs every 30 min; a read is a dozen requests (~20 s)
const WEATHER_EVERY_MS = 30 * 60 * 1000
const BATTERY_EVERY_MS = 60 * 1000
const RFID_POLL_MS = 1000
const CARD_LOOK_DELAYS_MS = [300, 700, 1000] // after a head press in a session
const CARD_TAP_MS = 3000 // a head tap this soon after a card is the card being placed
const FACE_WORDS = { dog: '강아지', sunglasses: '선글라스 쓴 얼굴', jitome: '게슴츠레한 눈' }

export function onContextCreated(robot, options) {
  // A MOD's onContextCreated replaces the host default; run it first so its drawer and reactions keep working.
  const config = (Modules.has('mod/config') ? Modules.importNow('mod/config').openaiLive : undefined) ?? {}
  try {
    if (config.defaultBehavior !== false && Modules.has('app-default-behavior'))
      Modules.importNow('app-default-behavior').onContextCreated?.(robot, options)
  } catch (error) {
    trace(`[openai-live] default behavior failed: ${error?.message ?? error}\n`)
  }
  // Face idle motion (breathing, gaze drift, auto blink) stays off: standby holds the base face,
  // and during a session its 30 fps redraw starved live audio on the shared PSRAM bus.
  try {
    robot.ui.setFaceMotionEnabled?.(false)
  } catch {
    // Optional face controls must not stop the conversation from starting.
  }
  // AW88298 boots at 250/256; take the last hardware step before software gain
  if (globalThis.amp) globalThis.amp.volume = 256
  const conversationModule = config.provider === 'gemini' ? 'geminiLive' : 'realtimeConversation'
  if (!Modules.has(conversationModule) || !robot.audio.acquireExclusive || !globalThis.amp) {
    robot.ui.showBalloon('OpenAI WebRTC 対応ホストが必要です')
    return
  }
  const Conversation = Modules.importNow(conversationModule)
  const power = Modules.importNow('network-power')
  const levels = Modules.has('io-performance') ? Modules.importNow('io-performance') : undefined
  const drawer = robot.ui.drawer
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
  const settings = withSdSettings(config)
  // Screen saver: dark after sleepAfterMinutes (default 5, 0 = never) with nothing happening.
  const wake = startScreenSaver({ settings })
  const motion =
    settings.motion === false || !robot.setPose
      ? undefined
      : createConversationMotion({
          move: (rotation, seconds) => robot.setPose({ position: { ...robot.pose.body.position }, rotation }, seconds),
          setTorque: (value) => robot.setTorque(value),
          now: () => Date.now(),
          sleep: (ms) => new Promise((resolve) => Timer.set(resolve, ms)),
          log: trace,
        })
  // Expressions: the AI's set_expression tool plus cues in Stack-chan's own words.
  const SCREEN_WIDTH = 320 // CoreS3 landscape
  let expressionEffects = []
  let expressionMouth = 0
  function applyFace(face) {
    try {
      robot.setEmotion(Emotion[face.emotion])
      // shortcut: this CoreS3 panel shows red and blue swapped (pink came out light blue),
      // so swap them here; fix the display color order in the host instead if it gets one.
      const [r, g, b] = face.color
      robot.setColor('primary', b, g, r)
      for (const effect of expressionEffects) robot.ui.removeEffect(effect)
      expressionEffects =
        face.effect === 'notes'
          ? [new MusicNotes({})]
          : face.effect === 'heart'
            ? // The host draws one heart in the top-left corner; mirror it so the face stays symmetric.
              [
                new Emoticon({ key: 'heart', name: 'expression-left' }),
                new Emoticon({ key: 'heart', name: 'expression-right', left: SCREEN_WIDTH - 12 - 40 }),
              ]
            : face.effect
              ? [new Emoticon({ key: face.effect, name: 'expression' })]
              : []
      for (const effect of expressionEffects) robot.ui.addEffect(effect)
      robot.setEyeOpen('left', face.eyes.left)
      robot.setEyeOpen('right', face.eyes.right)
      expressionMouth = face.mouth
    } catch {
      // A rendering failure must not break the conversation.
    }
  }
  const expressions =
    settings.expressions === false || !robot.setEmotion
      ? undefined
      : createExpressions({
          apply: applyFace,
          later: (fn, ms) => Timer.set(fn, ms),
          cancel: (timer) => Timer.clear(timer),
        })
  // Face touch: eye → squint, cheek → shy, mouth → surprised, else happy; three pokes → angry (faceTouch:false: off).
  if (expressions && settings.faceTouch !== false) {
    const onFaceTouch = createFaceTouch({
      show: (name, region) => {
        if (expressions.show(name)) trace(`[openai-live] touch ${region} ${name}\n`)
      },
      now: () => Date.now(),
    })
    const TouchLayer = Content.template(() => ({
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      active: true,
      Behavior: class extends Behavior {
        onTouchEnded(content, _id, x, y) {
          wake()
          // Only the top strip keeps the host reaction (status bar and menu); elsewhere only the face reacts.
          if (y < STATUS_BAR_HEIGHT) content.bubble('onFaceTouch')
          else onFaceTouch(x, y)
        }
      },
    }))
    try {
      robot.ui.addEffect(new TouchLayer({}), 'openai-live-face-touch')
    } catch (error) {
      trace(`[openai-live] face touch unavailable: ${error?.message ?? error}\n`)
    }
  }
  const onExpressionCue =
    expressions &&
    createExpressionCues({
      show: (name) => {
        if (expressions.showCue(name)) trace(`[openai-live] face ${name}\n`)
      },
      now: () => Date.now(),
    })
  // On-screen hands (clap, thinking, rock-paper-scissors); openaiLive.hands:false turns them off.
  const hands =
    settings.hands === false || !robot.ui?.setHandAnimation
      ? undefined
      : createHands({
          play: (animation) => {
            try {
              robot.ui.setHandAnimation(animation)
            } catch (error) {
              // A rendering failure must not break the conversation.
              trace(`[openai-live] hands ${animation} error: ${error?.message ?? error}\n`)
            }
          },
          later: (fn, ms) => Timer.set(fn, ms),
          cancel: (timer) => Timer.clear(timer),
        })
  const onHandCue =
    hands &&
    createExpressionCues({
      show: (name) => {
        if (hands.current() === undefined && hands.show(name)) trace(`[openai-live] hands ${name}\n`)
      },
      now: () => Date.now(),
      cues: HAND_CUES,
    })
  // Whole-face transformations from the host face types; openaiLive.faceSwitch:false turns them off.
  let faceName = 'normal'
  function changeFace(name) {
    if (!FACES.includes(name)) return false
    if (name === faceName) return true
    try {
      const face = createFace(name)
      if (!face) return false
      robot.ui.setFace(face)
      faceName = name
      return true
    } catch (error) {
      trace(`[openai-live] face ${name} error: ${error?.message ?? error}\n`)
      return false
    }
  }
  const faceSwitch = settings.faceSwitch !== false && robot.ui?.setFace !== undefined
  const onVoiceFace =
    faceSwitch &&
    createVoiceFace({
      change: (name) => trace(`[openai-live] voice face ${name} ${changeFace(name) ? 'ok' : 'failed'}\n`),
    })
  // Timers and alarms: surprised face, clapping hands, yellow LED, and beeps when idle.
  const timers = createTimers({
    later: (fn, ms) => Timer.set(fn, ms),
    cancel: (timer) => Timer.clear(timer),
    now: () => Date.now(),
    ring: (label) => {
      expressions?.show('surprised')
      hands?.show('clap')
      flashLed(80, 60, 0, 10000)
      // The speaker belongs to the live session while one runs, so Stack-chan says it instead.
      const text = `방금 사용자가 맞춰 둔 타이머${label ? `(${label})` : ''}가 울렸어. 지금 바로 사용자에게 시간이 됐다고 짧고 반갑게 말해.`
      void (async () => {
        // Idle: beep first (the speaker is free), then open a session to say it.
        if (!session?.active && robot.audio?.tone) {
          for (let i = 0; i < 3; i++) {
            await robot.audio.tone(880, 200).catch(() => {})
            await new Promise((resolve) => Timer.set(resolve, 150))
          }
        }
        trace(`[openai-live] timer ring${(await speakUp?.(text)) ? ' said' : ''}\n`)
      })()
    },
  })
  // Daily reminders, kept in the device preferences when the host offers them.
  const Preference = Modules.has('preference') ? Modules.importNow('preference') : undefined
  applyConfiguredLanguage(Preference)
  let speakUp
  let refreshOnline
  // A flash write can stall the live audio, so saves wait until no conversation is running.
  let pendingPrefs = {}
  const flushPrefs = () => {
    const writes = Object.entries(pendingPrefs)
    pendingPrefs = {}
    for (const [key, value] of writes) {
      const began = Date.now()
      try {
        Preference?.set('openaiLive', key, value)
        trace(`[openai-live] ${key} saved ${Date.now() - began}ms\n`)
      } catch (error) {
        trace(`[openai-live] ${key} save failed: ${error?.message ?? error}\n`)
      }
    }
  }
  const savePref = (key, value) => {
    pendingPrefs = { ...pendingPrefs, [key]: value }
    if (!session?.active) flushPrefs()
  }
  const readPref = (key) => {
    try {
      return Preference?.get('openaiLive', key)
    } catch {
      return undefined
    }
  }
  // What the user asked to remember and what the model kept on its own; the words themselves never go to the log.
  const pref = (key) => ({ read: () => String(readPref(key) ?? ''), write: (text) => savePref(key, text) })
  const memory = createMemory(pref('memory'))
  trace(`[openai-live] memories ${memory.list().length}\n`)
  const todos = createTodos(pref('todos'))
  trace(`[openai-live] todos ${todos.list().length}\n`)
  // Google Calendar, only when the local manifest holds the OAuth client and refresh token.
  const calendar = settings.googleCalendar?.refreshToken
    ? createCalendar({
        request: fetchJson,
        config: settings.googleCalendar,
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => Timer.set(resolve, ms)),
        log: trace,
      })
    : undefined
  // Voice and loudness picked by talking; they win over the config.
  let picked = { voice: readPref('voice'), level: readPref('level') }
  let night = false
  const sound = () => nightSound(chosen(picked, settings), night && settings.nightQuiet !== false)
  const setLevel = (level) => {
    const volume = volumeFor(level)
    if (volume === undefined) return false
    picked = { ...picked, level }
    savePref('level', level)
    try {
      session.active?.conversation?.setVolume(volume)
    } catch {
      // The next session still starts at the new level.
    }
    trace(`[openai-live] volume ${level}\n`)
    return true
  }
  const reconnect = createReconnect({
    session: { stop: () => session.stop(), start: () => session.start(), say: (t) => session.say(t) },
    calendar,
    later: (fn, ms) => Timer.set(fn, ms),
    cancel: (timer) => Timer.clear(timer),
    ms: RECONNECT_MS,
  })
  const reconnectSoon = reconnect.soon
  const look = createCameraLook({ robot, settings, request: fetchJson })
  const { diary, photos } = startPhotoDiary({
    look,
    sdCard: Modules.has('stackchan-sdcard') ? Modules.importNow('stackchan-sdcard') : undefined,
    reconnectSoon,
    ...pref('photos'),
  })
  // Radio after the answer: the conversation closes, then the music starts at the spoken volume.
  const { radio, listenToRadio } = startRadio({
    robot,
    settings,
    stopSession: () => session.stop(),
    volume: () => sound().volume,
    later: (fn, ms) => Timer.set(fn, ms),
    ms: RECONNECT_MS,
  })
  const setVoice = (voice) => {
    if (!Object.hasOwn(VOICES, voice) || voice === sound().voice) return false
    picked = { ...picked, voice }
    savePref('voice', voice)
    trace(`[openai-live] voice ${voice}\n`)
    reconnectSoon()
    return true
  }
  // When the head or the sound last moved by the user's words (head moves jolt the body and read as falls).
  const moments = {
    spokenLevelAt: -Infinity,
    spokenVoiceAt: -Infinity,
    voiceGestureAt: -Infinity,
    headMovedAt: -Infinity,
  }
  const onVoiceSound = createVoiceSound({
    mention: () => trace('[openai-live] sound mentioned\n'),
    change: ({ step, voice }) => {
      if (voice) {
        moments.spokenVoiceAt = Date.now()
        return setVoice(voice)
      }
      moments.spokenLevelAt = Date.now()
      return setLevel(Math.min(VOLUME_LEVELS, Math.max(1, (levelFor(sound().volume) ?? 6) + step)))
    },
  })
  const routines = createRoutines({
    ...pref('daily'),
    later: (fn, ms) => Timer.set(fn, ms),
    cancel: (timer) => Timer.clear(timer),
    now: () => new Date(),
    fire: (message) => {
      expressions?.show('happy')
      flashLed(0, 60, 80, 5000)
      void speakUp?.(
        `매일 알림 시간이 됐어. 내용: "${message}". 지금 바로 사용자에게 이 내용을 짧고 다정하게 먼저 말해.`,
      ).then((said) => trace(`[openai-live] daily fired${said ? ' said' : ''}\n`))
    },
  })
  trace(`[openai-live] daily reminders ${routines.list().length}${Preference ? '' : ' (not saved: no preference)'}\n`)
  const onVoiceTimer = createVoiceTimer({
    add: (seconds) => trace(`[openai-live] voice timer ${seconds}s ${timers.add(seconds) ? 'ok' : 'failed'}\n`),
  })
  const songs = startSongs({ robot, sound, reconnectSoon })
  const puppet = startPuppet({ robot, motion, moments, reconnectSoon, ...pref('dance') })
  const hearRequests = createHearers([songs, photos, puppet])
  // The AI moves the head itself instead of only saying it did.
  const tools = createTools({
    motion,
    expressions,
    hands,
    faceSwitch,
    changeFace,
    setLevel,
    setVoice,
    sound,
    memory,
    todos,
    calendar,
    look,
    photos,
    puppet,
    songs,
    listenToRadio,
    reconnectSoon,
    timers,
    routines,
    moments,
  })
  // Backup for when the voice model answers without calling move_head.
  const onVoiceGesture =
    motion &&
    createVoiceGesture({
      play: (name, hold) => {
        moments.voiceGestureAt = Date.now()
        moments.headMovedAt = moments.voiceGestureAt
        const moving = name === 'rest' ? motion.release() : motion.gesture(name, { hold })
        void moving.then((moved) =>
          trace(`[openai-live] voice ${name}${hold ? ' hold' : ''} ${moved ? 'ok' : 'failed'}\n`),
        )
      },
      keep: (name) => {
        if (name === 'rest') return
        // Still moving: stay at the end. Already back: go there again and stay.
        const kept = motion.keep() ? Promise.resolve(true) : motion.gesture(name, { hold: true })
        void kept.then((ok) => trace(`[openai-live] voice ${name} keep ${ok ? 'ok' : 'failed'}\n`))
      },
    })
  const onTranscript = (fragment) => {
    onVoiceGesture?.(fragment)
    onExpressionCue?.(fragment)
    onHandCue?.(fragment)
    if (onVoiceFace) onVoiceFace(fragment)
    onVoiceTimer(fragment)
    onVoiceSound(fragment)
    hearRequests(fragment)
    if (fragment.role === 'user') speakUp?.heard()
  }
  let motionTimer, blinkTimer, ledTimer
  // Head ring color follows the expression, brightness follows the voice; openaiLive.ledRing:false turns it off.
  const ledRing =
    settings.ledRing === false || !robot.lighting
      ? undefined
      : createLedRing({
          on: (r, g, b) => robot.lighting.lightOn(HEAD_LED, r, g, b),
          rainbow: () => robot.lighting.lightRainbow(HEAD_LED),
        })
  function setEyes(value) {
    try {
      robot.setEyeOpen('left', value)
      robot.setEyeOpen('right', value)
    } catch {
      // A rendering failure must not prevent session cleanup.
    }
  }
  // Blink the head ring, then hand it back to the session ring (or turn it off when idle).
  function flashLed(r, g, b, ms = 3000) {
    try {
      robot.lighting?.lightBlink(HEAD_LED, r, g, b, 300)
      Timer.set(() => {
        if (ledTimer !== undefined) ledRing?.reset()
        else robot.lighting?.lightOff(HEAD_LED)
      }, ms)
    } catch {
      // LED failures must not break the reaction.
    }
  }
  // Body senses (shake, fall, lift, tap, room light), wired in device-senses.js.
  const senses = {
    robot,
    settings,
    expressions,
    flashLed,
    setEyes,
    motion,
    moments,
    say: (text) => session?.say(text),
    idle: () => !session?.active,
    wake,
    setNight: (on) => {
      night = on
    },
  }
  if (expressions && robot.imu && settings.imuReaction !== false) startImuReactions(senses)
  void startFriends(senses)
  // Weather, fetched only while no session runs (TLS memory); openaiLive.weather:false turns it off.
  const weather =
    settings.weather === false
      ? undefined
      : createWeather({ fetchJson, now: () => Date.now(), city: weatherCity(settings.weatherCity), log: trace })
  // One request at a time, and none while a conversation is on.
  refreshOnline = async () => {
    if (session?.active || reconnect.busy()) return
    await weather?.refresh()
    if (!session?.active && !reconnect.busy()) await calendar?.refresh()
  }
  if (weather || calendar)
    Timer.set(() => {
      void refreshOnline()
      Timer.repeat(() => void refreshOnline(), WEATHER_EVERY_MS)
    }, WEATHER_FIRST_MS)
  // Low battery: sleepy face and red LED; Stack-chan asks for a charge (or beeps low when idle).
  const readBattery = Modules.has('battery-status') ? Modules.importNow('battery-status') : undefined
  const battery =
    typeof readBattery === 'function' &&
    createBatteryWatch({
      read: () => {
        try {
          return readBattery()
        } catch {
          return undefined
        }
      },
      alert: (level) => {
        expressions?.show('sleepy')
        flashLed(80, 0, 0, 8000)
        const said = session?.say(
          `배터리가 ${level}%밖에 안 남았어. 졸린 목소리로 충전해 달라고 사용자에게 짧게 부탁해.`,
        )
        trace(`[openai-live] battery low ${level}%${said ? ' said' : ''}\n`)
        if (!session?.active && robot.audio?.tone)
          void robot.audio
            .tone(330, 400)
            .then(() => robot.audio.tone(262, 600))
            .catch(() => {})
      },
    })
  if (battery) {
    battery.check()
    trace(`[openai-live] battery ${battery.level() ?? '-'}%\n`)
    Timer.repeat(() => battery.check(), BATTERY_EVERY_MS)
  }
  // RFID cards put on a costume; the same card takes it off (rfid:false turns it off). A sample is synchronous
  // I2C that stutters live audio, so it polls only while idle and, in a session, when the head is touched.
  const RFID = globalThis.device?.sensor?.RFID
  let readCard // samples once; true when a card was just placed or removed
  let cardAt = -Infinity
  if (faceSwitch && RFID && settings.rfid !== false) {
    try {
      const reader = new RFID()
      reader.configure({ antenna: true })
      readCard = () => {
        try {
          const card = reader.sample()
          if (!card) return false
          cardAt = Date.now() // placing or removing a card both touch the head
          if (!card.present) return true
          const name = cardFace(card.uidHex, faceName)
          const changed = changeFace(name)
          trace(`[openai-live] card face ${name} ${changed ? 'ok' : 'failed'}\n`)
          if (!changed) return true
          flashLed(0, 80, 0, 2000)
          robot.audio?.tone && !session?.active && void robot.audio.tone(1320, 120).catch(() => {})
          session?.say(
            name === 'normal'
              ? '사용자가 카드를 대서 원래 얼굴로 돌아왔어. 역할 놀이는 끝났으니 원래 말투로 짧게 반응해.'
              : `사용자가 카드를 대서 ${FACE_WORDS[name]}(으)로 변신했어. 지금부터 ${CARD_ROLES[name]} 그 역할로 짧게 반응해.`,
          )
          return true
        } catch (error) {
          trace(`[openai-live] card error: ${error?.message ?? error}\n`)
          return false
        }
      }
      Timer.repeat(() => {
        if (!session?.active) readCard()
      }, RFID_POLL_MS)
      trace('[openai-live] rfid ready\n')
    } catch (error) {
      trace(`[openai-live] rfid start failed: ${error?.message ?? error}\n`)
    }
  }
  // Front proximity sensor: Stack-chan perks up when a hand or face comes close; proximity:false turns it off.
  const nightWatch = startNightMode(senses)
  // Something close → one photo → greet if a person is there (visitorPhoto: true turns it on).
  const visitor = startVisitor({
    settings,
    look,
    greet: () => speakUp?.('누가 가까이 왔어. 반갑게 짧게 인사해.'),
    ready: () => !session?.active && !reconnect.busy() && !radio?.playing(),
  })
  startProximity({
    settings,
    busy: () => !!session?.active,
    onLight: (lux) => nightWatch?.(lux),
    react: () => {
      wake()
      expressions?.show('happy')
      flashLed(60, 30, 90, 3000)
      // Two rising notes, like "oh, hi".
      if (robot.audio?.tone)
        void robot.audio
          .tone(1319, 110)
          .then(() => robot.audio.tone(1760, 160))
          .catch(() => {})
      void visitor?.().then((seen) => seen && trace('[openai-live] visitor greeted\n'))
    },
  })
  session = new LiveSession({
    Conversation,
    audio: robot.audio,
    networkReady: robot.connectivity.network?.ready,
    // A missing or old calendar read is redone before live audio (a session right after boot knew no events).
    beforeConnect: async () => {
      await weather?.settled()
      await calendar?.settled()
      if (calendar && calendar.age() > CALENDAR_FRESH_MS && calendar.tried() > CALENDAR_RETRY_MS)
        await calendar.refresh()
    },
    acquireLowLatency: () => power.acquireLowLatency(),
    amp: globalThis.amp,
    // The current local time goes into the instructions at each session start.
    settings: withTime(
      Object.create(settings, { voice: { get: () => sound().voice }, volume: { get: () => sound().volume } }),
      undefined,
      () =>
        `${weather?.note() ?? ''}${battery ? batteryNote(battery.level()) : ''}${roleNote(faceName)}${voiceNote(sound())}${memoryNote(memory.list())}${diaryNote(diary.list())}${todoNote(todos.list())}${calendar?.note() ?? ''}`,
    ),
    tools,
    onTranscript,
    log: trace,
    onState(state) {
      wake()
      const active = ['connecting', 'connected', 'closing'].includes(state)
      if (!active) flushPrefs()
      // Events asked for during the conversation go to the calendar now.
      if (!active && !reconnect.busy() && calendar?.pending()) Timer.set(() => void refreshOnline?.(), CALENDAR_SAVE_MS)
      // Opt-in audio stats every 2 s (config openaiLive.diagnostics: true); read with diag_log.py
      if (settings.diagnostics && state === 'connected' && globalThis.__diagTimer === undefined) {
        globalThis.__diagTimer = Timer.repeat(() => {
          const s = session.active?.conversation?.stats
          if (s)
            trace(
              `[diag] ur=${s.underruns} or=${s.overruns} sil=${s.silenceMs} maxSil=${s.maxSilenceMs} aud=${s.audibleMs} ref=${s.referenceLevel} mic=${s.micLevel} heap=${s.freeInternalHeap} rssi=${Net.get('RSSI')} mc=${s.micChunks ?? '-'} md=${s.micDrops ?? '-'} ps=${power.getWiFiPowerSaveMode?.() ?? '-'} am=${s.audioMessages ?? '-'} rx=${s.rxSamples ?? '-'} pf=${s.prefillMs ?? '-'} rb=${s.rxBytes ?? '-'} rf=${s.rxFrames ?? '-'} hmax=${s.handleMaxUs ?? '-'} gmax=${s.midFrameGapMaxMs ?? '-'}\n`,
            )
        }, 2000)
      } else if (state !== 'connected' && globalThis.__diagTimer !== undefined) {
        Timer.clear(globalThis.__diagTimer)
        globalThis.__diagTimer = undefined
      }
      // Redrawing the mouth during playback competes with Wi-Fi for memory/CPU; openaiLive.mouth:false turns it off.
      if (
        settings.mouth !== false &&
        state === 'connected' &&
        mouthTimer === undefined &&
        levels &&
        robot.setMouthOpen
      ) {
        mouthTimer = Timer.repeat(() => {
          const level = levels.levels().referenceLevel ?? 0
          updateMouth(Math.max(expressionMouth, Math.min(10, Math.round(level / 200)) / 10))
        }, 100)
      } else if (state !== 'connected') {
        if (mouthTimer !== undefined) Timer.clear(mouthTimer)
        mouthTimer = undefined
        updateMouth(0)
      }
      if (state === 'connected' && blinkTimer === undefined && robot.setEyeOpen) {
        const blink = () => {
          if (!expressions?.holdsEyes()) {
            setEyes(0)
            Timer.set(() => {
              if (!expressions?.holdsEyes()) setEyes(1)
            }, BLINK_CLOSED_MS)
          }
          blinkTimer = Timer.set(blink, BLINK_MIN_MS + Math.random() * BLINK_JITTER_MS)
        }
        blinkTimer = Timer.set(blink, BLINK_MIN_MS)
      } else if (state !== 'connected' && blinkTimer !== undefined) {
        Timer.clear(blinkTimer)
        blinkTimer = undefined
        expressions?.clear()
        hands?.hide()
        if (faceSwitch) changeFace('normal')
        setEyes(1)
      }
      if (state === 'connected' && ledRing && ledTimer === undefined) {
        ledRing.reset()
        ledTimer = Timer.repeat(() => {
          try {
            ledRing.update({ expression: expressions?.current(), referenceLevel: levels?.levels().referenceLevel ?? 0 })
          } catch {
            // An LED write failure must not break the conversation.
          }
        }, LED_INTERVAL_MS)
      } else if (state !== 'connected' && ledTimer !== undefined) {
        Timer.clear(ledTimer)
        ledTimer = undefined
      }
      if (state === 'connected' && motion && motionTimer === undefined) {
        motionTimer = Timer.repeat(() => {
          const audio = levels?.levels() ?? {}
          const micLevel = session.active?.conversation?.stats?.micLevel ?? 0
          void motion.tick({ ...audio, micLevel })
        }, MOTION_INTERVAL_MS)
      } else if (state !== 'connected' && motionTimer !== undefined) {
        Timer.clear(motionTimer)
        motionTimer = undefined
        void motion.stop()
      }
      try {
        drawer.setDrawerButtonState(SESSION, active)
        drawer.setDrawerButtonState(MUTE, false)
        // Sakura: state balloon removed (covers face); the head LED ring shows state instead
        const light = robot.lighting
        if (state === 'connecting') light?.lightBlink(HEAD_LED, 0, 0, 32, 300)
        else if (state === 'connected' && !ledRing) light?.lightOn(HEAD_LED, 0, 12, 0)
        else light?.lightOff(HEAD_LED)
      } catch {
        // Display failures must not prevent native audio/radio cleanup.
      }
      // Never log credentials, server error bodies, SDP or transcripts.
      trace(`[openai-live] ${state}\n`)
    },
  })
  speakUp = createSpeakUp({
    session,
    later: (fn, ms) => Timer.set(fn, ms),
    now: () => Date.now(),
    listenMs: SPEAK_UP_LISTEN_MS,
  })
  // Notes from the user's computer over MCP (only with mcpToken in chani.json).
  startNotifyServer({
    Modules,
    settings,
    speak: (text) => speakUp(text),
    show: (name) => expressions?.show(name),
    expressions: Object.keys(EXPRESSIONS),
    log: trace,
  })
  // Tap the head touch panel (robot.touchPanel) to start/stop the session.
  const touchPanel = robot.touchPanel ?? robot.input?.touchPanel
  trace(`[openai-live] head touch ${touchPanel ? 'ready' : 'missing'}\n`)
  const onHeadTap = createHeadTap({
    onTap: () => {
      // Putting a card on the head also touches it: that is a card, not a tap.
      if (Date.now() - cardAt < CARD_TAP_MS || readCard?.()) return
      if (session.active) void session.stop()
      else void session.start()
    },
    // The default behavior's petting reaction moves the head on swipes; yield the servos.
    onSwipe: () => motion?.pause(PETTING_PAUSE_MS),
    later: (fn, ms) => Timer.set(fn, ms),
    cancel: (timer) => Timer.clear(timer),
  })
  // During a session the reader is idle, so a card is looked for whenever the head is touched
  // (placing a card reads as a long press or swipe, not a tap).
  let cardLook
  const lookForCard = (delays) => {
    if (delays.length === 0) {
      cardLook = undefined
      return
    }
    cardLook = Timer.set(() => {
      if (!readCard()) lookForCard(delays.slice(1))
      else cardLook = undefined
    }, delays[0])
  }
  const onHeadTouch = (event) => {
    wake()
    if (readCard && session.active && event.gesture === 'press' && cardLook === undefined)
      lookForCard(CARD_LOOK_DELAYS_MS)
    onHeadTap(event)
  }
  startPetting(senses)
  if (touchPanel?.subscribe) touchPanel.subscribe(onHeadTouch)
  else if (touchPanel) touchPanel.onEvent = onHeadTouch
  // The host draws Hangul only when its display language is Korean.
  const korean = Modules.has('localization') && Modules.importNow('localization').getLocalizationLanguage?.() === 'ko'
  addSessionButtons({ drawer, session, korean })
}

export function onClose() {
  return session?.stop()
}
