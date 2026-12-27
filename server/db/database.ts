import { DatabaseSync } from 'node:sqlite'
import { MIGRATIONS } from './migrations.ts'

export type Row = Record<string, any>

export class Database {
  readonly raw: DatabaseSync
  constructor (file: string) {
    this.raw = new DatabaseSync(file)
    this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;')
    this.migrate()
  }

  private migrate () {
    this.raw.exec('CREATE TABLE IF NOT EXISTS migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, applied_at INTEGER NOT NULL) STRICT')
    const applied = new Set(this.all('SELECT name FROM migrations').map(r => r.name))
    for (const known of applied) {
      if (!MIGRATIONS.some(m => m.name === known)) throw new Error(`La base de datos fue creada por una versión más nueva de la aplicación (migración ${known})`)
    }
    for (const m of MIGRATIONS) {
      if (applied.has(m.name)) continue
      this.transaction(() => {
        this.raw.exec(m.sql)
        this.run('INSERT INTO migrations (name, applied_at) VALUES (?, ?)', m.name, Date.now())
      })
    }
  }

  private statements = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  private stmt (sql: string) {
    let s = this.statements.get(sql)
    if (!s) this.statements.set(sql, s = this.raw.prepare(sql))
    return s
  }

  all (sql: string, ...params: any[]): Row[] { return this.stmt(sql).all(...params) as Row[] }
  get (sql: string, ...params: any[]): Row | undefined { return this.stmt(sql).get(...params) as Row | undefined }
  run (sql: string, ...params: any[]) { return this.stmt(sql).run(...params) }

  transaction<T> (fn: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.raw.exec('COMMIT')
      return result
    } catch (e) {
      this.raw.exec('ROLLBACK')
      throw e
    }
  }

  close () { this.raw.close() }
}
