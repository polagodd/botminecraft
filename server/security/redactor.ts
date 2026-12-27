const MASK = '••••••'
const AUTH_COMMAND = /(^|\s)(\/(?:[\w-]+:)?(?:login|l|log|register|reg|changepassword|changepw|cp|unregister|2fa|totp|premium)\s+)(\S.*)$/i

/** Elimina credenciales de cualquier texto antes de que llegue a logs, eventos o al navegador. */
export class Redactor {
  private secrets = new Set<string>()
  setSecrets (values: string[]) { this.secrets = new Set(values.filter(v => v.length > 0)) }

  redact (text: string): string {
    // Primero los más largos, para que un secreto contenido en otro no deje restos.
    for (const s of [...this.secrets].sort((a, b) => b.length - a.length)) text = text.split(s).join(MASK)
    return text
  }

  /** Para comandos salientes: oculta también los argumentos de comandos de autenticación conocidos. */
  redactCommand (text: string): string {
    return this.redact(text.replace(AUTH_COMMAND, (_, pre, cmd) => `${pre}${cmd}${MASK}`))
  }

  redactDeep<T> (value: T): T {
    if (typeof value === 'string') return this.redact(value) as T
    if (Array.isArray(value)) return value.map(v => this.redactDeep(v)) as T
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.redactDeep(v)])) as T
    return value
  }
}
