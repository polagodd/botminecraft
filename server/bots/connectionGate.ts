/** Espacia las conexiones a un mismo servidor para respetar su límite de conexiones (connection-throttle). */
export class ConnectionGate {
  private next = new Map<string, number>()
  private readonly spacing: () => number
  constructor (spacing: () => number) { this.spacing = spacing }

  /** Reserva el próximo turno y devuelve cuántos milisegundos hay que esperar. */
  reserve (host: string, port: number, now = Date.now()): number {
    for (const [k, t] of this.next) if (t <= now) this.next.delete(k)
    const key = `${host.toLowerCase()}:${port}`
    const at = Math.max(now, this.next.get(key) ?? 0)
    this.next.set(key, at + this.spacing())
    return at - now
  }
}
