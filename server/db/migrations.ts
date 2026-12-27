/** Cada entrada se aplica una única vez, en orden. Nunca editar una ya publicada: agregar otra al final. */
export const MIGRATIONS: { name: string; sql: string }[] = [
  {
    name: '001_initial',
    sql: `
      CREATE TABLE servers (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL,
        version TEXT NOT NULL, auth TEXT NOT NULL CHECK (auth IN ('offline','microsoft')),
        icon TEXT NOT NULL, defaults TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE bots (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL,
        auth TEXT NOT NULL CHECK (auth IN ('offline','microsoft')),
        server_id TEXT REFERENCES servers(id) ON DELETE SET NULL,
        host TEXT NOT NULL, port INTEGER NOT NULL, version TEXT NOT NULL,
        group_name TEXT, auto_start INTEGER NOT NULL DEFAULT 0,
        profile_name TEXT, profile_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE bot_plugins (
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, plugin_id TEXT NOT NULL,
        enabled INTEGER NOT NULL, config TEXT NOT NULL, PRIMARY KEY (bot_id, plugin_id)
      ) STRICT;
      CREATE TABLE presets (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, icon TEXT NOT NULL,
        builtin INTEGER NOT NULL, readonly INTEGER NOT NULL, plugins TEXT NOT NULL,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE stats (
        bot_id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
        deaths INTEGER NOT NULL DEFAULT 0, respawns INTEGER NOT NULL DEFAULT 0, uptime_ms INTEGER NOT NULL DEFAULT 0,
        disconnects INTEGER NOT NULL DEFAULT 0, reconnects INTEGER NOT NULL DEFAULT 0, sessions INTEGER NOT NULL DEFAULT 0,
        errors INTEGER NOT NULL DEFAULT 0, distance REAL NOT NULL DEFAULT 0, last_connected_at INTEGER
      ) STRICT;
      CREATE TABLE stats_hourly (
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, hour INTEGER NOT NULL,
        deaths INTEGER NOT NULL DEFAULT 0, respawns INTEGER NOT NULL DEFAULT 0, uptime_ms INTEGER NOT NULL DEFAULT 0,
        disconnects INTEGER NOT NULL DEFAULT 0, reconnects INTEGER NOT NULL DEFAULT 0, sessions INTEGER NOT NULL DEFAULT 0,
        errors INTEGER NOT NULL DEFAULT 0, distance REAL NOT NULL DEFAULT 0, PRIMARY KEY (bot_id, hour)
      ) STRICT;
      CREATE INDEX stats_hourly_hour ON stats_hourly(hour);
      CREATE TABLE events (
        id INTEGER PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        ts INTEGER NOT NULL, category TEXT NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL, data TEXT
      ) STRICT;
      CREATE INDEX events_bot ON events(bot_id, id);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE TABLE auth_cache (
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, cache_name TEXT NOT NULL,
        value TEXT NOT NULL, PRIMARY KEY (bot_id, cache_name)
      ) STRICT;`
  },
  {
    name: '002_sequences',
    sql: `
      CREATE TABLE sequences (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, server TEXT, steps TEXT NOT NULL,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      ) STRICT;`
  }
]
