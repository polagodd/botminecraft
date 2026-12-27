/** Error esperado, con mensaje apto para mostrar al usuario. */
export class AppError extends Error {
  readonly status: number
  constructor (status: number, message: string) {
    super(message)
    this.name = 'AppError'
    this.status = status
  }
}
export const notFound = (what: string) => new AppError(404, `${what} no existe`)
export const errorText = (e: unknown) => e instanceof Error ? e.message : String(e)
