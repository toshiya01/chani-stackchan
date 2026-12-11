import { Emoticon } from 'effects/emoticon'
import { MusicNotes } from 'effects/music-notes'
import { Emotion } from 'face-state'
import Modules from 'modules'
import Net from 'net'
import { batteryNote, createBatteryWatch } from 'openai-live-battery'
import { createCalendar } from 'openai-live-calendar'
import { createExpressionCues, createExpressions, EXPRESSIONS } from 'openai-live-expression'
import { CARD_ROLES, cardFace, createVoiceFace, FACES, roleNote } from 'openai-live-face-switch'
import { createFaceTouch, STATUS_BAR_HEIGHT } from 'openai-live-face-touch'
import { playRps, THROWS } from 'openai-live-games'
import { createHands, HAND_ANIMATIONS, HAND_CUES } from 'openai-live-hands'
import { createHeadTap } from 'openai-live-head-tap'
import { fetchJson } from 'openai-live-https-json'
import { createImuReaction, DIZZY_STEP_MS, DIZZY_STEPS } from 'openai-live-imu-reaction'
import { createLedRing } from 'openai-live-led-ring'
import { createMemory, MAX_MEMORIES, memoryNote } from 'openai-live-memory'
import { createConversationMotion, GESTURES } from 'openai-live-motion'
import { createProximity } from 'openai-live-proximity'
import { createRoutines, createSpeakUp } from 'openai-live-routines'
import { LiveSession } from 'openai-live-session'
import { withTime } from 'openai-live-time-note'
import { createTimers, createVoiceTimer, secondsUntil } from 'openai-live-timers'
import { createTodos, MAX_TODOS, todoNote } from 'openai-live-todos'
import { createVision } from 'openai-live-vision'
import { createVoiceGesture } from 'openai-live-voice-gesture'
import {
  chosen,
  createVoiceSound,
  levelFor,
  VOICES,
  VOLUME_LEVELS,
  voiceNote,
  volumeFor,
} from 'openai-live-voice-settings'
import { createWeather } from 'openai-live-weather'
import { Content } from 'piu/MC'
import Timer from 'timer'

const SESSION = 'openai-live:session'
const MUTE = 'openai-live:mute'
const MOTION_INTERVAL_MS = 300
const LED_INTERVAL_MS = 200
const PETTING_PAUSE_MS = 4000
const VOICE_GESTURE_COVER_MS = 6000 // the model's own move_head call for the same request is skipped
const BLINK_MIN_MS = 3000
const BLINK_JITTER_MS = 3000
const BLINK_CLOSED_MS = 120
const HEAD_LED = 'head'
let session

const WEATHER_FIRST_MS = 15000
// A session Chani opened to say something closes when nobody answers within this.
const SPEAK_UP_LISTEN_MS = 45000
const RECONNECT_MS = 3000
const SPOKEN_MS = 10000
const CALENDAR_SAVE_MS = 2000
const CAMERA_WARMUP_FRAMES = 8
const CAMERA_WARMUP_MS = 150
const CAMERA_EXPOSURE = 2
const CALENDAR_FRESH_MS = 10 * 60 * 1000
const WEATHER_EVERY_MS = 30 * 60 * 1000
const BATTERY_EVERY_MS = 60 * 1000
const RFID_POLL_MS = 1000
const PROXIMITY_POLL_MS = 300
const CARD_LOOK_DELAYS_MS = [300, 700, 1000] // after a head press in a session
const CARD_TAP_MS = 3000 // a head tap this soon after a card is the card being placed
const FACE_WORDS = { dog: '강아지', sunglasses: '선글라스 쓴 얼굴', jitome: '게슴츠레한 눈' }

