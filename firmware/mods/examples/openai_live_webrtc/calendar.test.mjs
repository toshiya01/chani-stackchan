import assert from 'node:assert/strict'
import test from 'node:test'
import {
  API_HOST,
  calendarNote,
  createCalendar,
  eventBody,
  eventsPath,
  MAX_PENDING,
  TOKEN_HOST,
  tokenBody,
} from './calendar.js'

const config = { clientId: 'id', clientSecret: 's&c', refreshToken: 'r/t' }
const NOW = new Date(2026, 11, 11, 9, 30)

test('the token request is form-encoded', () => {
  assert.equal(tokenBody(config), 'client_id=id&client_secret=s%26c&refresh_token=r%2Ft&grant_type=refresh_token')
})

test('events are asked for from now through the coming week', () => {
  const path = eventsPath(NOW, undefined)
  assert.ok(path.startsWith('/calendar/v3/calendars/primary/events?'))
  const query = new URLSearchParams(path.split('?')[1])
  assert.equal(query.get('timeMin'), NOW.toISOString())
  assert.equal(query.get('timeMax'), new Date(2026, 11, 18).toISOString())
  assert.equal(query.get('singleEvents'), 'true')
  assert.ok(eventsPath(NOW, 'a@b.c').includes('/calendars/a%40b.c/events'))
})

test('the note reads timed and all-day events with their day', () => {
  const items = [
    { summary: '치과', start: { dateTime: new Date(2026, 11, 11, 15, 0).toISOString() } },
    { summary: '여행', start: { date: '2026-12-12' } },
    { start: { dateTime: new Date(2026, 11, 12, 0, 30).toISOString() } },
    { summary: '모임', start: { dateTime: new Date(2026, 11, 13, 13, 0).toISOString() } },
    { summary: '출장', start: { date: '2026-12-15' } },
    { summary: '깨진 일정', start: {} },
  ]
  assert.equal(
    calendarNote(items, NOW),
    ' 사용자의 구글 캘린더 일정(오늘부터 일주일): 오늘 오후 3시 치과, 내일 종일 여행, 내일 오전 12시 30분 제목 없는 일정, 모레 오후 1시 모임, 12월 15일(화) 종일 출장. 일정을 물으면 이걸로 대답해.',
  )
  assert.equal(calendarNote([], NOW), ' 사용자의 구글 캘린더에는 오늘부터 일주일 동안 일정이 없어.')
  assert.equal(calendarNote(undefined, NOW), ' 사용자의 구글 캘린더에는 오늘부터 일주일 동안 일정이 없어.')
})

test('a new event needs a title and a real local time', () => {
  const body = eventBody({ title: ' 회의 ', start: '2026-12-12T14:00', minutes: 30 })
  assert.equal(body.summary, '회의')
  assert.equal(body.start.dateTime, new Date(2026, 11, 12, 14, 0).toISOString())
  assert.equal(body.end.dateTime, new Date(2026, 11, 12, 14, 30).toISOString())
  const hour = eventBody({ title: '회의', start: '2026-12-12T14:00', minutes: null })
  assert.equal(new Date(hour.end.dateTime) - new Date(hour.start.dateTime), 3600000)
  for (const bad of [
    { title: '', start: '2026-12-12T14:00' },
    { title: '회의', start: '내일 2시' },
    { title: '회의', start: '2026-02-31T10:00' },
    { title: '회의', start: '2026-12-12T25:00' },
  ])
    assert.equal(eventBody(bad), undefined)
})

function fake({ fail } = {}) {
  const calls = []
  const logs = []
  let clock = NOW.getTime()
  const calendar = createCalendar({
    config,
    now: () => clock,
    log: (line) => logs.push(line),
    request: async (host, path, options = {}) => {
      calls.push({ host, path, ...options })
      if (fail === host) throw new Error('HTTP 401')
      if (host === TOKEN_HOST) return { access_token: 'tok' }
      if (options.method === 'POST') return {}
      if (path.includes('calendarList'))
        return {
          items: [
            { id: 'other', selected: false },
            { id: 'shared', selected: true },
            { id: 'me', primary: true },
          ],
        }
      if (path.includes('/shared/'))
        return { items: [{ summary: '공유', start: { dateTime: new Date(2026, 11, 11, 9, 0).toISOString() } }] }
      return { items: [{ summary: '치과', start: { dateTime: new Date(2026, 11, 11, 15, 0).toISOString() } }] }
    },
  })
  return {
    calendar,
    calls,
    logs,
    advance(ms) {
      clock += ms
    },
  }
}

