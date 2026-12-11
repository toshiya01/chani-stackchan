// A small to-do list kept on the device ("할 일에 우유 사기 추가해", "할 일 뭐 있어?",
// "우유 사기 했어"). Saved as a JSON list in the device preferences, whose string
// limit (about 4000 bytes) sets the sizes below.

export const MAX_TODOS = 15
export const MAX_TODO_CHARS = 40

function parse(text) {
  try {
    const list = JSON.parse(text)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

const clean = (task) => (typeof task === 'string' ? task.replace(/\s+/g, ' ').trim().slice(0, MAX_TODO_CHARS) : '')

export function createTodos({ read, write }) {
  let tasks = [...new Set(parse(read()).map(clean).filter(Boolean))].slice(0, MAX_TODOS)
  const save = (next) => {
    tasks = next
    write(JSON.stringify(tasks))
  }
  return {
    // 'added', 'known' (already there), 'full' or 'empty'.
    add(task) {
      const text = clean(task)
      if (!text) return 'empty'
      if (tasks.includes(text)) return 'known'
      if (tasks.length >= MAX_TODOS) return 'full'
      save([...tasks, text])
      return 'added'
    },
    // Removes every task that contains the words; 'all' clears the list. Returns the removed tasks.
    done(words) {
      const text = clean(words)
      if (!text) return []
      const removed = text === 'all' ? tasks : tasks.filter((task) => task.includes(text))
      if (removed.length) save(tasks.filter((task) => !removed.includes(task)))
      return [...removed]
    },
    list: () => [...tasks],
  }
}

export function todoNote(tasks) {
  return tasks.length
    ? ` 사용자의 할 일 목록: ${tasks.map((task, i) => `${i + 1}) ${task}`).join(' ')} 할 일을 물으면 이걸로 대답해.`
    : ' 사용자의 할 일 목록은 비어 있어.'
}
