// Daily reminders ("매일 아침 7시에 인사해 줘") and speaking up first. Reminders are
// kept on the device, so they survive a reset.

const MAX_ROUTINES = 5
const DAY_MS = 24 * 60 * 60 * 1000

// "7:05" → "07:05"; anything that is not a local 24h time → undefined.
function normalizeTime(at) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(at ?? '')
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return undefined
  return `${match[1].padStart(2, '0')}:${match[2]}`
}

function msUntil(at, date) {
  const [hour, minute] = at.split(':').map(Number)
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute, 0, 0)
  const ms = target.getTime() - date.getTime()
  return ms > 0 ? ms : ms + DAY_MS
}

function parse(text) {
  try {
    const list = JSON.parse(text)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export function createRoutines({ read, write, later, cancel, now, fire }) {
  let routines = []
  const arm = (routine) => {
    routine.handle = later(
      () => {
        fire(routine.message)
        if (routines.includes(routine)) arm(routine)
      },
      msUntil(routine.at, now()),
    )
  }
  const put = (at, message) => {
    const time = normalizeTime(at)
    if (!time || typeof message !== 'string' || !message || message.length > 200) return false
    const old = routines.find((routine) => routine.at === time)
    if (!old && routines.length >= MAX_ROUTINES) return false
    if (old) cancel(old.handle)
    const routine = { at: time, message }
    routines = [...routines.filter((other) => other !== old), routine]
    arm(routine)
    return true
  }
  const list = () => routines.map(({ at, message }) => ({ at, message })).sort((a, b) => a.at.localeCompare(b.at))
  for (const entry of parse(read())) put(entry?.at, entry?.message)
  return {
    // false when the time or message is unusable, or five reminders already exist.
    add(at, message) {
      const added = put(at, message)
      if (added) write(JSON.stringify(list()))
      return added
    },
    clear() {
      for (const routine of routines) cancel(routine.handle)
      const count = routines.length
      routines = []
      write('[]')
      return count
    },
    list,
  }
}

// Says something first: inside a running session, or by opening one. A session opened
// this way closes again when nobody answers within listenMs (it costs money while open).
export function createSpeakUp({ session, later, now, listenMs }) {
  let heardAt = -Infinity
  const speakUp = async (text) => {
    if (session.say(text)) return true
    if (session.active || !(await session.start())) return false
    const openedAt = now()
    const opened = session.active
    const said = session.say(text)
    later(() => {
      // Only the session opened here: one the user started since stays open.
      if (session.active === opened && heardAt < openedAt) void session.stop()
    }, listenMs)
    return said
  }
  // Call when the user says anything.
  speakUp.heard = () => {
    heardAt = now()
  }
  return speakUp
}
