// Puppet: "춤 가르쳐 줄게" relaxes the head motors for a few seconds while the user moves the
// head by hand; the angles read back from the servos become a dance that "춤 춰" replays.
// One dance is kept on the device.
export const FRAME_MS = 250
export const RECORD_MS = 8000
const round = (n) => Math.round(n * 1000) / 1000

export function createPuppet({ readRotation, setTorque, perform, pause, sleep, read, write }) {
  const load = () => {
    try {
      const frames = JSON.parse(read() || '[]')
      return Array.isArray(frames) ? frames : []
    } catch {
      return []
    }
  }
  return {
    // Resolves what Chani should say afterwards.
    async learn() {
      pause(RECORD_MS + 2000)
      await setTorque(false)
      const frames = []
      for (let t = 0; t < RECORD_MS; t += FRAME_MS) {
        const result = await readRotation().catch(() => undefined)
        if (result?.success) {
          const { y, p, r } = result.value
          frames.push({ y: round(y), p: round(p), r: round(r ?? 0) })
        }
        await sleep(FRAME_MS)
      }
      if (frames.length < 4) return '고개 움직임을 읽지 못해서 춤을 못 배웠어. 미안하다고 짧게 말해.'
      write(JSON.stringify(frames))
      return '방금 사용자가 손으로 움직여 준 고개 춤을 다 기억했어. 기억했다고, "춤 춰" 하면 춘다고 짧게 말해.'
    },
    async dance() {
      const frames = load()
      return frames.length > 0 && perform(frames, FRAME_MS / 1000)
    },
  }
}
