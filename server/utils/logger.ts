type Level = 'info' | 'warn' | 'error'
function write (level: Level, msg: string, err?: unknown) {
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${msg}`
  const detail = err instanceof Error ? `\n${err.stack}` : err === undefined ? '' : ` ${String(err)}`
  ;(level === 'error' ? console.error : console.log)(line + detail)
}
export const logger = {
  info: (m: string) => write('info', m),
  warn: (m: string, e?: unknown) => write('warn', m, e),
  error: (m: string, e?: unknown) => write('error', m, e)
}
