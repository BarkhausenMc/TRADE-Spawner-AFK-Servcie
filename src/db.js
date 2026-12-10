import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, "spawner-afk.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS spawner_types (
    name TEXT PRIMARY KEY COLLATE NOCASE,
    revenue_per_hour REAL NOT NULL
  );

  CREATE TABLE IF NOT EXISTS afk_tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id TEXT NOT NULL,
    ingame_name TEXT NOT NULL,
    spawner_name TEXT NOT NULL,
    amount INTEGER NOT NULL,
    customer_share REAL NOT NULL,
    team_share REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    thread_id TEXT,
    claimed_by TEXT,
    closed_by TEXT,
    close_reason TEXT,
    created_at TEXT NOT NULL,
    claimed_at TEXT,
    closed_at TEXT
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_open_ticket
    ON afk_tickets (customer_id, spawner_name)
    WHERE status IN ('open', 'claimed');
`);

const stmtGetSetting = db.prepare("SELECT value FROM settings WHERE key = ?");
const stmtSetSetting = db.prepare(
  "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
);

export function getSetting(key, fallback) {
  const row = stmtGetSetting.get(key);
  return row ? JSON.parse(row.value) : fallback;
}

export function setSetting(key, value) {
  stmtSetSetting.run(key, JSON.stringify(value));
}

export function getSplit() {
  return getSetting("split", { customer: 70, team: 30 });
}

export function setSplit(customerPct, teamPct) {
  setSetting("split", { customer: customerPct, team: teamPct });
}

export function getHoursPerDay() {
  return getSetting("hours_per_day", 24);
}

export function setHoursPerDay(hours) {
  setSetting("hours_per_day", hours);
}

export function getPanelMessageId() {
  return getSetting("panel_message_id", null);
}

export function setPanelMessageId(messageId, channelId) {
  setSetting("panel_message_id", messageId);
  setSetting("panel_channel_id", channelId);
}

export function getPanelChannelId() {
  return getSetting("panel_channel_id", null);
}

export function listSpawners() {
  return db
    .prepare("SELECT name, revenue_per_hour AS revenuePerHour FROM spawner_types ORDER BY name COLLATE NOCASE")
    .all();
}

export function getSpawner(name) {
  return db
    .prepare("SELECT name, revenue_per_hour AS revenuePerHour FROM spawner_types WHERE name = ? COLLATE NOCASE")
    .get(name);
}

export function upsertSpawner(name, revenuePerHour) {
  db.prepare(
    "INSERT INTO spawner_types (name, revenue_per_hour) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET revenue_per_hour = excluded.revenue_per_hour"
  ).run(name, revenuePerHour);
}

export function removeSpawner(name) {
  return db.prepare("DELETE FROM spawner_types WHERE name = ? COLLATE NOCASE").run(name).changes > 0;
}

export function createTicket({ customerId, ingameName, spawnerName, amount, customerShare, teamShare, threadId }) {
  const now = new Date().toISOString();
  const res = db
    .prepare(
      "INSERT INTO afk_tickets (customer_id, ingame_name, spawner_name, amount, customer_share, team_share, status, thread_id, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)"
    )
    .run(customerId, ingameName, spawnerName, amount, customerShare, teamShare, threadId, now);
  return db.prepare("SELECT * FROM afk_tickets WHERE id = ?").get(res.lastInsertRowid);
}

export function getOpenTicketByCustomerAndSpawner(customerId, spawnerName) {
  return db
    .prepare(
      "SELECT * FROM afk_tickets WHERE customer_id = ? AND spawner_name = ? COLLATE NOCASE AND status IN ('open', 'claimed')"
    )
    .get(customerId, spawnerName);
}

export function getTicketByThreadId(threadId) {
  return db.prepare("SELECT * FROM afk_tickets WHERE thread_id = ?").get(threadId);
}

export function claimTicket(threadId, claimedBy) {
  const now = new Date().toISOString();
  db.prepare("UPDATE afk_tickets SET status = 'claimed', claimed_by = ?, claimed_at = ? WHERE thread_id = ?").run(
    claimedBy,
    now,
    threadId
  );
  return getTicketByThreadId(threadId);
}

export function closeTicket(threadId, closedBy, closeReason) {
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE afk_tickets SET status = 'closed', closed_by = ?, close_reason = ?, closed_at = ? WHERE thread_id = ?"
  ).run(closedBy, closeReason, now, threadId);
  return getTicketByThreadId(threadId);
}

export function getHistory(limit = 10) {
  return db.prepare("SELECT * FROM afk_tickets WHERE status = 'closed' ORDER BY closed_at DESC LIMIT ?").all(limit);
}

export default db;