test('a sync gets a token, adds the waiting events, then reads the day', async () => {
  const f = fake()
  assert.equal(f.calendar.age(), Infinity)
  assert.equal(f.calendar.add({ title: '회의', start: '2026-12-12T14:00', minutes: 30 }), 'queued')
  assert.equal(f.calendar.add({ title: '회의', start: '언젠가', minutes: 30 }), 'bad')
  await f.calendar.refresh()
  assert.deepEqual(
    f.calls.map((c) => `${c.method ?? 'GET'} ${c.host}`),
    [`POST ${TOKEN_HOST}`, `POST ${API_HOST}`, `GET ${API_HOST}`, `GET ${API_HOST}`, `GET ${API_HOST}`],
  )
  // Once the list is held, a new event joins it without reading the list again.
  f.calendar.add({ title: '저녁 약속', start: '2026-12-11T19:00', minutes: 60 })
  await f.calendar.refresh()
  assert.deepEqual(
    f.calls.slice(5).map((c) => `${c.method ?? 'GET'} ${c.host}`),
    [`POST ${TOKEN_HOST}`, `POST ${API_HOST}`],
  )
  assert.ok(
    f.calendar.note().includes('오늘 오전 9시 공유, 오늘 오후 3시 치과, 오늘 오후 7시 저녁 약속'),
    f.calendar.note(),
  )
  assert.ok(f.calls[3].path.includes('/calendars/me/events') && f.calls[4].path.includes('/calendars/shared/events'))
  assert.equal(f.calls[1].headers.authorization, 'Bearer tok')
  assert.equal(JSON.parse(f.calls[1].body).summary, '회의')
  assert.equal(f.calendar.pending(), 0)
  assert.equal(f.calendar.age(), 0)
  assert.ok(f.calendar.note().includes('오늘 오후 3시 치과'))
  // Nothing secret and no event text in the log.
  assert.ok(
    f.logs.every((line) => !/tok|회의|치과|s&c|r\/t/.test(line)),
    f.logs.join(''),
  )
  f.advance(4 * 60 * 60 * 1000)
  assert.equal(f.calendar.note(), '')
})

test('a failed sync keeps the waiting events and logs only the status', async () => {
  const f = fake({ fail: API_HOST })
  f.calendar.add({ title: '회의', start: '2026-12-12T14:00', minutes: 30 })
  await f.calendar.refresh()
  assert.equal(f.calendar.pending(), 1)
  assert.equal(f.calendar.note(), '')
  // The status, and a count-only line for the note; never the events or tokens.
  assert.deepEqual(f.logs, [
    '[openai-live] calendar failed: HTTP 401\n',
    '[openai-live] calendar note none age=never\n',
  ])
  for (let i = 0; i < MAX_PENDING; i++) f.calendar.add({ title: `일 ${i}`, start: '2026-12-12T14:00', minutes: 30 })
  assert.equal(f.calendar.pending(), MAX_PENDING)
  assert.equal(f.calendar.add({ title: '넘침', start: '2026-12-12T14:00', minutes: 30 }), 'full')
})

