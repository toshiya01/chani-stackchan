// Google Calendar: the coming week's events go into the instructions, and
// events the user asks for are added. Every request runs while no conversation is
// on (a second TLS connection would starve live audio), so a new event waits in
// memory until the conversation ends.
// Needs openaiLive.googleCalendar { clientId, clientSecret, refreshToken } in the
// local manifest; nothing from it, and no event text, is ever logged.

export const TOKEN_HOST = 'oauth2.googleapis.com'
export const API_HOST = 'www.googleapis.com'
export const MAX_PENDING = 5
const MAX_EVENTS = 30
const DAYS_AHEAD = 7
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']
const STALE_MS = 3 * 60 * 60 * 1000
const RETRY_PAUSES_MS = [1500, 3000]
const MAX_CALENDARS = 10
export const LIST_PATH = `/calendar/v3/users/me/calendarList?fields=${encodeURIComponent('items(id,primary,selected,hidden)')}`

// The calendars ticked in Google Calendar ("내 캘린더" and shared ones), primary first.
export function shownCalendars(list) {
  const shown = (Array.isArray(list) ? list : []).filter(
    (c) => typeof c?.id === 'string' && (c.primary || (c.selected && !c.hidden)),
  )
  return [...shown.filter((c) => c.primary), ...shown.filter((c) => !c.primary)]
    .map((c) => c.id)
    .slice(0, MAX_CALENDARS)
}

const form = (fields) =>
  Object.entries(fields)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')

export const tokenBody = ({ clientId, clientSecret, refreshToken }) =>
  form({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' })

const calendarPath = (id) => `/calendar/v3/calendars/${encodeURIComponent(id ?? 'primary')}/events`

// From now until the end of the sixth day after today, local time.
export function eventsPath(now, calendarId) {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + DAYS_AHEAD)
  return `${calendarPath(calendarId)}?${form({
    timeMin: now.toISOString(),
    timeMax: end.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: MAX_EVENTS,
    fields: 'items(summary,start,end)',
  })}`
}

function clock(date) {
  const hour = date.getHours()
  const minute = date.getMinutes()
  return `${hour < 12 ? '오전' : '오후'} ${hour % 12 === 0 ? 12 : hour % 12}시${minute ? ` ${minute}분` : ''}`
}

// 오늘, 내일, 모레, then the date with its weekday.
function dayName(start, now) {
  const days = Math.round(
    (new Date(start.getFullYear(), start.getMonth(), start.getDate()) -
      new Date(now.getFullYear(), now.getMonth(), now.getDate())) /
      86400000,
  )
  // An all-day event that began earlier is still on today.
  if (days <= 0) return '오늘'
  if (days <= 2) return ['내일', '모레'][days - 1]
  return `${start.getMonth() + 1}월 ${start.getDate()}일(${WEEKDAYS[start.getDay()]})`
}

// All-day events carry start.date (YYYY-MM-DD); timed ones carry start.dateTime.
function describe(item, now) {
  const allDay = typeof item?.start?.date === 'string'
  const [y, m, d] = allDay ? item.start.date.split('-').map(Number) : []
  const start = allDay ? new Date(y, m - 1, d) : new Date(item?.start?.dateTime)
  if (Number.isNaN(start.getTime())) return undefined
  const title = String(item.summary ?? '제목 없는 일정').slice(0, 40)
  return `${dayName(start, now)} ${allDay ? '종일' : clock(start)} ${title}`
}

export function calendarNote(items, now) {
  const lines = (Array.isArray(items) ? items : []).map((item) => describe(item, now)).filter(Boolean)
  return lines.length
    ? ` 사용자의 구글 캘린더 일정(오늘부터 일주일): ${lines.join(', ')}. 일정을 물으면 이걸로 대답해.`
    : ' 사용자의 구글 캘린더에는 오늘부터 일주일 동안 일정이 없어.'
}

// start is local time 'YYYY-MM-DDTHH:MM'; undefined when anything is unusable.
export function eventBody({ title, start, minutes }) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(start))
  const summary = typeof title === 'string' ? title.trim().slice(0, 80) : ''
  const length = Number.isInteger(minutes) && minutes >= 5 && minutes <= 24 * 60 ? minutes : 60
  if (!match || !summary) return undefined
  const [y, mo, d, h, mi] = match.slice(1).map(Number)
  const begin = new Date(y, mo - 1, d, h, mi)
  if (Number.isNaN(begin.getTime()) || begin.getMonth() !== mo - 1 || h > 23 || mi > 59) return undefined
  return {
    summary,
    start: { dateTime: begin.toISOString() },
    end: { dateTime: new Date(begin.getTime() + length * 60000).toISOString() },
  }
}

const startMs = (item) => new Date(item?.start?.dateTime ?? `${item?.start?.date}T00:00`).getTime()

