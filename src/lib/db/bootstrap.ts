/**
 * Idempotent schema bootstrap. Kept in sync with schema.ts.
 * (Runs automatically on first DB access, locally and on Turso.)
 */
export const BOOTSTRAP_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS notebooks (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '📘',
    language TEXT NOT NULL DEFAULT 'en', syllabus_status TEXT NOT NULL DEFAULT 'none',
    syllabus_error TEXT, active_checkpoint_id TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sources (
    id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0, storage_url TEXT, raw_text TEXT,
    status TEXT NOT NULL DEFAULT 'uploaded', error TEXT, markdown TEXT, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sources_nb ON sources(notebook_id)`,
  `CREATE TABLE IF NOT EXISTS source_sections (
    id TEXT PRIMARY KEY, source_id TEXT NOT NULL, notebook_id TEXT NOT NULL,
    idx INTEGER NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sections_nb ON source_sections(notebook_id)`,
  `CREATE INDEX IF NOT EXISTS sections_src ON source_sections(source_id)`,
  `CREATE TABLE IF NOT EXISTS modules (
    id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL, idx INTEGER NOT NULL,
    title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS modules_nb ON modules(notebook_id)`,
  `CREATE TABLE IF NOT EXISTS checkpoints (
    id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL, module_id TEXT NOT NULL, idx INTEGER NOT NULL,
    title TEXT NOT NULL, objective TEXT NOT NULL, key_points TEXT NOT NULL DEFAULT '[]',
    section_ids TEXT NOT NULL DEFAULT '[]', mastery_criteria TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, mastered_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS checkpoints_nb ON checkpoints(notebook_id)`,
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL, checkpoint_id TEXT, role TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text', content TEXT NOT NULL DEFAULT '', meta TEXT,
    created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS messages_nb ON messages(notebook_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS checks (
    id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL, checkpoint_id TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'gate', question TEXT NOT NULL, expected_answer TEXT NOT NULL,
    rubric TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'text', status TEXT NOT NULL DEFAULT 'open',
    attempts INTEGER NOT NULL DEFAULT 0, hint_level INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS checks_nb ON checks(notebook_id)`,
  `CREATE TABLE IF NOT EXISTS boards (
    notebook_id TEXT NOT NULL, board_key TEXT NOT NULL, scene TEXT, updated_at INTEGER NOT NULL,
    PRIMARY KEY (notebook_id, board_key))`,
  `CREATE TABLE IF NOT EXISTS notes (
    notebook_id TEXT PRIMARY KEY, content TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS flashcards (
    id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL, checkpoint_id TEXT, front TEXT NOT NULL,
    back TEXT NOT NULL, origin TEXT NOT NULL DEFAULT 'ai', fsrs TEXT, due INTEGER NOT NULL,
    created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS flashcards_nb ON flashcards(notebook_id, due)`,
  `CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL, scope TEXT NOT NULL, title TEXT NOT NULL,
    questions TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS quizzes_nb ON quizzes(notebook_id)`,
  `CREATE TABLE IF NOT EXISTS quiz_attempts (
    id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL, notebook_id TEXT NOT NULL, answers TEXT NOT NULL,
    score REAL NOT NULL, total INTEGER NOT NULL, weak_checkpoint_ids TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];
