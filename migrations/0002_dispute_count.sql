-- DECISION: the doc's "count dedupe cron" (milestone 9) — a daily job folds duplicate open disputes
-- (same prompt + normalized text) into one row, keeping the total in `count`.
ALTER TABLE disputes ADD COLUMN count INTEGER NOT NULL DEFAULT 1;
CREATE INDEX disputes_dedupe ON disputes(prompt_id, normalized, status);
-- Tracks which accepted dispute changes have been exported back to content/packs by content:pull.
ALTER TABLE answers ADD COLUMN source TEXT NOT NULL DEFAULT 'pack'; -- 'pack' | 'admin'
ALTER TABLE answers ADD COLUMN updated_at INTEGER;
