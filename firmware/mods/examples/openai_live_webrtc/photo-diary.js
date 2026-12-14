// Photo diary: "이거 찍어 둬" saves a photo on the SD card (chani-photos folder) and keeps
// one line about it on the device, so "오늘 뭐 봤어?" can be answered later. The photo
// goes to OpenAI once for that line, as with look; lines and photos are never logged.
// Kept small: device preferences hold a few KB at most.
export const MAX_ENTRIES = 10
const NOTE_ENTRIES = 5
const DESCRIBE = '이 사진을 일기에 남길 한 문장으로, 무엇이 보이는지 설명해.'

const pad = (n) => String(n).padStart(2, '0')

export const photoName = (d) =>
  `photo-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.jpg`

const stamp = (d) => `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`

export function createPhotoDiary({ read, write }) {
  const load = () => {
    try {
      const list = JSON.parse(read() || '[]')
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }
  let entries = load()
  return {
    list: () => entries,
    add(entry) {
      entries = [...entries, entry].slice(-MAX_ENTRIES)
      write(JSON.stringify(entries))
    },
    clear() {
      entries = []
      write('[]')
    },
  }
}

export function diaryNote(entries) {
  if (!entries.length) return ''
  const lines = entries.slice(-NOTE_ENTRIES).map(({ at, text }) => `${at} ${text}`)
  return ` 사진 일기(최근 찍은 것, 오래된 순): ${lines.join(' / ')}.`
}

// look(question, keep) is the camera look; keep receives the JPEG. Resolves what Chani should say.
export async function takePhoto({ look, save, diary, now }) {
  let jpeg
  const text = await look(DESCRIBE, (bytes) => {
    jpeg = bytes
  })
  if (!text || !jpeg) return '방금 사진을 찍으려 했는데 잘 못 찍었어. 다시 보여 달라고 짧게 말해.'
  const at = now()
  let onCard = true
  try {
    save(photoName(at), jpeg)
  } catch {
    onCard = false
  }
  diary.add({ at: stamp(at), text: text.slice(0, 80) })
  return `방금 사진을 찍어서 일기에 남겼어. 내용: "${text}" ${
    onCard ? '' : 'SD 카드에는 저장하지 못했다고도 알려 줘. '
  }찍었다고 짧게 말해.`
}

// "이거 찍어 둬" in the user's own words. "뭐 찍었어?" (a question about the diary) is not one.
export const photoRequest = (text) => /찍어\s*(둬|줘|놔|봐|두|주)/.test(text) && !/도장/.test(text)

const SAME_REQUEST_MS = 30000

// The diary for this robot: lines in device preferences, photos on the SD card when there is one.
// photos.request() takes one after the answer; photos.hear() takes transcript fragments and does the
// same from the user's words, because the voice model often says "찍었어" without calling the tool.
export function startPhotoDiary({ look, sdCard, read, write, reconnectSoon, now = () => Date.now() }) {
  const diary = createPhotoDiary({ read: () => String(read() ?? ''), write })
  // Counts only; the lines themselves never go to the log.
  const log = (text) => globalThis.trace?.(`[openai-live] ${text}\n`)
  log(`photo diary ${diary.list().length}`)
  let askedAt = -Infinity
  let heard = ''
  const request = () => {
    if (now() - askedAt < SAME_REQUEST_MS) return false
    askedAt = now()
    reconnectSoon(async () => {
      const save = (name, jpeg) => sdCard.savePhoto(name, jpeg)
      const note = await takePhoto({ look, save, diary, now: () => new Date() })
      log(`photo taken, diary ${diary.list().length}${/SD 카드/.test(note) ? ', not on card' : ''}`)
      return note
    })
    return true
  }
  const photos = look && {
    request,
    hear({ role, delta }) {
      if (role === 'user') {
        if (typeof delta === 'string') heard = (heard + delta).slice(-200)
        return
      }
      const asked = heard && photoRequest(heard)
      heard = ''
      if (asked) request()
    },
    forget: () => {
      diary.clear()
      try {
        sdCard?.deletePhotos?.()
      } catch {
        // The diary lines are gone; a missing card has no photos.
      }
      return true
    },
  }
  return { diary, photos }
}
