import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const q = async (sql, params) => (await pool.query(sql, params)).rows;

export const init = () => q(`
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'fan');
  CREATE TABLE IF NOT EXISTS balls (
    match_id TEXT, seq INT, game INT NOT NULL, data JSONB NOT NULL,
    PRIMARY KEY (match_id, seq));
  CREATE TABLE IF NOT EXISTS predictions (
    user_id INT REFERENCES users, match_id TEXT, game INT, innings INT,
    over_no INT, bucket TEXT, points INT NOT NULL DEFAULT 0,
    UNIQUE (user_id, match_id, game, innings, over_no));
  CREATE TABLE IF NOT EXISTS chat_messages (
    id SERIAL PRIMARY KEY, match_id TEXT NOT NULL, user_id INT REFERENCES users,
    user_name TEXT NOT NULL, text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  CREATE INDEX IF NOT EXISTS chat_messages_match_idx
    ON chat_messages (match_id, id DESC);
`);
