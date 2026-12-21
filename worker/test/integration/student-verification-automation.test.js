import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  classifyChsiReport,
  processStudentVerificationQueue,
  reviewStudentBrowserReport,
} from "../../src/commercialization/student-verification-automation.js";
import {
  searchStudentInstitutions,
  submitStudentApplication,
} from "../../src/commercialization/student-verification.js";

const USER = "91919191-9191-4919-8919-919191919191";
const NOW = new Date(Date.now() + 10_000).toISOString();

function shiftedMonth(offset) {
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function chineseDate(value, day = "01") {
  const [year, month] = value.split("-");
  return `${year}年${month}月${day}日`;
}

function reportHtml({ school = "清华大学", captcha = false } = {}) {
  if (captcha) return "<html><body><h1>安全验证</h1><p>请输入验证码后继续</p></body></html>";
  return `<!doctype html><html><body>
    <h1>教育部学籍在线验证报告</h1>
    <table>
      <tr><th>院校</th><td>${school}</td></tr>
      <tr><th>入学日期</th><td>2023年09月01日</td></tr>
      <tr><th>预计毕业日期</th><td>2027年06月30日</td></tr>
      <tr><th>学籍状态</th><td>在籍（注册学籍）</td></tr>
    </table>
  </body></html>`;
}

function modernRecentGraduateReportHtml({
  school = "清华大学",
  enrollment = shiftedMonth(-48),
  graduation = shiftedMonth(-3),
  status = "毕业",
} = {}) {
  const item = (label, value) => `<div class="report-info-item"><div class="label">${label}</div><div class="value">${value}</div></div>`;
  return `<!doctype html><html><body>
    <h1>教育部学籍在线验证报告</h1>
    ${item("学校名称", school)}
    ${item("入学日期", chineseDate(enrollment))}
    ${item("学籍状态", status)}
    ${item("离校日期", chineseDate(graduation, "30"))}
    <div class="report-info-item"><div class="label">姓名</div><div class="value">测试隐私字段</div></div>
  </body></html>`;
}

function browser(html, status = 200, metaStatus = 200) {
  return {
    async quickAction(action, options) {
      expect(action).toBe("content");
      expect(options.url).toMatch(/^https:\/\/www\.chsi\.com\.cn\/xlcx\/bg\.do\?vcode=[A-Z0-9]{16}$/);
      expect(options.cacheTTL).toBe(0);
      expect(options.allowRequestPattern).toEqual(["^https://(?:[a-z0-9-]+\\.)*chsi\\.com\\.cn(?::443)?/"]);
      return new Response(JSON.stringify({
        success: status === 200,
        result: status === 200 ? html : undefined,
        errors: status === 200 ? undefined : [{ message: "temporary" }],
        meta: { status: metaStatus, title: "CHSI", finalUrl: options.url },
      }), { status, headers: { "content-type": "application/json" } });
    },
  };
}

async function application(fakeEnv, userId = USER) {
  const found = await searchStudentInstitutions(fakeEnv, { query: "清华大学", country: "CN" });
  expect(found.ok).toBe(true);
  const result = await submitStudentApplication(fakeEnv, { userId }, {
    institution_token: found.institutions[0].institution_token,
    enrollment_start_month: "2023-09",
    graduation_month: "2027-06",
    verification_method: "chsi",
    chsi_code: "ABCD1234EFGH5678",
  });
  expect(result.ok).toBe(true);
  return result.student;
}

async function recentGraduateApplication(fakeEnv, userId = USER) {
  const enrollment = shiftedMonth(-48);
  const graduation = shiftedMonth(-3);
  const found = await searchStudentInstitutions(fakeEnv, { query: "清华大学", country: "CN" });
  expect(found.ok).toBe(true);
  const result = await submitStudentApplication(fakeEnv, { userId }, {
    institution_token: found.institutions[0].institution_token,
    enrollment_start_month: enrollment,
    graduation_month: graduation,
    verification_method: "chsi",
    chsi_code: "ABCD1234EFGH5678",
  });
  expect(result.ok).toBe(true);
  expect(result.student.applicant_type).toBe("recent_graduate");
  return { student: result.student, enrollment, graduation };
}

function testEnv(overrides = {}) {
  return {
    DB: env.DB,
    APP_MODE: "staging",
    STUDENT_VERIFICATION_SECRET: "test-student-verification-secret-that-is-not-used-outside-tests",
    STUDENT_CHSI_AUTOMATION_ENABLED: "1",
    STUDENT_EMAIL_FROM: "verification@example.com",
    ADMIN_EMAILS: "admin@example.com",
    SITE_ORIGIN: "https://greenroom.ungetsu.net",
    STUDENT_EMAIL: { async send() {} },
    ...overrides,
  };
}

describe("CHSI automatic verification", () => {
  it("classifies an exact official report match without retaining report data", () => {
    const result = classifyChsiReport({
      html: reportHtml(),
      meta: { status: 200, finalUrl: "https://www.chsi.com.cn/xlcx/bg.do?vcode=ABCD1234EFGH5678" },
    }, {
      institution: "清华大学",
      applicant_type: "current",
      enrollment_start_month: "2023-09",
      expected_graduation_month: "2027-06",
    });
    expect(result).toEqual({ kind: "verified", code: "automatic-match", reportType: "enrollment" });
    expect(JSON.stringify(result)).not.toContain("教育部学籍在线验证报告");
  });

  it("does not treat a school name elsewhere on the report as an institution match", () => {
    const html = `${reportHtml({ school: "清华大学医学部" })}<p>说明：清华大学</p>`;
    const result = classifyChsiReport({
      html,
      meta: { status: 200, finalUrl: "https://www.chsi.com.cn/xlcx/bg.do?vcode=ABCD1234EFGH5678" },
    }, {
      institution: "清华大学",
      applicant_type: "current",
      enrollment_start_month: "2023-09",
      expected_graduation_month: "2027-06",
    });
    expect(result).toEqual({ kind: "manual", code: "institution-mismatch" });
  });

  it("accepts the current CHSI layout for a graduate within 12 months", () => {
    const enrollment = shiftedMonth(-48);
    const graduation = shiftedMonth(-3);
    const result = classifyChsiReport({
      html: modernRecentGraduateReportHtml({ enrollment, graduation }),
      meta: { status: 200, finalUrl: "https://www.chsi.com.cn/xlcx/bg.do?vcode=ABCD1234EFGH5678" },
    }, {
      institution: "清华大学",
      applicant_type: "recent_graduate",
      enrollment_start_month: enrollment,
      graduation_month: graduation,
    });
    expect(result).toEqual({ kind: "verified", code: "automatic-match", reportType: "enrollment" });
    expect(JSON.stringify(result)).not.toContain("测试隐私字段");
  });

  it("does not approve completion or ambiguous graduate statuses", () => {
    const enrollment = shiftedMonth(-48);
    const graduation = shiftedMonth(-3);
    const result = classifyChsiReport({
      html: modernRecentGraduateReportHtml({ enrollment, graduation, status: "结业" }),
      meta: { status: 200, finalUrl: "https://www.chsi.com.cn/xlcx/bg.do?vcode=ABCD1234EFGH5678" },
    }, {
      institution: "清华大学",
      applicant_type: "recent_graduate",
      enrollment_start_month: enrollment,
      graduation_month: graduation,
    });
    expect(result).toEqual({ kind: "manual", code: "study-status-mismatch" });
  });

  it("automatically approves only a complete exact match", async () => {
    const fake = testEnv({ CHSI_BROWSER: browser(reportHtml()) });
    const initial = await application(fake);
    expect(initial.verification_step).toBe("auto-checking");
    const result = await processStudentVerificationQueue(fake, { now: NOW, userId: USER, limit: 1 });
    expect(result.verified).toBe(1);
    const student = await env.DB.prepare("SELECT * FROM student_status WHERE user_id=?").bind(USER).first();
    const job = await env.DB.prepare("SELECT * FROM student_verification_job WHERE user_id=?").bind(USER).first();
    expect(student.status).toBe("verified");
    expect(student.reviewed_by).toBe("automatic:chsi");
    expect(job.status).toBe("complete");
    expect(job.outcome_code).toBe("automatic-match");
    expect(JSON.stringify(job)).not.toContain("清华大学");
  });

  it("sends captcha and mismatched reports to manual review without rejecting", async () => {
    const deliveries = [];
    const fake = testEnv({
      CHSI_BROWSER: browser(reportHtml({ captcha: true })),
      STUDENT_EMAIL: { async send(message) { deliveries.push(message); } },
    });
    await application(fake);
    const result = await processStudentVerificationQueue(fake, { now: NOW, userId: USER, limit: 1 });
    expect(result.manual).toBe(1);
    const student = await env.DB.prepare("SELECT status,verification_step FROM student_status WHERE user_id=?")
      .bind(USER).first();
    const job = await env.DB.prepare("SELECT * FROM student_verification_job WHERE user_id=?").bind(USER).first();
    expect(student.status).toBe("pending");
    expect(student.verification_step).toBe("manual-review");
    expect(job.outcome_code).toBe("captcha-required");
    expect(deliveries).toHaveLength(1);
    expect(JSON.stringify(deliveries[0])).not.toContain(USER);

    await processStudentVerificationQueue(fake, { now: NOW, userId: USER, limit: 1 });
    expect(deliveries).toHaveLength(1);
  });

  it("records the CHSI HTTP 412 automation challenge accurately", async () => {
    const challenge = `<!doctype html><html><head>
      <meta id="A2Kal8hczzgd" content="bounded-test-value">
      <script>window.$_ts={};</script>
    </head><body></body></html>`;
    const fake = testEnv({ CHSI_BROWSER: browser(challenge, 200, 412) });
    await application(fake);
    const result = await processStudentVerificationQueue(fake, { now: NOW, userId: USER, limit: 1 });
    expect(result.manual).toBe(1);
    const student = await env.DB.prepare("SELECT status,verification_step FROM student_status WHERE user_id=?")
      .bind(USER).first();
    const job = await env.DB.prepare("SELECT status,attempts,outcome_code FROM student_verification_job WHERE user_id=?")
      .bind(USER).first();
    expect(student).toMatchObject({ status: "pending", verification_step: "manual-review" });
    expect(job).toMatchObject({ status: "manual", attempts: 1, outcome_code: "browser-challenge" });
    expect(JSON.stringify(job)).not.toContain("bounded-test-value");
  });

  it("uses sanitized browser fields to verify and approve without retaining report text", async () => {
    const fake = testEnv();
    const { enrollment, graduation } = await recentGraduateApplication(fake);
    const result = await reviewStudentBrowserReport(fake, {
      userId: "admin-user",
      email: "admin@example.com",
    }, {
      user_id: USER,
      report_fields: {
        report_type: "enrollment",
        institution: "清华大学",
        enrollment_month: enrollment,
        graduation_month: graduation,
        status: "毕业",
        name: "must-not-be-used",
        report_text: "must-not-be-stored",
      },
    });
    expect(result.ok).toBe(true);
    const student = await env.DB.prepare(
      "SELECT status,review_note FROM student_status WHERE user_id=?",
    ).bind(USER).first();
    const job = await env.DB.prepare(
      "SELECT status,outcome_code FROM student_verification_job WHERE user_id=?",
    ).bind(USER).first();
    expect(student.status).toBe("verified");
    expect(job).toMatchObject({ status: "complete", outcome_code: "browser-assisted-match" });
    expect(JSON.stringify({ student, job })).not.toContain("must-not");
  });

  it("retries transient browser errors then escalates instead of auto-rejecting", async () => {
    const fake = testEnv({ CHSI_BROWSER: browser("", 503) });
    await application(fake);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await env.DB.prepare("UPDATE student_verification_job SET next_attempt_at=? WHERE user_id=?")
        .bind(NOW, USER).run();
      await processStudentVerificationQueue(fake, {
        now: new Date(new Date(NOW).getTime() + attempt * 60_000).toISOString(),
        userId: USER,
        limit: 1,
      });
    }
    const student = await env.DB.prepare("SELECT status,verification_step FROM student_status WHERE user_id=?")
      .bind(USER).first();
    const job = await env.DB.prepare("SELECT status,attempts,outcome_code FROM student_verification_job WHERE user_id=?")
      .bind(USER).first();
    expect(student.status).toBe("pending");
    expect(student.verification_step).toBe("manual-review");
    expect(job).toMatchObject({ status: "manual", attempts: 3, outcome_code: "retry-exhausted" });
  });
});
