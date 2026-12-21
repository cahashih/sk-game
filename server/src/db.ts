import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface DbContext {
  db: DatabaseSync;
  dataDir: string;
  close: () => void;
}

export function openDatabase(dataDir: string): DbContext {
  const isMemory = dataDir === ':memory:';
  if (!isMemory) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = isMemory ? ':memory:' : path.join(dataDir, 'sk-game.sqlite');
  const db = new DatabaseSync(dbPath);

  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS player_saves (
      user_id TEXT PRIMARY KEY,
      rev INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS event_instances (
      event_id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      stadium_id TEXT NOT NULL,
      distance_id TEXT NOT NULL,
      lap_length_m INTEGER NOT NULL,
      rhythm TEXT NOT NULL,
      min_rank TEXT NOT NULL,
      starts_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL,
      finalized_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS event_attempts (
      event_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      attempt_token TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      player_name TEXT NOT NULL,
      avatar_url TEXT,
      suit_color_hex TEXT,
      face_id INTEGER,
      category TEXT NOT NULL,
      start_lane TEXT NOT NULL,
      pack_slot INTEGER,
      start_straight TEXT,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      finish_time_sec REAL,
      sprint_points INTEGER NOT NULL DEFAULT 0,
      splits_json TEXT,
      ghost_json TEXT,
      disqual_reason TEXT,
      final_rank INTEGER,
      percentile REAL,
      reward_tier TEXT,
      reward_coins INTEGER NOT NULL DEFAULT 0,
      reward_rating INTEGER NOT NULL DEFAULT 0,
      reward_trophy_id TEXT,
      reward_claimed_at INTEGER,
      PRIMARY KEY (event_id, user_id),
      FOREIGN KEY (event_id) REFERENCES event_instances(event_id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_event_instances_window
      ON event_instances(starts_at, ends_at);

    CREATE INDEX IF NOT EXISTS idx_event_attempts_board
      ON event_attempts(event_id, status, finish_time_sec);

    CREATE INDEX IF NOT EXISTS idx_event_attempts_user
      ON event_attempts(user_id, reward_claimed_at);
  `);

  return {
    db,
    dataDir,
    close: () => {
      try {
        db.close();
      } catch {
        // Ignore double close
      }
    },
  };
}
