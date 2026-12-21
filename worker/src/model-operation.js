/** A workflow keeps one payer and one verified connection for its entire lifetime. */
export async function bindModelOperation(env, userId, operationId, connection) {
  const mode = connection ? "byok" : "platform";
  const revision = connection ? String(connection.revision) : null;
  const existing = await env.DB.prepare(
    "SELECT mode,connection_revision FROM model_operation_route WHERE user_id=? AND operation_id=?",
  ).bind(userId, operationId).first();
  if (!existing) {
    // Calls created before this route was introduced were paid by the platform.
    // A new BYOK preference cannot retroactively change their billing contract.
    await env.DB.prepare(
      "INSERT OR IGNORE INTO model_operation_route (user_id,operation_id,mode,connection_revision,created) " +
      "SELECT ?,?,CASE WHEN EXISTS (SELECT 1 FROM ai_operation WHERE user_id=? AND billing_operation_id=?) " +
      "THEN 'platform' ELSE ? END,CASE WHEN EXISTS (SELECT 1 FROM ai_operation WHERE user_id=? " +
      "AND billing_operation_id=?) THEN NULL ELSE ? END,?",
    ).bind(userId, operationId, userId, operationId, mode, userId, operationId, revision, new Date().toISOString()).run();
  }
  const route = existing || await env.DB.prepare(
    "SELECT mode,connection_revision FROM model_operation_route WHERE user_id=? AND operation_id=?",
  ).bind(userId, operationId).first();
  if (!route || route.mode !== mode || route.connection_revision !== revision) {
    const error = new Error("模型连接已变更，请重新发起操作；当前操作不会切换付费方式。");
    error.code = "model-connection-changed";
    error.status = 409;
    throw error;
  }
}
