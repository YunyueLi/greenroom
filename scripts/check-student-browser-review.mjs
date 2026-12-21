import assert from "node:assert/strict";
import { parseChsiBrowserReport } from "../app-v2/src/lib/student-chsi-report.ts";

const official = "https://www.chsi.com.cn/xlcx/bg.do?vcode=ABCD1234EFGH5678";
const result = parseChsiBrowserReport({
  finalUrl: official,
  text: `教育部学籍在线验证报告
学校名称
清华大学
入学日期
2022年09月01日
学籍状态
毕业
离校日期
2026年06月30日
姓名
不应上传的姓名
证件号码
110000000000000000`,
});
assert.equal(result.ok, true);
assert.deepEqual(result.ok && result.fields, {
  report_type: "enrollment",
  institution: "清华大学",
  enrollment_month: "2022-09",
  graduation_month: "2026-06",
  status: "毕业",
});
assert.equal(JSON.stringify(result).includes("不应上传的姓名"), false);
assert.equal(JSON.stringify(result).includes("110000000000000000"), false);

assert.deepEqual(parseChsiBrowserReport({
  finalUrl: official,
  text: "教育部学籍在线验证报告\n安全验证\n请完成滑动验证",
}), { ok: false, reason: "challenge" });

assert.deepEqual(parseChsiBrowserReport({
  finalUrl: "https://example.com/xlcx/bg.do",
  text: "教育部学籍在线验证报告",
}), { ok: false, reason: "invalid-page" });

console.log("student browser review: ok");
