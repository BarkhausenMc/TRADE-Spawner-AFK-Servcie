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

    CREATE TABLE IF NOT EXISTS admin_panels (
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
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS afk_config (
        guild_id TEXT PRIMARY KEY,
        customer_split REAL NOT NULL DEFAULT 0.8,
        day_average REAL
    );

    CREATE TABLE IF NOT EXISTS log_channels (
        guild_id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        request_id INTEGER NOT NULL,
        afker_id TEXT NOT NULL,
        customer_id TEXT NOT NULL,
        customer_amount REAL,
        afker_amount REAL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS pending_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        request_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        amount INTEGER,
        new_amount INTEGER,
        new_pfand REAL,
        requested_by TEXT NOT NULL,
        customer_confirmed INTEGER NOT NULL DEFAULT 0,
        afker_confirmed INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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

try {
    db.exec(`ALTER TABLE afk_requests ADD COLUMN pfand_amount REAL;`);
} catch {}

try {
    db.exec(`ALTER TABLE afk_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'active';`);
} catch {}

try {
    db.exec(`ALTER TABLE spawners ADD COLUMN price REAL;`);
} catch {}

try {
    db.exec(`ALTER TABLE spawners ADD COLUMN min_amount INTEGER;`);
} catch {}

db.prepare(`
    UPDATE afk_requests
    SET status = 'active'
    WHERE status IS NULL OR status NOT IN ('active', 'returned')
`).run();

db.prepare(`
    UPDATE pending_changes
    SET status = 'rejected'
    WHERE status = 'pending'
      AND request_id IN (
          SELECT id FROM afk_requests WHERE status = 'returned'
      )
`).run();

export default db;
