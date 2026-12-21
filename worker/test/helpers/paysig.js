// 支付回调的真实测试签名。
//
// 为什么必须真签：故障注入要证的是「合法事件 + 处理失败 → 503」。用假签名测不到那条
// 路径——它会先在验签那一步落成 401，之后的 catch 分支压根不执行。
//
// 算法照 worker/src/index.js 的 creemVerify 与 paddleVerify 复刻：
//   Creem   HMAC-SHA256(secret, raw)          → hex，放 creem-signature 头
//   Paddle  HMAC-SHA256(secret, `${ts}:${raw}`) → hex，放 Paddle-Signature: ts=…;h1=…
const enc = new TextEncoder();

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

/** Creem 的一条合法回调请求。 */
export async function creemRequest(secret, payload) {
  const raw = JSON.stringify(payload);
  return {
    method: "POST",
    headers: { "content-type": "application/json", "creem-signature": await hmac(secret, raw) },
    body: raw,
  };
}

/** Paddle 的一条合法回调请求。ts 固定给个值，签的是 `${ts}:${raw}`。 */
export async function paddleRequest(secret, payload, ts = "1780000000") {
  const raw = JSON.stringify(payload);
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "Paddle-Signature": `ts=${ts};h1=${await hmac(secret, `${ts}:${raw}`)}`,
    },
    body: raw,
  };
}