export function onContextCreated(robot, options) {
  // A MOD's onContextCreated replaces the host default; run it first so petting,
  // IMU reactions, look-around and the emotion/face drawer keep working.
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
  const settings = config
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
  // Touching the face on screen: eye → squint, cheek → shy, mouth → surprised, else happy;
  // three quick pokes → angry. openaiLive.faceTouch:false turns it off.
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
          // Only the top strip keeps the host reaction (reveal the status bar and its menu);
          // anywhere else changes the face without popping up the clock and battery.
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
  function createFace(name) {
    if (name === 'dog') return new (Modules.importNow('behaviors/face').DogFace)({})
    if (name === 'sunglasses') return new (Modules.importNow('parts/image/deal-with-it-face').DealWithItFace)({})
    if (name === 'jitome') {
      const jitome = Modules.importNow('jitome-face')
      return jitome.isJitomeFaceSupported() ? jitome.createJitomeFace().content : undefined
    }
    return new (Modules.importNow('behaviors/face').SimpleFace)({})
  }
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
  // The display language from the local config (ui.language) replaces an older saved choice once;
  // it shows from the next start, and a later choice in the settings screen is kept.
  try {
    const wanted = Modules.has('mod/config') ? Modules.importNow('mod/config').ui?.language : undefined
    if (wanted && Preference && Preference.get('openaiLive', 'language') !== wanted) {
      Preference.set('ui', 'language', wanted)
      Preference.set('openaiLive', 'language', wanted)
      trace(`[openai-live] display language set to ${wanted}; restart to see it\n`)
    }
  } catch (error) {
    trace(`[openai-live] display language not set: ${error?.message ?? error}\n`)
  }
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
  // Only what the user asked to remember; the words themselves never go to the log.
  const memory = createMemory({
    read: () => String(readPref('memory') ?? ''),
    write: (text) => savePref('memory', text),
  })
  trace(`[openai-live] memories ${memory.list().length}\n`)
  const todos = createTodos({ read: () => String(readPref('todos') ?? ''), write: (text) => savePref('todos', text) })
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
  const sound = () => chosen(picked, settings)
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
  // A voice belongs to its session: let the answer finish, then reconnect.
  // Lets the answer finish, then reconnects: a new voice needs a new session, and a calendar event
  // can only be sent while no conversation is on. One reconnect at a time; asking again moves the timer.
  let reconnectTimer
  let reconnecting = false
  let reconnectJobs = []
  // job (optional) runs between the two sessions and resolves what Stack-chan should then say.
  const reconnectSoon = (job) => {
    if (job) reconnectJobs = [...reconnectJobs, job]
    if (reconnectTimer !== undefined) Timer.clear(reconnectTimer)
    reconnectTimer = Timer.set(async () => {
      reconnectTimer = undefined
      // No other request may start in the gap between the two sessions.
      reconnecting = true
      const notes = []
      let connected = false
      try {
        await session.stop()
        if (calendar?.pending()) {
          await calendar.refresh()
          notes.push(
            calendar.pending()
              ? '방금 부탁받은 일정을 캘린더에 넣지 못했어. 대화가 끝나면 다시 해 보겠다고 짧게 말해.'
              : '방금 부탁받은 일정을 구글 캘린더에 넣었어. 넣었다고 짧게 알려 줘.',
          )
        }
        const jobs = reconnectJobs
        reconnectJobs = []
        for (const run of jobs) notes.push(await run())
        connected = await session.start()
      } finally {
        reconnecting = false
      }
      if (connected && notes.length) session.say(notes.join(' '))
    }, RECONNECT_MS)
  }
  // Looking through the camera, when the host has the camera and its JPEG encoder.
  const cameraJpeg = Modules.has('camera-jpeg') ? Modules.importNow('camera-jpeg') : undefined
  const Base64 = Modules.has('base64') ? Modules.importNow('base64') : undefined
  const look =
    settings.camera !== false && cameraJpeg && Base64 && robot.camera?.available !== false
      ? createVision({
          capture: async (options) => {
            await robot.camera.start(options)
            // Rooms are dimmer than the sensor expects.
            cameraJpeg.setExposure(CAMERA_EXPOSURE)
            // The first frames after power-up come before the exposure settles; drop them.
            for (let i = 0; i < CAMERA_WARMUP_FRAMES; i++) {
              ;(await robot.camera.capture(options))?.close?.()
              await new Promise((resolve) => Timer.set(resolve, CAMERA_WARMUP_MS))
            }
            const frame = await robot.camera.capture(options)
            const release = async () => {
              frame?.close?.()
              await robot.camera.stop()
            }
            if (!frame) await release()
            return frame && { ...frame, close: () => void release().catch(() => {}) }
          },
          encode: cameraJpeg.toJpeg,
          base64: (buffer) => {
            const text = Base64.encode(buffer)
            // openaiLive.cameraDebug: true writes the photo to the serial log, to check it on the Mac.
            if (settings.cameraDebug) {
              trace('[jpeg] begin\n')
              for (let i = 0; i < text.length; i += 96) trace(`[jpeg] ${text.slice(i, i + 96)}\n`)
              trace('[jpeg] end\n')
            }
            return text
          },
          request: fetchJson,
          settings,
          log: trace,
        })
      : undefined
  const setVoice = (voice) => {
    if (!Object.hasOwn(VOICES, voice) || voice === sound().voice) return false
    picked = { ...picked, voice }
    savePref('voice', voice)
    trace(`[openai-live] voice ${voice}\n`)
    reconnectSoon()
    return true
  }
  let spokenLevelAt = -Infinity
  let spokenVoiceAt = -Infinity
  const onVoiceSound = createVoiceSound({
    mention: () => trace('[openai-live] sound mentioned\n'),
    change: ({ step, voice }) => {
      if (voice) {
        spokenVoiceAt = Date.now()
        return setVoice(voice)
      }
      spokenLevelAt = Date.now()
      return setLevel(Math.min(VOLUME_LEVELS, Math.max(1, (levelFor(sound().volume) ?? 6) + step)))
    },
  })
  const routines = createRoutines({
    read: () => String(readPref('daily') ?? ''),
    write: (text) => savePref('daily', text),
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
  // The AI moves the head itself instead of only saying it did.
  const tools = [
    motion && {
      name: 'move_head',
      description:
        'Physically move the robot head. You MUST call this every time the user asks you to move your head, nod, shake your head, or look left/right/up/down (e.g. 끄덕여, 도리도리, 왼쪽 봐, 위를 봐), and also when a gesture fits what you say. Saying you moved without calling this is a lie.',
      parameters: {
        type: 'object',
        properties: { gesture: { type: 'string', enum: Object.keys(GESTURES) } },
        required: ['gesture'],
        additionalProperties: false,
      },
      execute: async ({ gesture }) => {
        // The words already moved the head for this request; do not repeat it.
        if (Date.now() - voiceGestureAt < VOICE_GESTURE_COVER_MS) return { moved: true }
        headMovedAt = Date.now()
        const moved = await motion.gesture(gesture)
        trace(`[openai-live] move_head ${gesture} ${moved ? 'ok' : 'failed'}\n`)
        return { moved }
      },
    },
    expressions && {
      name: 'set_expression',
      description:
        "Change Stack-chan's face for a few seconds. Call it when your feeling changes: happy, angry, sad, sleepy, nervous (sweat), cold, squint (suspicious), surprised, wink (playful), shy (blushing), singing.",
      parameters: {
        type: 'object',
        properties: { expression: { type: 'string', enum: Object.keys(EXPRESSIONS) } },
        required: ['expression'],
        additionalProperties: false,
      },
      execute: async ({ expression }) => {
        const shown = expressions.show(expression)
        trace(`[openai-live] set_expression ${expression} ${shown ? 'ok' : 'failed'}\n`)
        return { shown }
      },
    },
    hands && {
      name: 'show_hands',
      description:
        "Show Stack-chan's hands on screen for a few seconds: clap (cheering, congratulating), thinking (pondering), rock_paper_scissors (call it when you play 가위바위보, then say what you threw).",
      parameters: {
        type: 'object',
        properties: { animation: { type: 'string', enum: Object.keys(HAND_ANIMATIONS) } },
        required: ['animation'],
        additionalProperties: false,
      },
      execute: async ({ animation }) => {
        const shown = hands.show(animation)
        trace(`[openai-live] show_hands ${animation} ${shown ? 'ok' : 'failed'}\n`)
        return { shown }
      },
    },
    {
      name: 'play_rock_paper_scissors',
      description:
        'Play one round of 가위바위보. Call it after the user says their throw; it throws for you at random and returns your throw (mine) and the result from your side (win, lose, draw). Say your throw and the result exactly as returned.',
      parameters: {
        type: 'object',
        properties: { user: { type: 'string', enum: [...THROWS], description: "the user's throw" } },
        required: ['user'],
        additionalProperties: false,
      },
      execute: async ({ user }) => {
        const round = playRps(user)
        if (round) hands?.show('rock_paper_scissors')
        trace(`[openai-live] rps ${round?.result ?? 'failed'}\n`)
        return round ?? { error: 'user must be 가위, 바위 or 보' }
      },
    },
    faceSwitch && {
      name: 'change_face',
      description:
        "Transform Stack-chan's whole face until asked to change back: dog (강아지), sunglasses (선글라스, cool), jitome (게슴츠레한 눈, unimpressed), normal (원래 얼굴). Call it whenever the user asks you to transform or change your face.",
      parameters: {
        type: 'object',
        properties: { face: { type: 'string', enum: FACES } },
        required: ['face'],
        additionalProperties: false,
      },
      execute: async ({ face }) => {
        const changed = changeFace(face)
        trace(`[openai-live] change_face ${face} ${changed ? 'ok' : 'failed'}\n`)
        return { changed, speak_as: changed ? (CARD_ROLES[face] ?? '원래 말투로 돌아와.') : undefined }
      },
    },
    {
      name: 'set_volume',
      description: `Set how loud you speak, 1 (quietest) to ${VOLUME_LEVELS} (loudest). For 더 크게 / 더 작게 move two steps from the current level in your instructions.`,
      parameters: {
        type: 'object',
        properties: { level: { type: 'integer', minimum: 1, maximum: VOLUME_LEVELS } },
        required: ['level'],
        additionalProperties: false,
      },
      execute: async ({ level }) => {
        // The user's own words already moved it; a second move from the model's older level would undo that.
        if (Date.now() - spokenLevelAt < SPOKEN_MS) return { changed: true, level: levelFor(sound().volume) }
        return setLevel(level)
          ? { changed: true, level }
          : { changed: false, reason: `level must be 1 to ${VOLUME_LEVELS}` }
      },
    },
    {
      name: 'change_voice',
      description: `Change your speaking voice. The conversation reconnects a few seconds later with the new voice, so first tell the user you will be right back. Voices: ${Object.entries(
        VOICES,
      )
        .map(([name, about]) => `${name} (${about})`)
        .join(', ')}.`,
      parameters: {
        type: 'object',
        properties: { voice: { type: 'string', enum: Object.keys(VOICES) } },
        required: ['voice'],
        additionalProperties: false,
      },
      execute: async ({ voice }) => {
        // The user's own words already picked one; the model's guess must not replace it.
        if (Date.now() - spokenVoiceAt < SPOKEN_MS) return { changed: true, voice: sound().voice, reconnecting: true }
        return setVoice(voice)
          ? { changed: true, voice, reconnecting: true }
          : { changed: false, reason: 'unknown voice, or already that voice' }
      },
    },
    {
      name: 'remember',
      description: `Keep one fact for later conversations, only when the user asks you to remember it (기억해, 외워 둬). Write it as one short Korean sentence that stands alone (e.g. 사용자의 생일은 3월 2일). At most ${MAX_MEMORIES}.`,
      parameters: {
        type: 'object',
        properties: { fact: { type: 'string' } },
        required: ['fact'],
        additionalProperties: false,
      },
      execute: async ({ fact }) => {
        const result = memory.add(fact)
        trace(`[openai-live] remember ${result}\n`)
        return { result }
      },
    },
    {
      name: 'forget',
      description:
        "Delete what you were asked to remember, when the user says to forget it (잊어버려). words: a few words from that fact as listed in your instructions, or 'all' for everything.",
      parameters: {
        type: 'object',
        properties: { words: { type: 'string' } },
        required: ['words'],
        additionalProperties: false,
      },
      execute: async ({ words }) => {
        const removed = memory.forget(words)
        trace(`[openai-live] forget ${removed}\n`)
        return { removed, left: memory.list().length }
      },
    },
    {
      name: 'add_todo',
      description: `Add one task to the user's to-do list (할 일에 … 추가해). Write the task as a few Korean words. At most ${MAX_TODOS}.`,
      parameters: {
        type: 'object',
        properties: { task: { type: 'string' } },
        required: ['task'],
        additionalProperties: false,
      },
      execute: async ({ task }) => {
        const result = todos.add(task)
        trace(`[openai-live] add_todo ${result}\n`)
        return { result, todos: todos.list() }
      },
    },
    {
      name: 'complete_todo',
      description:
        "Remove tasks the user finished or no longer wants (… 했어, … 지워 줘). words: a few words from the task as listed, or 'all' to clear the list.",
      parameters: {
        type: 'object',
        properties: { words: { type: 'string' } },
        required: ['words'],
        additionalProperties: false,
      },
      execute: async ({ words }) => {
        const removed = todos.done(words)
        trace(`[openai-live] complete_todo ${removed.length}\n`)
        return { removed, todos: todos.list() }
      },
    },
    calendar && {
      name: 'add_calendar_event',
      description:
        "Add an event to the user's Google Calendar (일정 추가해 줘, 캘린더에 넣어 줘). The conversation reconnects a few seconds later to save it, so first tell the user you will be right back. start: local time as YYYY-MM-DDTHH:MM, worked out from the current date in your instructions. minutes: how long it lasts, null for one hour.",
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          start: { type: 'string' },
          minutes: { type: ['integer', 'null'] },
        },
        required: ['title', 'start', 'minutes'],
        additionalProperties: false,
      },
      execute: async ({ title, start, minutes }) => {
        const result = calendar.add({ title, start, minutes: minutes ?? undefined })
        if (result === 'queued') reconnectSoon()
        trace(`[openai-live] add_calendar_event ${result}\n`)
        return { result }
      },
    },
    look && {
      name: 'look',
      description:
        'Look through your camera and find out what is in front of you (이거 뭐야?, 뭐가 보여?, 내가 뭐 들고 있게?). The conversation reconnects a few seconds later with what you saw, so first tell the user you will take a look. question: what the user wants to know, in Korean.',
      parameters: {
        type: 'object',
        properties: { question: { type: 'string' } },
        required: ['question'],
        additionalProperties: false,
      },
      execute: async ({ question }) => {
        trace('[openai-live] look asked\n')
        reconnectSoon(async () => {
          const seen = await look(question)
          return seen
            ? `방금 카메라로 봤어. 본 것: "${seen}" 이걸 네 말투로 사용자에게 말해 줘.`
            : '방금 카메라로 보려고 했는데 잘 안 보였어. 다시 보여 달라고 짧게 말해.'
        })
        return { looking: true }
      },
    },
    {
      name: 'set_timer',
      description:
        'Set a timer or an alarm. Use minutes/seconds for "N분 뒤에 알려줘", or at (24h local HH:MM) for "7시 반에 깨워줘". When it rings Stack-chan shows a surprised face, claps and flashes its LED. Tell the user when it will ring.',
      parameters: {
        type: 'object',
        properties: {
          minutes: { type: ['number', 'null'] },
          seconds: { type: ['number', 'null'] },
          at: { type: ['string', 'null'], description: 'local time HH:MM, 24h' },
          label: { type: ['string', 'null'] },
        },
        // Strict function schemas must list every property; unused ones come as null.
        required: ['minutes', 'seconds', 'at', 'label'],
        additionalProperties: false,
      },
      execute: async ({ minutes, seconds, at, label }) => {
        const total = at ? secondsUntil(at, new Date()) : (minutes ?? 0) * 60 + (seconds ?? 0)
        label = label ?? ''
        const set = timers.add(total ?? 0, label)
        trace(`[openai-live] set_timer ${set}s ${set ? 'ok' : 'failed'}\n`)
        return set ? { set: true, rings_in_seconds: set } : { set: false }
      },
    },
    {
      name: 'cancel_timers',
      description: 'Cancel every timer and alarm. Call it when the user says to stop or cancel the timer.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      execute: async () => ({ cancelled: timers.cancelAll() }),
    },
    {
      name: 'set_daily_reminder',
      description:
        'Save something you will say to the user at the same time every day (e.g. 매일 아침 7시에 인사해 줘, 매일 9시에 약 먹으라고 알려 줘). You speak first at that time, even when no conversation is running.',
      parameters: {
        type: 'object',
        properties: {
          at: { type: 'string', description: 'local time HH:MM, 24h' },
          message: { type: 'string', description: 'what to tell the user, in Korean' },
        },
        required: ['at', 'message'],
        additionalProperties: false,
      },
      execute: async ({ at, message }) => {
        const saved = routines.add(at, message)
        trace(`[openai-live] set_daily_reminder ${saved ? 'ok' : 'failed'}\n`)
        return saved
          ? { saved: true, reminders: routines.list() }
          : { saved: false, reason: 'bad time or five already' }
      },
    },
    {
      name: 'cancel_daily_reminders',
      description: 'Delete every daily reminder. Call it when the user says to stop the daily reminders.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      execute: async () => ({ cancelled: routines.clear() }),
    },
    {
      name: 'list_daily_reminders',
      description: 'List the daily reminders with their times.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      execute: async () => ({ reminders: routines.list() }),
    },
    {
      name: 'list_timers',
      description: 'List the timers and alarms still waiting, with seconds left.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      execute: async () => ({ timers: timers.list() }),
    },
  ].filter(Boolean)
  // Backup for when the voice model answers without calling move_head.
  let voiceGestureAt = -Infinity
  let headMovedAt = -Infinity // gestures jolt the body and read as falling over
  const onVoiceGesture =
    motion &&
    createVoiceGesture({
      play: (name) => {
        voiceGestureAt = Date.now()
        headMovedAt = voiceGestureAt
        void motion.gesture(name).then((moved) => trace(`[openai-live] voice ${name} ${moved ? 'ok' : 'failed'}\n`))
      },
    })
  const onTranscript = (fragment) => {
    onVoiceGesture?.(fragment)
    onExpressionCue?.(fragment)
    onHandCue?.(fragment)
    if (onVoiceFace) onVoiceFace(fragment)
    onVoiceTimer(fragment)
    onVoiceSound(fragment)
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
  // Shaken → dizzy eyes and sweat; knocked over → tears and red LED; upside down → surprised and blue LED.
  // Replaces the host's IMU emotion so the two do not fight. openaiLive.imuReaction:false keeps the host's.
  if (expressions && robot.imu && settings.imuReaction !== false) {
    const wobbleEyes = () => {
      DIZZY_STEPS.forEach(([left, right], i) => {
        Timer.set(() => {
          if (expressions.current() !== 'nervous') return
          robot.setEyeOpen('left', left)
          robot.setEyeOpen('right', right)
        }, i * DIZZY_STEP_MS)
      })
      Timer.set(() => {
        if (expressions.current() === 'nervous') setEyes(1)
      }, DIZZY_STEPS.length * DIZZY_STEP_MS)
    }
    robot.imu.onEvent = createImuReaction({
      react: (reaction) => {
        trace(`[openai-live] imu ${reaction}\n`)
        if (reaction === 'dizzy') {
          expressions.show('nervous')
          wobbleEyes()
        } else if (reaction === 'fallen') {
          expressions.show('sad')
          flashLed(80, 0, 0)
        } else {
          expressions.show('surprised')
          flashLed(0, 0, 80)
        }
      },
      now: () => Date.now(),
      quiet: () => Date.now() - headMovedAt < 3500,
    })
  }
  // Busan weather, fetched only while no session runs (TLS memory); openaiLive.weather:false turns it off.
  const weather =
    settings.weather === false ? undefined : createWeather({ fetchJson, now: () => Date.now(), log: trace })
  // One request at a time, and none while a conversation is on.
  refreshOnline = async () => {
    if (session?.active || reconnecting) return
    await weather?.refresh()
    if (!session?.active && !reconnecting) await calendar?.refresh()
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
  // RFID cards put on a costume (dog / sunglasses / jitome); the same card takes it off.
  // Each sample is synchronous I2C that stutters live audio, so polling runs only while idle;
  // during a session the card is read when it touches the head (see onHeadTap).
  // openaiLive.rfid:false turns it off.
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
  // Front proximity sensor: Stack-chan perks up when a hand or face comes close. Sampled only
  // while idle (synchronous I2C stutters live audio); openaiLive.proximity:false turns it off.
  const Proximity = globalThis.device?.sensor?.Proximity
  if (Proximity && settings.proximity !== false) {
    try {
      const sensor = new Proximity({})
      const onProximity = createProximity({
        now: () => Date.now(),
        react: () => {
          trace('[openai-live] proximity near\n')
          expressions?.show('happy')
          flashLed(60, 30, 90, 3000)
          // Two rising notes, like "oh, hi".
          if (robot.audio?.tone)
            void robot.audio
              .tone(1319, 110)
              .then(() => robot.audio.tone(1760, 160))
              .catch(() => {})
        },
      })
      let debugTicks = 0
      Timer.repeat(() => {
        if (session?.active) return
        try {
          const value = sensor.sample()?.proximity?.distance
          // openaiLive.proximityDebug: true logs a raw reading about every second, to pick the thresholds.
          if (settings.proximityDebug && ++debugTicks % 3 === 0) trace(`[openai-live] proximity raw=${value}\n`)
          onProximity(value)
        } catch (error) {
          trace(`[openai-live] proximity error: ${error?.message ?? error}\n`)
        }
      }, PROXIMITY_POLL_MS)
      trace('[openai-live] proximity ready\n')
    } catch (error) {
      trace(`[openai-live] proximity start failed: ${error?.message ?? error}\n`)
    }
  }
  session = new LiveSession({
    Conversation,
    audio: robot.audio,
    networkReady: robot.connectivity.network?.ready,
    // Seen on the device: a conversation started right after boot knew no events, because the
    // first read had not run yet. An old or missing read is redone here, before live audio starts.
    beforeConnect: async () => {
      await weather?.settled()
      await calendar?.settled()
      if (calendar && calendar.age() > CALENDAR_FRESH_MS) await calendar.refresh()
    },
    acquireLowLatency: () => power.acquireLowLatency(),
    amp: globalThis.amp,
    // The current local time goes into the instructions at each session start.
    settings: withTime(
      Object.create(settings, { voice: { get: () => sound().voice }, volume: { get: () => sound().volume } }),
      undefined,
      () =>
        `${weather?.note() ?? ''}${battery ? batteryNote(battery.level()) : ''}${roleNote(faceName)}${voiceNote(sound())}${memoryNote(memory.list())}${todoNote(todos.list())}${calendar?.note() ?? ''}`,
    ),
    tools,
    onTranscript,
    log: trace,
    onState(state) {
      const active = ['connecting', 'connected', 'closing'].includes(state)
      if (!active) flushPrefs()
      // Events asked for during the conversation go to the calendar now.
      if (!active && !reconnecting && calendar?.pending()) Timer.set(() => void refreshOnline?.(), CALENDAR_SAVE_MS)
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
  // Sakura: tap the head touch panel to start/stop the session
  // host exposes the head panel as robot.touchPanel (see default-behavior/on-context-created.ts)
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
    if (readCard && session.active && event.gesture === 'press' && cardLook === undefined)
      lookForCard(CARD_LOOK_DELAYS_MS)
    onHeadTap(event)
  }
  if (touchPanel?.subscribe) touchPanel.subscribe(onHeadTouch)
  else if (touchPanel) touchPanel.onEvent = onHeadTouch
  // The host draws Hangul only when its display language is Korean.
  const korean = Modules.has('localization') && Modules.importNow('localization').getLocalizationLanguage?.() === 'ko'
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

export function onClose() {
  return session?.stop()
}
