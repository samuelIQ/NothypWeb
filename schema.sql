CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(40) NOT NULL,
  pass_hash CHAR(64) NOT NULL,
  salt CHAR(32) NOT NULL,
  cc CHAR(2) NOT NULL,
  cont CHAR(2) NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at BIGINT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  parent_id INTEGER NULL,
  cc CHAR(2) NOT NULL,
  cont CHAR(2) NOT NULL,
  body VARCHAR(500) NOT NULL,
  likes INT NOT NULL DEFAULT 0,
  dislikes INT NOT NULL DEFAULT 0,
  quotes INT NOT NULL DEFAULT 0,
  score INTEGER GENERATED ALWAYS AS (likes + quotes - dislikes) STORED,
  created_at BIGINT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES posts(id) ON DELETE SET NULL
);
CREATE TABLE reactions (
  user_id INTEGER NOT NULL,
  post_id INTEGER NOT NULL,
  value TINYINT NOT NULL,
  PRIMARY KEY (user_id, post_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX posts_cc ON posts (cc, score);
CREATE INDEX posts_cont ON posts (cont, cc, score);
CREATE INDEX posts_parent ON posts (parent_id, id);
CREATE INDEX posts_user ON posts (user_id, id);
