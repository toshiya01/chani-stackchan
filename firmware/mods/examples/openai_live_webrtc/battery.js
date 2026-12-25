// Low-battery alert: Stack-chan gets sleepy at 20% and again at 10%. A level
// back above the threshold (after charging) re-arms it.

const THRESHOLDS = [20, 10]
const REARM = 5

const POWER_WORDS = {
  charging: '이고 충전 중이야',
  full: '이고 충전기에 꽂혀 있고 다 찼어',
  plugged: '이고 충전기에 꽂혀 있어',
  battery: '이고 충전기 없이 배터리로 움직이고 있어',
}

// The note is made when a conversation starts, so it is as old as the conversation.
export function batteryNote(level, power) {
  return level === undefined
    ? ''
    : ` 지금 배터리는 ${level}%${POWER_WORDS[power] ?? '야'}. 배터리를 물으면 이걸로 대답해.`
}

// AXP2101 (CoreS3): status 1 (0x00) bit 5 is USB power good; status 2 (0x01) bits 6:5 are the
// battery current direction (01 charging) and bits 2:0 the charger state (100 done).
// 'charging', 'full', 'plugged' (USB power, not charging), 'battery', or undefined when unreadable.
export function readAxp2101Power(readRegister) {
  try {
    const [status1, status2] = [readRegister(0x00), readRegister(0x01)]
    if (![status1, status2].every((value) => Number.isInteger(value) && value >= 0 && value <= 0xff)) return undefined
    if ((status1 & 0x20) === 0) return 'battery'
    if (((status2 >> 5) & 3) === 1) return 'charging'
    return (status2 & 7) === 4 ? 'full' : 'plugged'
  } catch {
    return undefined
  }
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
