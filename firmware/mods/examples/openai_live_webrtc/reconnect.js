// Reconnect after the answer (new voice, calendar save, photo); one at a time, asking again
// moves the timer. A job runs between the two sessions and resolves what Chani should then say.
const JOB_MS = 60000
const STUCK_NOTE = '방금 하려던 일이 중간에 멈춰서 끝내지 못했어. 미안하다고 짧게 말해.'

export function createReconnect({ session, calendar, later, cancel, ms }) {
  let timer
  let busy = false
  let jobs = []
  const soon = (job) => {
    if (job) jobs = [...jobs, job]
    if (timer !== undefined) cancel(timer)
    timer = later(async () => {
      timer = undefined
      // No other request may start in the gap between the two sessions.
      busy = true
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
        const running = jobs
        jobs = []
        // A job that never finishes must not keep the conversation from coming back.
        for (const run of running) {
          const late = new Promise((resolve) => later(() => resolve(STUCK_NOTE), JOB_MS))
          notes.push(
            await Promise.race([
              Promise.resolve()
                .then(run)
                .catch(() => STUCK_NOTE),
              late,
            ]),
          )
        }
        connected = await session.start()
      } finally {
        busy = false
      }
      if (connected && notes.length) session.say(notes.join(' '))
    }, ms)
  }
  return { soon, busy: () => busy }
}
