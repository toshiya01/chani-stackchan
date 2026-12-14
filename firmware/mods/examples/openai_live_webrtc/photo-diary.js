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

// The diary for this robot: lines in device preferences, photos on the SD card when there is one.
export function startPhotoDiary({ look, sdCard, read, write }) {
  const diary = createPhotoDiary({ read, write })
  const photos = look && {
    take: () => takePhoto({ look, save: (name, jpeg) => sdCard.savePhoto(name, jpeg), diary, now: () => new Date() }),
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
