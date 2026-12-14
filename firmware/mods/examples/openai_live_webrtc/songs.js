// Singing with the host's stackchan-voice engine (robot.audio.sing). It sings Japanese mora
// only, so Korean words would come out garbled: the tunes are hummed on "ra" and Chani
// talks about them afterwards. Public-domain melodies only.
// "C4 G4:2" → [['C4', 1, 'ra'], ['G4', 2, 'ra']]; ":beats" defaults to one beat.
const hum = (lines) =>
  lines
    .join(' ')
    .split(' ')
    .map((token) => {
      const [note, beats] = token.split(':')
      const length = Number(beats ?? 1)
      return note === 'R' ? ['R', length] : [note, length, 'ra']
    })

export const SONGS = {
  star: {
    label: '반짝반짝 작은 별',
    bpm: 110,
    notes: hum([
      'C4 C4 G4 G4 A4 A4 G4:2',
      'F4 F4 E4 E4 D4 D4 C4:2',
      'G4 G4 F4 F4 E4 E4 D4:2',
      'G4 G4 F4 F4 E4 E4 D4:2',
      'C4 C4 G4 G4 A4 A4 G4:2',
      'F4 F4 E4 E4 D4 D4 C4:2',
    ]),
  },
  birthday: {
    label: '생일 축하 노래',
    bpm: 100,
    notes: hum([
      'G4:0.75 G4:0.25 A4 G4 C5 B4:2',
      'G4:0.75 G4:0.25 A4 G4 D5 C5:2',
      'G4:0.75 G4:0.25 G5 E5 C5 B4 A4:2',
      'F5:0.75 F5:0.25 E5 C5 D5 C5:2',
    ]),
  },
}

export const score = (bpm, notes) =>
  notes.map(([note, beats, syllable = '']) => `#${note},${Math.round((beats * 60000) / bpm)}${syllable}`).join('')

// The spoken volume runs 0.2-2; the singing engine takes 0-1 and clipped at 0.5 with the spoken
// volume at 1.2, so singing gets a small share of it.
export const singVolume = (spoken) => Math.min(0.4, Math.max(0.03, spoken * 0.15))

// sing(koe) is robot.audio.sing. Resolves what Chani should say once the song is over.
export async function singSong({ sing, name }) {
  const song = SONGS[name] ?? SONGS.star
  try {
    const result = await sing(score(song.bpm, song.notes))
    if (result?.success) return `방금 "${song.label}"을 랄랄라로 불렀어. 어땠냐고 짧게 물어봐.`
  } catch {
    // Reported below.
  }
  return '노래를 부르려 했는데 목이 잘 안 나와서 못 불렀어. 미안하다고 짧게 말해.'
}

// "노래 불러줘" in the user's own words → which song; undefined when it is only talk about songs.
export function songRequest(text) {
  if (!/노래/.test(text) || !/(불러\s*(줘|봐|줄래|주세요|줘요)|해\s*(줘|봐)|들려\s*줘)/.test(text)) return undefined
  return /생일/.test(text) ? 'birthday' : 'star'
}

const SAME_REQUEST_MS = 30000

// Songs for this robot. request(name) sings after the answer; hear() takes transcript fragments and
// sings from the user's words, because the voice model often says it will sing without calling the tool.
export function startSongs({ robot, sound, reconnectSoon, now = () => Date.now() }) {
  if (!robot.audio?.sing) return undefined
  let askedAt = -Infinity
  let heard = ''
  const request = (name) => {
    if (now() - askedAt < SAME_REQUEST_MS) return false
    askedAt = now()
    reconnectSoon(() => singSong({ sing: (koe) => robot.audio.sing(koe, singVolume(sound().volume)), name }))
    return true
  }
  return {
    request,
    hear({ role, delta }) {
      if (role === 'user') {
        if (typeof delta === 'string') heard = (heard + delta).slice(-200)
        return
      }
      const name = heard && songRequest(heard)
      heard = ''
      if (name) request(name)
    },
  }
}
