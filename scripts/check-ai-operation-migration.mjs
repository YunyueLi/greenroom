#!/usr/bin/env node
/* 在真实旧账本形状上顺序应用 0011–0013，锁住账务、最小化记录与父身份。 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const temp = mkdtempSync(join(tmpdir(), "gr-ai-migration-"));
const db = join(temp, "migration.sqlite");
const freshDb = join(temp, "fresh.sqlite");
const sqliteAt = (path, sql) => execFileSync("/usr/bin/sqlite3", [path], { input: sql, encoding: "utf8" }).trim();
const sqlite = (sql) => sqliteAt(db, sql);
const before = `
PRAGMA foreign_keys=OFF;
CREATE TABLE credit_balance (user_id TEXT PRIMARY KEY,balance INTEGER NOT NULL,updated TEXT NOT NULL);
CREATE TABLE credit_lot (
  id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,remaining INTEGER NOT NULL,
  expires_at TEXT,payment_channel TEXT,payment_ext_id TEXT
);
CREATE TABLE refund_request (user_id TEXT NOT NULL,status TEXT NOT NULL);
CREATE TABLE credit_reservation (
  request_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,action TEXT NOT NULL,amount INTEGER NOT NULL,
  state TEXT NOT NULL,at TEXT NOT NULL,updated TEXT NOT NULL,ref TEXT,reason TEXT
);
CREATE TABLE credit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,at TEXT NOT NULL,action TEXT NOT NULL,
  amount INTEGER NOT NULL,balance_after INTEGER NOT NULL,ref TEXT
);
CREATE TABLE credit_reservation_lot (request_id TEXT NOT NULL,lot_id INTEGER NOT NULL,amount INTEGER NOT NULL);
CREATE TABLE credit_lot_revoke (user_id TEXT NOT NULL,payment_channel TEXT,payment_ext_id TEXT);
`;
sqlite(before);
sqlite(readFileSync(join(ROOT, "worker", "migrations", "0011_ai_operation_lifecycle.sql"), "utf8"));
sqlite(`
INSERT INTO ai_user_operation
(user_id,user_operation_id,kind,state,billing_exempt,created,updated,expires_at)
VALUES ('u','run:legacy-run-turn','job','running',1,'2026-09-02T00:00:00Z','2026-09-02T00:00:00Z','2026-09-03T00:00:00Z');
INSERT INTO ai_operation
(user_id,operation_id,billing_operation_id,endpoint,action,request_hash,state,attempt,result,result_valid,created,updated,expires_at)
VALUES ('u','legacy-private-operation','legacy-private-operation','agent','chat','hash','completed',1,'private model output',1,
        '2026-09-02T00:00:00Z','2026-09-02T00:00:00Z','2026-09-03T00:00:00Z');
INSERT INTO assistant_tool_receipt
(user_id,turn_id,call_id,tool_name,args_hash,state,attempt,lease_owner,lease_expires_at,result,created,updated,expires_at)
VALUES ('u','legacy-private-turn','legacy-private-call','read_resume','hash','completed',1,'owner',
        '2026-09-03T00:00:00Z','private tool output','2026-09-02T00:00:00Z','2026-09-02T00:00:00Z','2026-09-03T00:00:00Z');
INSERT INTO assistant_tool_receipt
(user_id,turn_id,call_id,tool_name,args_hash,state,attempt,lease_owner,lease_expires_at,result,created,updated,expires_at)
VALUES ('u','legacy-private-turn','provider-retry-call','read_resume','hash','running',2,'other-owner',
        '2026-09-03T00:00:00Z','duplicate private tool output','2026-09-02T00:00:00Z','2026-09-02T00:01:00Z','2026-09-03T00:00:00Z');
INSERT INTO assistant_tool_receipt
(user_id,turn_id,call_id,tool_name,args_hash,state,attempt,lease_owner,lease_expires_at,result,created,updated,expires_at)
VALUES ('u','legacy-run-turn','legacy-run-turn:run:fixture:1','read_resume','run-hash','running',1,'run-owner',
        '2026-09-03T00:00:00Z',NULL,'2026-09-02T00:00:00Z','2026-09-02T00:00:00Z','2026-09-03T00:00:00Z');
`);
sqlite(readFileSync(join(ROOT, "worker", "migrations", "0012_minimal_ai_operation_records.sql"), "utf8"));
sqlite(readFileSync(join(ROOT, "worker", "migrations", "0013_tool_receipt_parent.sql"), "utf8"));
sqliteAt(freshDb, readFileSync(join(ROOT, "worker", "schema.sql"), "utf8"));
sqlite(`
INSERT INTO credit_balance VALUES ('u',10,'2026-09-02T00:00:00Z');
INSERT INTO credit_lot (user_id,remaining,expires_at,payment_channel,payment_ext_id)
VALUES ('u',10,NULL,'test','lot');

INSERT INTO credit_reservation (request_id,user_id,action,amount,state,at,updated,ref)
VALUES ('legacy-settle','u','chat',1,'pending','2026-09-02T00:00:00Z','2026-09-02T00:00:00Z','legacy');
INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref,reservation_id)
VALUES ('u','2026-09-02T00:00:00Z','chat',-1,9,'reserve:legacy','legacy-settle');
UPDATE credit_reservation SET state='settled' WHERE request_id='legacy-settle' AND state='reserved';
UPDATE credit_reservation SET state='settled' WHERE request_id='legacy-settle' AND state='reserved';

INSERT INTO credit_reservation (request_id,user_id,action,amount,state,at,updated,ref)
VALUES ('legacy-release','u','chat',1,'pending','2026-09-02T00:01:00Z','2026-09-02T00:01:00Z','legacy');
INSERT INTO credit_ledger (user_id,at,action,amount,balance_after,ref,reservation_id)
VALUES ('u','2026-09-02T00:01:00Z','chat',-1,8,'reserve:legacy','legacy-release');
UPDATE credit_reservation SET state='released' WHERE request_id='legacy-release' AND state='reserved';
UPDATE credit_reservation SET state='released' WHERE request_id='legacy-release' AND state='reserved';

INSERT INTO credit_reservation
(request_id,user_id,action,amount,state,at,updated,ref,operation_id,attempt,billing_version)
VALUES ('v2-settle','u','chat',1,'pending','2026-09-02T00:02:00Z','2026-09-02T00:02:00Z','v2','turn-v2',1,2);
UPDATE credit_reservation SET state='settled' WHERE request_id='v2-settle' AND state='reserved';
UPDATE credit_reservation SET state='settled' WHERE request_id='v2-settle' AND state='reserved';
`);

const rows = JSON.parse(execFileSync("/usr/bin/sqlite3", ["-json", db], {
  input: `
SELECT
 (SELECT COUNT(*) FROM pragma_table_info('assistant_tool_receipt') WHERE name IN ('attempt','lease_owner','lease_expires_at')) AS lease_columns,
 (SELECT COUNT(*) FROM pragma_table_info('ai_operation') WHERE name='billing_action') AS billing_action_columns,
 (SELECT COUNT(*) FROM pragma_table_info('ai_operation') WHERE name='result') AS operation_body_columns,
 (SELECT COUNT(*) FROM pragma_table_info('assistant_tool_receipt') WHERE name='result') AS receipt_body_columns,
 (SELECT COUNT(*) FROM pragma_table_info('ai_operation') WHERE name IN ('result_hash','result_summary')) AS operation_metadata_columns,
 (SELECT COUNT(*) FROM pragma_table_info('assistant_tool_receipt') WHERE name IN ('result_hash','result_summary')) AS receipt_metadata_columns,
 (SELECT COUNT(*) FROM pragma_table_info('assistant_tool_receipt') WHERE name='user_operation_id') AS receipt_parent_columns,
 (SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='assistant_tool_receipt_by_effect') AS logical_receipt_indexes,
 (SELECT COUNT(*) FROM assistant_tool_receipt WHERE user_id='u' AND turn_id='legacy-private-turn' AND tool_name='read_resume' AND args_hash='hash') AS logical_receipt_rows,
 (SELECT COUNT(*) FROM assistant_tool_receipt WHERE user_id='u' AND turn_id='legacy-private-turn' AND call_id='legacy-private-call' AND state='completed') AS canonical_completed_receipts,
 (SELECT COUNT(*) FROM assistant_tool_receipt WHERE user_id='u' AND turn_id='legacy-run-turn' AND user_operation_id='run:legacy-run-turn') AS run_receipt_parent_rows,
 (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('ai_operation','ai_user_operation','assistant_tool_receipt')) AS lifecycle_tables,
 (SELECT COUNT(*) FROM credit_ledger WHERE reservation_id='legacy-settle') AS legacy_settle_rows,
 (SELECT COALESCE(SUM(amount),0) FROM credit_ledger WHERE reservation_id='legacy-settle') AS legacy_settle_amount,
 (SELECT COUNT(*) FROM credit_ledger WHERE reservation_id='legacy-release') AS legacy_release_rows,
 (SELECT COALESCE(SUM(amount),0) FROM credit_ledger WHERE reservation_id='legacy-release') AS legacy_release_amount,
 (SELECT COUNT(*) FROM credit_ledger WHERE reservation_id='v2-settle') AS v2_settle_rows,
 (SELECT COALESCE(SUM(amount),0) FROM credit_ledger WHERE reservation_id='v2-settle') AS v2_settle_amount,
 (SELECT balance FROM credit_balance WHERE user_id='u') AS balance;
`,
  encoding: "utf8",
}))[0];

const fresh = JSON.parse(execFileSync("/usr/bin/sqlite3", ["-json", freshDb], {
  input: `
SELECT
 (SELECT COUNT(*) FROM pragma_table_info('ai_operation') WHERE name='billing_action') AS billing_action_columns,
 (SELECT COUNT(*) FROM pragma_table_info('ai_operation') WHERE name='result') AS operation_body_columns,
 (SELECT COUNT(*) FROM pragma_table_info('assistant_tool_receipt') WHERE name='result') AS receipt_body_columns,
 (SELECT COUNT(*) FROM pragma_table_info('ai_operation') WHERE name IN ('result_hash','result_summary')) AS operation_metadata_columns,
 (SELECT COUNT(*) FROM pragma_table_info('assistant_tool_receipt') WHERE name IN ('result_hash','result_summary')) AS receipt_metadata_columns,
 (SELECT COUNT(*) FROM pragma_table_info('assistant_tool_receipt') WHERE name='user_operation_id') AS receipt_parent_columns,
 (SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='assistant_tool_receipt_by_effect') AS logical_receipt_indexes,
 (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('ai_operation','ai_user_operation','assistant_tool_receipt')) AS lifecycle_tables;
`,
  encoding: "utf8",
}))[0];

const expected = {
  lease_columns: 3,
  billing_action_columns: 1,
  operation_body_columns: 0,
  receipt_body_columns: 0,
  operation_metadata_columns: 2,
  receipt_metadata_columns: 2,
  receipt_parent_columns: 1,
  logical_receipt_indexes: 1,
  logical_receipt_rows: 1,
  canonical_completed_receipts: 1,
  run_receipt_parent_rows: 1,
  lifecycle_tables: 3,
  legacy_settle_rows: 1,
  legacy_settle_amount: -1,
  legacy_release_rows: 2,
  legacy_release_amount: 0,
  v2_settle_rows: 1,
  v2_settle_amount: -1,
  balance: 8,
};
const failures = Object.entries(expected).filter(([key, value]) => rows[key] !== value);
for (const [key, value] of Object.entries(expected)) {
  console.log(`  ${rows[key] === value ? "✓" : "✗"} ${key} = ${rows[key]}（预期 ${value}）`);
}
for (const [key, value] of Object.entries({
  billing_action_columns: 1,
  operation_body_columns: 0,
  receipt_body_columns: 0,
  operation_metadata_columns: 2,
  receipt_metadata_columns: 2,
  receipt_parent_columns: 1,
  logical_receipt_indexes: 1,
  lifecycle_tables: 3,
})) {
  console.log(`  ${fresh[key] === value ? "✓" : "✗"} fresh_${key} = ${fresh[key]}（预期 ${value}）`);
  if (fresh[key] !== value) failures.push([`fresh_${key}`, value]);
}
rmSync(temp, { recursive: true, force: true });
if (failures.length) process.exit(1);
console.log("\n0011–0013 迁移回归通过：旧账本只结算一次，工具收据绑定稳定父操作，执行记录只保留最小元数据。\n");