test('a request that fails without a status is tried once more; a new event is never sent twice', async () => {
  const calls = []
  let naps = 0
  const failOnce = new Set(['POST oauth2.googleapis.com', 'GET www.googleapis.com'])
  const calendar = createCalendar({
    config,
    now: () => NOW.getTime(),
    sleep: async () => {
      naps++
    },
    request: async (host, _path, options = {}) => {
      const key = `${options.method ?? 'GET'} ${host}`
      calls.push(key)
      if (failOnce.delete(key)) throw new Error('')
      return host === TOKEN_HOST ? { access_token: 'tok' } : { items: [] }
    },
  })
  calendar.add({ title: '회의', start: '2026-12-12T14:00', minutes: 30 })
  await calendar.refresh()
  assert.deepEqual(calls, [
    `POST ${TOKEN_HOST}`,
    `POST ${TOKEN_HOST}`,
    `POST ${API_HOST}`,
    `GET ${API_HOST}`,
    `GET ${API_HOST}`,
    `GET ${API_HOST}`,
  ])
  assert.equal(naps, 2)
  assert.equal(calendar.age(), 0)
})

// A calendar server whose requests can be made to fail without a status (a dropped connection).
function flaky() {
  const broken = { list: 0, shared: 0 }
  const logs = []
  let clock = NOW.getTime()
  const event = (summary) => ({ summary, start: { dateTime: new Date(2026, 11, 11, 15, 0).toISOString() } })
  const calendar = createCalendar({
    config,
    now: () => clock,
    log: (line) => logs.push(line),
    request: async (host, path) => {
      if (host === TOKEN_HOST) return { access_token: 'tok' }
      if (path.includes('calendarList')) {
        if (broken.list-- > 0) throw new Error('')
        return {
          items: [
            { id: 'me', primary: true },
            { id: 'shared', selected: true },
          ],
        }
      }
      if (path.includes('/shared/')) {
        if (broken.shared-- > 0) throw new Error('')
        return { items: [event('공유 일정')] }
      }
      return { items: [event('내 일정')] }
    },
  })
  return { calendar, broken, logs, advance: (ms) => (clock += ms) }
}

test('a dropped request is tried three times before giving up', async () => {
  const f = flaky()
  f.broken.list = 2
  await f.calendar.refresh()
  assert.match(f.calendar.note(), /공유 일정/)
  assert.equal(f.calendar.age(), 0)
})

test('when the calendar list cannot be read, the calendars known from before are still read', async () => {
  const f = flaky()
  await f.calendar.refresh()
  f.advance(60 * 60 * 1000)
  f.broken.list = 99
  await f.calendar.refresh()
  assert.match(f.calendar.note(), /공유 일정/)
  assert.match(f.calendar.note(), /내 일정/)
})

test('a calendar that cannot be read this time keeps the events read before, and asks to try again', async () => {
  const f = flaky()
  await f.calendar.refresh()
  f.advance(60 * 60 * 1000)
  f.broken.shared = 99
  await f.calendar.refresh()
  assert.match(f.calendar.note(), /공유 일정/) // not silently dropped
  assert.equal(f.calendar.age(), Infinity) // the next conversation start reads again
  f.broken.shared = 0
  await f.calendar.refresh()
  assert.equal(f.calendar.age(), 0)
})

test('with nothing read before, a partial read is still told, and tried again', async () => {
  const f = flaky()
  f.broken.shared = 99
  await f.calendar.refresh()
  assert.match(f.calendar.note(), /내 일정/)
  assert.equal(f.calendar.age(), Infinity)
})

test('a sign-in that may not list calendars reads the primary one and does not keep asking', async () => {
  const logs = []
  const calendar = createCalendar({
    config,
    now: () => NOW.getTime(),
    log: (line) => logs.push(line),
    request: async (host, path) => {
      if (host === TOKEN_HOST) return { access_token: 'tok' }
      if (path.includes('calendarList')) throw new Error('HTTP 403')
      return { items: [] }
    },
  })
  await calendar.refresh()
  assert.equal(calendar.age(), 0)
  assert.match(logs.join(''), /calendar list failed \(HTTP 403\)/)
})

