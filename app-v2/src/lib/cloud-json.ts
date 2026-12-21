/* PostgreSQL 的 jsonb 不能表示 U+0000，也会拒绝不成对的 UTF-16 代理项。
   PDF、Word、网页正文和模型输出都属于外部文本，不能假定它们已经满足数据库文本约束。
   这里既守最终写库边界，也供文件导入入口提前清理；最终边界不能省，因为老存档里可能
   已经带着这些字符，而且职位、对话等入口不止一处。 */

/**
 * 清理 PostgreSQL text/jsonb 无法表示的字符。
 *
 * NUL 本身不可见，通常只是文件解析留下的分隔符，直接去掉；不成对的代理项不是合法的
 * Unicode 标量值，用替换字符显式保留它原本占过一个位置。合法的代理对（例如 emoji）
 * 原样保留。只处理真实字符，不会误伤用户输入的六个普通字符 `\u0000`。
 */
export function sanitizeCloudText(value: string): string {
  let needsCleaning = false;
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit === 0) {
      needsCleaning = true;
      break;
    }
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
      else {
        needsCleaning = true;
        break;
      }
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      needsCleaning = true;
      break;
    }
  }
  if (!needsCleaning) return value;

  let clean = "";
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit === 0) continue;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        clean += value[i] + value[i + 1];
        i++;
      } else {
        clean += "\ufffd";
      }
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      clean += "\ufffd";
    } else {
      clean += value[i];
    }
  }
  return clean;
}

function sanitizeCloudJsonValue(value: unknown, seen = new WeakMap<object, unknown>()): unknown {
  if (typeof value === "string") return sanitizeCloudText(value);
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const known = seen.get(value);
    if (known) return known;
    const clean: unknown[] = [];
    seen.set(value, clean);
    for (const item of value) clean.push(sanitizeCloudJsonValue(item, seen));
    return clean;
  }

  /* 同步契约里的对象都是普通 JSON 对象。Date 等带 toJSON 的对象交回 JSON.stringify，
     后面的 replacer 仍会清理它们最终产生的字符串。 */
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const known = seen.get(value);
  if (known) return known;
  /* 外部 JSON 可能真的有名为 __proto__ 的普通字段；空原型对象让它保持为数据，
     不会在净化过程中意外改写临时对象的原型。 */
  const clean = Object.create(null) as Record<string, unknown>;
  seen.set(value, clean);
  for (const [key, item] of Object.entries(value)) {
    const safeKey = sanitizeCloudText(key);
    if (Object.prototype.hasOwnProperty.call(clean, safeKey)) {
      throw new TypeError("云端写入内容包含清理后重名的字段");
    }
    clean[safeKey] = sanitizeCloudJsonValue(item, seen);
  }
  return clean;
}

/**
 * 云端 REST 写入统一走这里。JSON.stringify 的 replacer 会遍历所有值，包括对象、数组
 * 深处以及 toJSON 产生的字符串，因此现有老存档不需要用户删除或重新导入就能恢复同步。
 */
export function stringifyCloudJson(value: unknown): string {
  const json = JSON.stringify(sanitizeCloudJsonValue(value), (_key, item) =>
    typeof item === "string" ? sanitizeCloudText(item) : item
  );
  if (json === undefined) throw new TypeError("云端写入内容无法序列化");
  return json;
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => sameJsonValue(item, right[index]));
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every(
    (key) => Object.prototype.hasOwnProperty.call(rightRecord, key) && sameJsonValue(leftRecord[key], rightRecord[key])
  );
}

/**
 * 比较两份经过 PostgreSQL jsonb 往返的数据是否语义相同。
 *
 * jsonb 不承诺保留对象键的输入顺序；用 JSON.stringify 的字节结果比较，会把同一份
 * 已落库数据误判成不同。先走真实云端序列化边界，可同时对齐 undefined、toJSON 与
 * 非法 Unicode 的处理，再逐值比较；数组顺序仍然严格保留。
 */
export function sameCloudJson(left: unknown, right: unknown): boolean {
  return sameJsonValue(JSON.parse(stringifyCloudJson(left)), JSON.parse(stringifyCloudJson(right)));
}
