// Internet radio through the host's web radio (direct MP3 streams only). It plays after
// the conversation has closed; starting a conversation (a head tap) stops it, because the
// host stops radio when the conversation takes the audio.
// shortcut: SomaFM/Radio Paradise MP3 streams from the web_radio example, no Korean
// station yet; add one when a direct MP3 address is known.
export const STATIONS = {
  calm: { label: '잔잔한 음악', url: 'http://ice2.somafm.com/groovesalad-128-mp3' },
  sleep: { label: '잠잘 때 듣는 소리', url: 'http://ice2.somafm.com/dronezone-128-mp3' },
  jazz: { label: '재즈 느낌', url: 'http://ice2.somafm.com/secretagent-128-mp3' },
  pop: { label: '팝', url: 'http://ice2.somafm.com/indiepop-128-mp3' },
  mix: { label: '이것저것 섞인 음악', url: 'http://stream-tx1.radioparadise.com/mp3-128' },
}

const PLAYING = ['connecting', 'buffering', 'playing', 'stalled', 'retrying']

export function createRadio({ webRadio, log }) {
  if (!webRadio) return undefined
  return {
    async play(name) {
      const station = STATIONS[name] ?? Object.values(STATIONS)[0]
      try {
        await webRadio.start({ url: station.url, sampleRate: 44100, reconnect: true })
        log(`[openai-live] radio ${name} ok\n`)
        return true
      } catch {
        log(`[openai-live] radio ${name} failed\n`)
        webRadio.stop()
        return false
      }
    },
    playing: () => PLAYING.includes(webRadio.state),
    stop: () => webRadio.stop(),
  }
}

// The tool's action: after the spoken answer, close the conversation and start the music.
export const radioAfterAnswer = ({ radio, stopSession, setVolume, later, ms }) =>
  radio &&
  ((station) =>
    later(async () => {
      await stopSession()
      try {
        setVolume()
      } catch {
        // Keep the host volume.
      }
      await radio.play(station)
    }, ms))

// Radio for this robot (radio:false turns it off): the player and the tool's action.
export function startRadio({ robot, settings, stopSession, volume, later, ms, log = globalThis.trace }) {
  const radio = settings.radio === false ? undefined : createRadio({ webRadio: robot.audio?.webRadio, log })
  const setVolume = () => {
    // The spoken volume runs 0.2-2; the host's takes 0-1.
    robot.audio.volume = Math.min(1, volume() / 2)
  }
  return { radio, listenToRadio: radioAfterAnswer({ radio, stopSession, setVolume, later, ms }) }
}
