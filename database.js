import Database from 'better-sqlite3';

const db = new Database('./spawner-afk.sqlite');

db.exec(`
    CREATE TABLE IF NOT EXISTS spawners (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        emoji TEXT NOT NULL,
        name TEXT NOT NULL,
        UNIQUE(guild_id, name)
    );

    CREATE TABLE IF NOT EXISTS afk_panels (
        guild_id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS afk_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    minecraft_name TEXT NOT NULL,
    spawner_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS afk_config (
        guild_id TEXT PRIMARY KEY,
        customer_split REAL NOT NULL DEFAULT 0.8,
        day_average REAL
    );
`);

try {
    db.exec(`ALTER TABLE afk_requests ADD COLUMN thread_id TEXT;`);
} catch {}

try {
    db.exec(`ALTER TABLE afk_requests ADD COLUMN panel_message_id TEXT;`);
} catch {}

try {
    db.exec(`ALTER TABLE afk_requests ADD COLUMN claimed_by TEXT;`);
} catch {}

try {
    db.exec(`ALTER TABLE afk_requests ADD COLUMN paid INTEGER NOT NULL DEFAULT 0;`);
} catch {}

export default db;
