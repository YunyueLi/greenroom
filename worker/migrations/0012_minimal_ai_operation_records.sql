-- Operational lifecycle rows must never be a second store for resumes, job
-- descriptions, conversations, image text, mail, or model/tool output.
ALTER TABLE ai_operation ADD COLUMN result_hash TEXT;
ALTER TABLE ai_operation ADD COLUMN result_summary TEXT;
ALTER TABLE assistant_tool_receipt ADD COLUMN result_hash TEXT;
ALTER TABLE assistant_tool_receipt ADD COLUMN result_summary TEXT;

-- 0011 has not promised durable content. Scrub any rows written during a staged
-- rollout before enabling the metadata-only runtime.
UPDATE ai_operation SET result=NULL WHERE result IS NOT NULL;
UPDATE assistant_tool_receipt SET result=NULL WHERE result IS NOT NULL;
ALTER TABLE ai_operation DROP COLUMN result;
ALTER TABLE assistant_tool_receipt DROP COLUMN result;

-- A provider may issue a new call id when the same turn is retried. The logical
-- tool effect is identified by tool + canonical argument hash, not that volatile
-- provider id, so completed writes cannot be repeated under a new call id.
-- 0011 originally keyed receipts by call_id, so a staged deployment may already
-- contain several rows for one logical effect. Collapse them before adding the
-- stronger index. A completed receipt is authoritative; otherwise prepared wins
-- because an uncertain write must never become retryable merely due to migration.
DELETE FROM assistant_tool_receipt
WHERE rowid IN (
  SELECT rowid
  FROM (
    SELECT
      rowid,
      ROW_NUMBER() OVER (
        PARTITION BY user_id,turn_id,tool_name,args_hash
        ORDER BY
          CASE state
            WHEN 'completed' THEN 5
            WHEN 'prepared' THEN 4
            WHEN 'canceled' THEN 3
            WHEN 'failed' THEN 2
            WHEN 'running' THEN 1
            ELSE 0
          END DESC,
          attempt DESC,
          updated DESC,
          call_id
      ) AS duplicate_rank
    FROM assistant_tool_receipt
  ) ranked
  WHERE duplicate_rank > 1
);
CREATE UNIQUE INDEX IF NOT EXISTS assistant_tool_receipt_by_effect
  ON assistant_tool_receipt (user_id,turn_id,tool_name,args_hash);