// request(host, path, { method, headers, body, onAbort }) resolves the parsed JSON body; onAbort is
// handed a function that ends the request early.
export function createCalendar({ request, config, now, sleep = async () => {}, log = () => {} }) {
  let note = ''
  let fetchedAt = -Infinity
  let triedAt = -Infinity
  let pending = []
  let items = []
  let inflight
  let knownIds // the calendars of the last list that could be read
  let byCalendar = new Map() // each calendar's events as last read
  let complete = false // false when the last read missed something: read again soon
  let hurried = false // a conversation is waiting for this read to end
  let enough = false // the events held will do for that conversation
  let abort // ends the request or pause under way; never set while an event is being added
  const known = () => now() - fetchedAt < STALE_MS
  // Seen on the device: a request right after boot, or right after another one, sometimes fails
  // without a status. Two more tries after a pause; a refused request (HTTP 4xx/5xx) is not retried.
  const once = async (host, path, options) => {
    if (hurried && enough) throw new Error('interrupted')
    try {
      return await request(host, path, { ...options, onAbort: (fn) => (abort = fn) })
    } finally {
      abort = undefined
    }
  }
  const again = async (...args) => {
    for (const pause of RETRY_PAUSES_MS) {
      try {
        return await once(...args)
      } catch (error) {
        if (hurried || String(error?.message).startsWith('HTTP ')) throw error
        log(`[openai-live] calendar retry (${error?.message || error?.name || 'no reply'})\n`)
        await new Promise((resolve) => {
          abort = resolve
          void sleep(pause).then(resolve)
        })
      }
    }
    return once(...args)
  }
  const sync = async () => {
    const began = now()
    enough = known()
    try {
      const token = (
        await again(TOKEN_HOST, '/token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: tokenBody(config),
        })
      )?.access_token
      if (typeof token !== 'string' || !token) throw new Error('no access token')
      const headers = { authorization: `Bearer ${token}` }
      const today = new Date(now())
      let added = false
      while (pending.length && !hurried) {
        await request(API_HOST, calendarPath(config.calendarId), {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify(pending[0]),
        })
        // Seen on the device: reading the events right after adding one fails every time, so a
        // new event joins the list already held; the next plain sync reads the real list again.
        items = [...items, pending[0]].sort((a, b) => startMs(a) - startMs(b))
        pending = pending.slice(1)
        added = true
        log('[openai-live] calendar event added\n')
      }
      if (!added || fetchedAt === -Infinity) {
        // One sync is a dozen requests and any of them can drop, so a calendar that cannot be
        // read now keeps what was read before instead of silently losing its events.
        let whole = true
        let ids = config.calendarId ? [config.calendarId] : undefined
        if (!ids) {
          try {
            ids = shownCalendars((await again(API_HOST, LIST_PATH, { headers }))?.items)
            knownIds = ids
          } catch (error) {
            // An older sign-in may lack the calendar-list permission; a dropped request looks the same here.
            // A refusal will not change by asking again; a dropped request with no list known might.
            whole = knownIds !== undefined || String(error?.message).startsWith('HTTP ')
            ids = knownIds ?? ['primary']
            log(
              `[openai-live] calendar list failed (${error?.message || error?.name || 'no reply'}): reading ${ids.length} known\n`,
            )
          }
        }
        const read = async (id) => (await again(API_HOST, eventsPath(today, id), { headers }))?.items ?? []
        const found = new Map([[ids[0] ?? 'primary', await read(ids[0] ?? 'primary')]])
        enough = true
        // A shared calendar that cannot be read is skipped; the user's own one must succeed.
        for (const id of ids.slice(1)) {
          try {
            found.set(id, await read(id))
          } catch {
            whole = false
            if (byCalendar.has(id)) found.set(id, byCalendar.get(id))
            log('[openai-live] calendar skipped one\n')
          }
        }
        byCalendar = found
        items = [...found.values()]
          .flat()
          .sort((a, b) => startMs(a) - startMs(b))
          .slice(0, MAX_EVENTS)
        fetchedAt = now()
        complete = whole
      }
      note = calendarNote(items, today)
      log(
        `[openai-live] calendar ok${complete ? '' : ' (partial, will read again)'} in ${Math.round((now() - began) / 1000)} s\n`,
      )
    } catch (error) {
      if (hurried) complete = false
      log(`[openai-live] calendar failed: ${error?.message || error?.name || 'no reply'}\n`)
    } finally {
      triedAt = now()
      inflight = undefined
      hurried = false
    }
  }
  return {
    refresh() {
      inflight ??= sync()
      return inflight
    },
    // A conversation is about to start and needs the network: a read under way ends now, or, with no
    // events known yet, right after the user's own calendar. Nothing known and nothing tried for
    // retryMs starts such a short read. What was missed shows in age().
    hurry(retryMs) {
      if (!inflight && (known() || now() - triedAt <= retryMs)) return Promise.resolve()
      const ended = this.refresh()
      hurried = true
      if (enough) abort?.()
      return ended
    },
    // 'queued', 'bad' (unusable time or title) or 'full'.
    add(event) {
      const body = eventBody(event)
      if (!body) return 'bad'
      if (pending.length >= MAX_PENDING) return 'full'
      pending = [...pending, body]
      return 'queued'
    },
    pending: () => pending.length,
    // How long ago the events were last read whole; Infinity before that, or after a read that missed something.
    age: () => (complete ? now() - fetchedAt : Infinity),
    // Counts only: the events themselves never go to the log.
    note() {
      const fresh = now() - fetchedAt < STALE_MS
      const age = fetchedAt === -Infinity ? 'never' : `${Math.round((now() - fetchedAt) / 60000)}m`
      log(`[openai-live] calendar note ${fresh ? `${items.length} events` : 'none'} age=${age}\n`)
      return fresh ? note : ''
    },
  }
}
