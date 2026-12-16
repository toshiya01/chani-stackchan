// Things Stack-chan remembers between conversations: what the user asked it to
// remember ("…기억해") and facts about the user the model chose to keep on its own.
// "잊어버려" removes them. Kept as a JSON list in the device
// preferences, whose string limit (about 4000 bytes) sets the sizes below.

export const MAX_MEMORIES = 15
export const MAX_MEMORY_CHARS = 60

function parse(text) {
  try {
    const list = JSON.parse(text)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

const clean = (fact) => (typeof fact === 'string' ? fact.replace(/\s+/g, ' ').trim().slice(0, MAX_MEMORY_CHARS) : '')

export function createMemory({ read, write }) {
  let facts = [...new Set(parse(read()).map(clean).filter(Boolean))].slice(0, MAX_MEMORIES)
  const save = (next) => {
    facts = next
    write(JSON.stringify(facts))
  }
  return {
    // 'saved', 'known' (already there) or 'empty'. At the limit the oldest one makes room.
    add(fact) {
      const text = clean(fact)
      if (!text) return 'empty'
      if (facts.includes(text)) return 'known'
      save([...facts, text].slice(-MAX_MEMORIES))
      return 'saved'
    },
    // Removes every memory that contains the words; 'all' removes everything. Returns how many went.
    forget(words) {
      const text = clean(words)
      if (!text) return 0
      const kept = text === 'all' ? [] : facts.filter((fact) => !fact.includes(text))
      const removed = facts.length - kept.length
      if (removed) save(kept)
      return removed
    },
    list: () => [...facts],
  }
}

export function memoryNote(facts) {
  return facts.length
    ? ` 네가 기억하고 있는 것: ${facts.map((fact, i) => `${i + 1}) ${fact}`).join(' ')} 필요할 때 자연스럽게 써.`
    : ''
}
