import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export type AppDb = DatabaseSync;

export interface DbHandle {
  db: AppDb;
  close(): void;
}

export function runMigrations(db: AppDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
      title TEXT NOT NULL DEFAULT '',
      office_phone TEXT NOT NULL DEFAULT '',
      mobile_phone TEXT NOT NULL DEFAULT '',
      ab_partner TEXT NOT NULL DEFAULT '',
      wechat_openid TEXT UNIQUE,
      wechat_unionid TEXT UNIQUE,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wechat_bind_tickets (
      ticket TEXT PRIMARY KEY,
      openid TEXT NOT NULL,
      unionid TEXT,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recurrence_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly')),
      schedule_day INTEGER NOT NULL DEFAULT 1,
      default_assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_type TEXT NOT NULL CHECK (task_type IN ('routine', 'adhoc', 'supervision')),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      due_date TEXT,
      assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      collaborator_ids TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'normal' CHECK (status IN ('normal', 'needs_coordination', 'delayed', 'pending_review', 'completed')),
      previous_status TEXT,
      issue_note TEXT NOT NULL DEFAULT '',
      remark TEXT NOT NULL DEFAULT '',
      frequency_label TEXT NOT NULL DEFAULT '单次',
      template_id INTEGER REFERENCES recurrence_templates(id) ON DELETE SET NULL,
      period_key TEXT,
      completed_at TEXT,
      completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(template_id, period_key)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      diff_json TEXT NOT NULL DEFAULT '{}',
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resource_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS resource_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES resource_categories(id) ON DELETE CASCADE,
      payload_type TEXT NOT NULL CHECK (payload_type IN ('link', 'content', 'file')),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      content_text TEXT NOT NULL DEFAULT '',
      storage_key TEXT,
      original_name TEXT,
      mime_type TEXT,
      size_bytes INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weekly_summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      title TEXT NOT NULL,
      rule_draft_text TEXT NOT NULL,
      final_text TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('rule', 'llm_polished')) DEFAULT 'rule',
      stats_json TEXT NOT NULL DEFAULT '{}',
      source_task_ids_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_wechat_bind_tickets_expires_at ON wechat_bind_tickets(expires_at);
    CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_task_type ON tasks(task_type);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee_id ON tasks(assignee_id);
    CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_resource_entries_cat ON resource_entries(category_id);
    CREATE INDEX IF NOT EXISTS idx_weekly_summaries_period ON weekly_summaries(period_start, period_end);
  `);
}

export function openDatabase(dbPath: string): DbHandle {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  runMigrations(db);
  return {
    db,
    close: () => db.close(),
  };
}