// Requests that wait until the test answers them, so a conversation can start in the middle of a read.
function held() {
  const calls = []
  let clock = NOW.getTime()
  const open = []
  const answer = (host, path) => {
    if (host === TOKEN_HOST) return { access_token: 'tok' }
    if (path.includes('calendarList'))
      return {
        items: [
          { id: 'me', primary: true },
          { id: 'shared', selected: true },
        ],
      }
    const summary = path.includes('/shared/') ? '공유 일정' : '내 일정'
    return { items: [{ summary, start: { dateTime: new Date(2026, 11, 11, 15, 0).toISOString() } }] }
  }
  const calendar = createCalendar({
    config,
    now: () => clock,
    request: (host, path, options = {}) =>
      new Promise((resolve, reject) => {
        calls.push(`${options.method ?? 'GET'} ${path.split('?')[0]}`)
        options.onAbort?.(() => reject(new Error('interrupted')))
        open.push(() => resolve(answer(host, path)))
      }),
  })
  const tick = () => new Promise((resolve) => setImmediate(resolve))
  return {
    calendar,
    calls,
    async next(count = 1) {
      for (let i = 0; i < count; i++) {
        open.shift()()
        await tick()
      }
    },
    advance: (ms) => (clock += ms),
  }
}

test('a conversation cuts a read short at once when events are already known, and asks for a new read', async () => {
  const f = held()
  const first = f.calendar.refresh()
  await f.next(4)
  await first
  assert.equal(f.calendar.age(), 0)
  f.advance(30 * 60 * 1000)
  void f.calendar.refresh()
  await f.next(2) // the token and the list; the events request is still open
  await f.calendar.hurry(0)
  assert.equal(f.calls.length, 7)
  assert.match(f.calendar.note(), /내 일정.*공유 일정/)
  assert.equal(f.calendar.age(), Infinity)
})

test('with nothing known yet, a conversation waits for the own calendar only', async () => {
  const f = held()
  void f.calendar.refresh()
  let ready = false
  const waiting = f.calendar.hurry(0).then(() => (ready = true))
  await f.next(2)
  assert.equal(ready, false)
  await f.next()
  await waiting
  assert.equal(f.calls.length, 3)
  assert.match(f.calendar.note(), /내 일정/)
  assert.equal(f.calendar.age(), Infinity)
})

test('a conversation starts no read when events are known or one was just tried', async () => {
  const f = held()
  const first = f.calendar.refresh()
  await f.next(4)
  await first
  f.advance(60 * 60 * 1000)
  await f.calendar.hurry(0)
  assert.equal(f.calls.length, 4)
  const failing = fake({ fail: API_HOST })
  await failing.calendar.refresh()
  const before = failing.calls.length
  await failing.calendar.hurry(5 * 60 * 1000)
  assert.equal(failing.calls.length, before)
  failing.advance(6 * 60 * 1000)
  await failing.calendar.hurry(5 * 60 * 1000)
  assert.ok(failing.calls.length > before)
})

test('an event being added is never cut off; the ones behind it wait for the end of the conversation', async () => {
  const f = held()
  const first = f.calendar.refresh()
  await f.next(4)
  await first
  f.calendar.add({ title: '회의', start: '2026-12-12T14:00', minutes: 30 })
  f.calendar.add({ title: '저녁', start: '2026-12-12T19:00', minutes: 30 })
  void f.calendar.refresh()
  await f.next() // the token; the first event is being sent
  const waiting = f.calendar.hurry(0)
  await f.next()
  await waiting
  assert.equal(f.calls.filter((call) => call.startsWith('POST /calendar')).length, 1)
  assert.equal(f.calendar.pending(), 1)
  assert.match(f.calendar.note(), /회의/)
})

test('a pause before another try ends when a conversation starts', async () => {
  let failing = false
  const calendar = createCalendar({
    config,
    now: () => NOW.getTime(),
    sleep: () => new Promise(() => {}), // never ends by itself
    request: async (host) => {
      if (failing) throw new Error('timeout')
      return host === TOKEN_HOST ? { access_token: 'tok' } : { items: [] }
    },
  })
  await calendar.refresh()
  failing = true
  void calendar.refresh()
  await new Promise((resolve) => setImmediate(resolve))
  await calendar.hurry(0)
  assert.equal(calendar.age(), Infinity)
})
