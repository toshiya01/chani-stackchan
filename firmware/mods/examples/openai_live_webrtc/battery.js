// Low-battery alert: Stack-chan gets sleepy at 20% and again at 10%. A level
// back above the threshold (after charging) re-arms it.

const THRESHOLDS = [20, 10]
const REARM = 5

export function batteryNote(level) {
  return level === undefined ? '' : ` 지금 배터리는 ${level}%야. 배터리를 물으면 이걸로 대답해.`
}

export function createBatteryWatch({ read, alert }) {
  let last
  let alerted = new Set()
  return {
    check() {
      const level = read()
      if (!Number.isFinite(level)) return
      last = level
      alerted = new Set([...alerted].filter((t) => level < t + REARM))
      const crossed = THRESHOLDS.find((t) => level <= t && !alerted.has(t))
      if (crossed === undefined) return
      // Every threshold at or above this level counts as announced.
      alerted = new Set([...alerted, ...THRESHOLDS.filter((t) => level <= t)])
      alert(level)
    },
    level: () => last,
  }
}
