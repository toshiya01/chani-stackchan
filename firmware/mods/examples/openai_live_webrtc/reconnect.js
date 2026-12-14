// Reconnect after the answer (new voice, calendar save, photo); one at a time, asking again
// moves the timer. A job runs between the two sessions and resolves what Chani should then say.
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
        for (const run of running) notes.push(await run())
        connected = await session.start()
      } finally {
        busy = false
      }
      if (connected && notes.length) session.say(notes.join(' '))
    }, ms)
  }
  return { soon, busy: () => busy }
}
