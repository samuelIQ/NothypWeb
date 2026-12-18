-- Nothyp D1 schema (ported from the MySQL dump; same table/column names).
-- NEW columns vs MySQL: users.cc, users.cont  (country/continent for Community scopes)
-- Run: npx wrangler d1 execute nothyp-db --remote --file=schema_d1.sql

CREATE TABLE IF NOT EXISTS users (
  user_id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL DEFAULT '',
  password TEXT NOT NULL,
  full_name TEXT NOT NULL,
  bio TEXT,
  profile_image TEXT DEFAULT '',
  cover_image TEXT,
  is_pro INTEGER DEFAULT 0,
  pro_expires_at TEXT,
  is_admin INTEGER DEFAULT 0,
  is_blocked INTEGER DEFAULT 0,
  category TEXT NOT NULL DEFAULT 'forex',
  birth_year INTEGER,
  age_changed_at TEXT,
  gender TEXT,
  cc TEXT,            -- NEW: ISO country, e.g. NG
  cont TEXT,          -- NEW: AF EU AS NA SA OC AN
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_users_cc ON users (cc);
CREATE INDEX IF NOT EXISTS idx_users_cont ON users (cont);

CREATE TABLE IF NOT EXISTS api_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  device_name TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS posts (
  post_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  image TEXT,
  category TEXT DEFAULT 'Career',
  quoteID INTEGER NOT NULL DEFAULT 0,
  is_boosted INTEGER DEFAULT 0,
  boost_expires_at TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_posts_user ON posts (user_id, post_id);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts (created_at);

CREATE TABLE IF NOT EXISTS likes (
  like_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, post_id INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, type TEXT DEFAULT 'like',
  UNIQUE (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_likes_post ON likes (post_id);
CREATE TABLE IF NOT EXISTS dislikes (
  dislike_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, post_id INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_dislikes_post ON dislikes (post_id);

CREATE TABLE IF NOT EXISTS comments (
  comment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, post_id INTEGER NOT NULL,
  parent_comment_id INTEGER,
  content TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  image TEXT DEFAULT '', voice_note TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments (post_id);
CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments (parent_comment_id);
CREATE TABLE IF NOT EXISTS comment_likes (
  comment_like_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, comment_id INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE (user_id, comment_id)
);
CREATE TABLE IF NOT EXISTS comment_dislikes (
  comment_dislike_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, comment_id INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE (user_id, comment_id)
);

CREATE TABLE IF NOT EXISTS followers (
  follower_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, follower_user_id INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE (user_id, follower_user_id)
);
CREATE TABLE IF NOT EXISTS haters (
  hater_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, hater_user_id INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE (user_id, hater_user_id)
);
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (blocker_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS notifications (
  notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, from_user_id INTEGER NOT NULL,
  type TEXT NOT NULL, post_id INTEGER, comment_id INTEGER,
  is_read INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications (user_id, is_read);

CREATE TABLE IF NOT EXISTS rate_limits (
  rl_key TEXT NOT NULL, window_start INTEGER NOT NULL, hits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (rl_key, window_start)
);
CREATE TABLE IF NOT EXISTS trends (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, hits INTEGER NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, icon TEXT, url TEXT NOT NULL,
  users_count INTEGER NOT NULL DEFAULT 0, is_trending INTEGER NOT NULL DEFAULT 0,
  trend_order INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS streams (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, image TEXT, url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1
);
-- Not yet ported (chat_*, stories, journal, traders, promo_*, pro_*, reports, admin tables):
-- add them in the next migration batches.
