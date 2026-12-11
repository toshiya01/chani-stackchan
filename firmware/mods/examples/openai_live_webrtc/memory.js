// Things the user asked Stack-chan to remember ("…기억해"). Nothing is saved
// unless the user asks; "잊어버려" removes it. Kept as a JSON list in the device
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
    // 'saved', 'known' (already there), 'full' or 'empty'.
    add(fact) {
      const text = clean(fact)
      if (!text) return 'empty'
      if (facts.includes(text)) return 'known'
      if (facts.length >= MAX_MEMORIES) return 'full'
      save([...facts, text])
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
    ? ` 사용자가 기억해 달라고 한 것: ${facts.map((fact, i) => `${i + 1}) ${fact}`).join(' ')} 필요할 때 자연스럽게 써.`
    : ''
}
