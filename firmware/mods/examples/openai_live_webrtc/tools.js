// The tools the live model can call. Each one is left out when the part it drives is off
// (undefined). moments holds when the user last moved the head or the sound by talking,
// so a late model call for the same request does not undo it.
import { EXPRESSIONS } from 'openai-live-expression'
import { CARD_ROLES, FACES } from 'openai-live-face-switch'
import { playRps, THROWS } from 'openai-live-games'
import { HAND_ANIMATIONS } from 'openai-live-hands'
import { MAX_MEMORIES } from 'openai-live-memory'
import { GESTURES } from 'openai-live-motion'
import { RECORD_MS } from 'openai-live-puppet'
import { STATIONS } from 'openai-live-radio'
import { SONGS } from 'openai-live-songs'
import { secondsUntil } from 'openai-live-timers'
import { MAX_TODOS } from 'openai-live-todos'
import { levelFor, VOICES, VOLUME_LEVELS } from 'openai-live-voice-settings'

export const VOICE_GESTURE_COVER_MS = 6000 // the model's own move_head call for the same request is skipped
export const SPOKEN_MS = 10000

export function createTools({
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
}) {
  return [
    motion && {
      name: 'move_head',
      description:
        'Physically move the robot head. The head often starts moving before you speak, so do not announce the move first; after the call, react once, briefly. You MUST call this every time the user asks you to move your head, nod, shake your head, or look left/right/up/down (e.g. 끄덕여, 도리도리, 왼쪽 봐, 위를 봐; look_up_max for 최대한 위로), and rest to come back from a held pose, and also when a gesture fits what you say. Saying you moved without calling this is a lie.',
      parameters: {
        type: 'object',
        properties: {
          gesture: { type: 'string', enum: [...Object.keys(GESTURES), 'rest'] },
          hold: { type: ['boolean', 'null'], description: 'true to stay there until asked to rest (계속 ~하고 있어)' },
        },
        required: ['gesture', 'hold'],
        additionalProperties: false,
      },
      execute: async ({ gesture, hold }) => {
        // The words already moved the head for this request; do not repeat it.
        if (Date.now() - moments.voiceGestureAt < VOICE_GESTURE_COVER_MS) return { moved: true }
        moments.headMovedAt = Date.now()
        const moved =
          gesture === 'rest' ? await motion.release() : await motion.gesture(gesture, { hold: hold === true })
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
        if (Date.now() - moments.spokenLevelAt < SPOKEN_MS) return { changed: true, level: levelFor(sound().volume) }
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
        if (Date.now() - moments.spokenVoiceAt < SPOKEN_MS)
          return { changed: true, voice: sound().voice, reconnecting: true }
        return setVoice(voice)
          ? { changed: true, voice, reconnecting: true }
          : { changed: false, reason: 'unknown voice, or already that voice' }
      },
    },
    {
      name: 'remember',
      description: `Keep one fact for later conversations: when the user asks you to remember it (기억해, 외워 둬), or on your own when you learn something lasting about the user (name, family, likes and dislikes, plans). Never passwords, card or ID numbers. Write it as one short Korean sentence that stands alone (e.g. 사용자의 생일은 3월 2일). Only the newest ${MAX_MEMORIES} are kept.`,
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
    photos && {
      name: 'keep_photo',
      description:
        'Take a photo with your camera and keep it in your photo diary (이거 찍어 둬, 사진 찍어 줘, 기억해 둬 while showing something). The conversation reconnects a few seconds later; first say you will take it.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      execute: async () => {
        trace('[openai-live] keep_photo asked\n')
        // false: the user's own words already started this photo.
        return { taking: true, started: photos.request() }
      },
    },
    photos && {
      name: 'forget_photos',
      description:
        'Delete every photo and line in the photo diary (사진 다 지워, 사진 일기 지워). Ask once to make sure before calling.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      execute: async () => ({ deleted: photos.forget() }),
    },
    puppet && {
      name: 'learn_dance',
      description: `Learn a head dance from the user's hands (춤 가르쳐 줄게, 내가 움직이는 대로 따라해). The conversation pauses; for ${RECORD_MS / 1000} seconds your head goes soft and the user moves it by hand, then the conversation comes back. First tell the user to move your head gently by hand when the talking stops.`,
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      execute: async () => {
        trace('[openai-live] learn_dance asked\n')
        // false: the user's own words already started the lesson.
        return { learning: true, started: puppet.learn() }
      },
    },
    puppet && {
      name: 'dance',
      description:
        'Dance the head dance the user taught you (춤 춰, 배운 춤 보여 줘). Returns danced:false when nothing was taught yet.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      execute: async () => {
        const danced = await puppet.dance()
        trace(`[openai-live] dance ${danced ? 'ok' : 'none'}\n`)
        return { danced }
      },
    },
    songs && {
      name: 'sing_song',
      description: `Sing a song with your own singing voice (노래 불러줘, 생일 축하 노래 불러줘). The conversation pauses for the song and comes back after it. You hum the tune on "라라라", so first say which song and that you will hum it. Songs: ${Object.entries(
        SONGS,
      )
        .map(([key, { label }]) => `${key} (${label})`)
        .join(', ')}.`,
      parameters: {
        type: 'object',
        properties: { song: { type: 'string', enum: Object.keys(SONGS) } },
        required: ['song'],
        additionalProperties: false,
      },
      execute: async ({ song }) => {
        trace(`[openai-live] sing ${song}\n`)
        // false: the user's own words already started this song.
        return { singing: true, started: songs.request(song) }
      },
    },
    listenToRadio && {
      name: 'play_radio',
      description: `Play internet radio (라디오 틀어줘, 음악 들려줘, 잔잔한 거 틀어줘). The conversation ends a few seconds later and the music starts; a tap on the head stops it. First say briefly which one you will play and that a head tap stops it. Stations: ${Object.entries(
        STATIONS,
      )
        .map(([key, { label }]) => `${key} (${label})`)
        .join(', ')}.`,
      parameters: {
        type: 'object',
        properties: { station: { type: 'string', enum: Object.keys(STATIONS) } },
        required: ['station'],
        additionalProperties: false,
      },
      execute: async ({ station }) => {
        listenToRadio(station)
        return { starting: true }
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
}
