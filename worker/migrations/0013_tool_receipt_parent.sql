-- Bind each browser-side tool receipt to the server-owned user operation that
-- authorizes it. Existing v2 receipts predate this column; their parent was the
-- visible turn id. Standalone run receipts already used a `run:<turnId>` parent;
-- preserve that parent when it still exists so an in-flight deploy does not turn
-- its next renew/prepare call into a parent mismatch.
ALTER TABLE assistant_tool_receipt ADD COLUMN user_operation_id TEXT NOT NULL DEFAULT '';
UPDATE assistant_tool_receipt
SET user_operation_id=CASE
  WHEN EXISTS (
    SELECT 1 FROM ai_user_operation parent
    WHERE parent.user_id=assistant_tool_receipt.user_id
      AND parent.user_operation_id='run:' || assistant_tool_receipt.turn_id
  ) AND NOT EXISTS (
    SELECT 1 FROM ai_user_operation parent
    WHERE parent.user_id=assistant_tool_receipt.user_id
      AND parent.user_operation_id=assistant_tool_receipt.turn_id
  ) THEN 'run:' || turn_id
  ELSE turn_id
END
WHERE user_operation_id='';

CREATE INDEX IF NOT EXISTS assistant_tool_receipt_by_parent
  ON assistant_tool_receipt (user_id,user_operation_id,state);
