// Notes from the user's own computer (Claude Code and other MCP clients): "빌드 끝났다고
// 말해 줘" → Chani starts talking and tells the user. Runs only when chani.json holds
// mcpToken (32+ characters); the host server then rejects requests without that Bearer token.
// The note text is never logged.
export const MCP_PORT = 8080
export const MAX_NOTE_CHARS = 200
const MIN_TOKEN_CHARS = 32

export function mcpToken(settings) {
  const token = typeof settings.mcpToken === 'string' ? settings.mcpToken.trim() : ''
  return token.length >= MIN_TOKEN_CHARS ? token : undefined
}

export function createNotifyTools({ speak, show, expressions }) {
  return [
    {
      name: 'notify',
      description: `Have Chani (the desk robot) say a short note to the user out loud, e.g. that a build or task finished. Korean works best. Optional expression: ${expressions.join(', ')}.`,
      parameters: [
        { name: 'message', type: 'string', description: 'What to tell the user', required: true },
        { name: 'expression', type: 'string', description: 'Face to show while telling', required: false },
      ],
      handler: async ({ message, expression } = {}) => {
        // Quotes would let the note end the instruction early.
        const note = typeof message === 'string' ? message.replace(/["“”]/g, "'").trim().slice(0, MAX_NOTE_CHARS) : ''
        if (!note) return 'Error: message is required'
        if (expressions.includes(expression)) show(expression)
        const said = await speak(`사용자 컴퓨터에서 온 알림이야: "${note}" 이 내용을 사용자에게 짧게 전해 줘.`)
        return said ? 'Chani told the user.' : 'Error: Chani could not start talking right now.'
      },
    },
  ]
}

// Starts the host MCP server when a token is set; returns whether it started.
export function startNotifyServer({ Modules, settings, speak, show, expressions, log }) {
  const token = mcpToken(settings)
  if (!token || !Modules.has('mcp-server')) return false
  try {
    // importNow hands back the default export, which is the server class.
    const MCPServerService = Modules.importNow('mcp-server')
    new MCPServerService({ port: MCP_PORT, token, tools: createNotifyTools({ speak, show, expressions }) })
    log(`[openai-live] mcp notify on port ${MCP_PORT}\n`)
    return true
  } catch (error) {
    log(`[openai-live] mcp notify failed to start: ${error?.message ?? error}\n`)
    return false
  }
}
