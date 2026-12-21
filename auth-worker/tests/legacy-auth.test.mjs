import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { hash } from "bcryptjs";
import { client, startLab } from "../scripts/harness.mjs";
import { putRecord } from "../src/store.ts";

test("imported bcrypt credentials keep the old password, identity and data ownership", async () => {
  const lab = await startLab();
  try {
    const id = randomUUID();
    // This fixture is deliberately below the new-signup minimum length. A
    // migration must not apply a new signup policy to an existing password.
    const password = "Test!678";
    const encoded = await hash(password, 10);
    const now = Date.now();
    await lab.db.batch([
      lab.db.prepare('INSERT INTO "user" (id,name,email,emailVerified,createdAt,updatedAt,disabled,twoFactorEnabled) VALUES(?,?,?,?,?,?,0,0)')
        .bind(id, "Synthetic imported user", "imported@example.test", 1, now, now),
      lab.db.prepare('INSERT INTO "account" (id,userId,accountId,providerId,password,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?)')
        .bind(randomUUID(), id, id, "credential", encoded, now, now),
    ]);
    await putRecord(lab.db, id, { kind: "profile", key: "" }, { imported: true }, null);
    const user = client(lab.mf);
    const signed = await user.request("/api/auth/sign-in/email", { body: { email: "imported@example.test", password } });
    assert.equal(signed.response.status, 200);
    assert.equal(signed.data.user.id, id);
    const exported = await user.request("/api/workspace/export", { method: "GET" });
    assert.deepEqual(exported.data.rows[0].data, { imported: true });
    const cookie = user.cookie;
    assert.equal((await user.request("/api/auth/sign-out", { body: {} })).response.status, 200);
    assert.equal((await user.request("/api/workspace/export", { method: "GET", rawCookie: cookie })).response.status, 401);
    assert.equal((await user.request("/api/auth/sign-in/email", { body: { email: "imported@example.test", password: "incorrect" } })).response.status, 401);
    assert.equal((await lab.db.prepare('SELECT password FROM "account" WHERE userId=?').bind(id).first()).password, encoded);
  } finally {
    await lab.mf.dispose();
  }
});
