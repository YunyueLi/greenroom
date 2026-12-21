#!/usr/bin/env node
import { trustedPaymentUrl } from "../app-v2/src/lib/payment-url-policy.js";

const SITE = "https://greenroom.ungetsu.net";
const cases = [
  [true, "Creem 沙盒商品结账", "https://www.creem.io/test/checkout/prod_test/ch_test", "creem", "checkout"],
  [false, "拒绝伪造测试路径", "https://www.creem.io/testing/checkout/prod_test/ch_test", "creem", "checkout"],
  [false, "爱发电创作者方案页", "https://afdian.com/a/greenroom?tab=shop", "afdian", "checkout"],
  [false, "爱发电商品页", "https://www.afdian.com/item/fbd088681fec11eea4245254001e7c00", "afdian", "checkout"],
  [true, "Creem 生产商品结算", "https://www.creem.io/checkout/prod_2kFHPq8fZ7lhE2HrJBX1fV/ch_1bLLeYqah0murSBfj6uPCq", "creem", "checkout"],
  [true, "Creem 生产商品深色结算", "https://www.creem.io/checkout/prod_2kFHPq8fZ7lhE2HrJBX1fV/ch_1bLLeYqah0murSBfj6uPCq?theme=dark", "creem", "checkout"],
  [true, "Creem 客户门户", "https://creem.io/my-orders/login/abc_123-XYZ", "creem", "portal"],
  [false, "Paddle 站内结算", `${SITE}/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97&intent=ci_0123456789abcdef0123456789abcdef`, "paddle", "checkout"],
  [false, "Paddle App 站内结算回流", `${SITE}/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97&intent=ci_0123456789abcdef0123456789abcdef&return_to=%2Fapp%2Fsettings%2Fplan`, "paddle", "checkout"],
  [false, "Paddle 客户门户", "https://customer-portal.paddle.com/cpl_01j7zbyqs3vah3aafp4jf62qaw?action=overview&token=pga_header.payload_signature", "paddle", "portal"],
  [false, "拒绝 HTTP", "http://checkout.creem.io/ch_1QyIQDw9cbFWdA1ry5Qc6I", "creem", "checkout"],
  [false, "拒绝 Creem 已失效文档域名", "https://checkout.creem.io/ch_1QyIQDw9cbFWdA1ry5Qc6I?theme=dark", "creem", "checkout"],
  [false, "拒绝相对地址", "/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97", "paddle", "checkout"],
  [false, "拒绝伪后缀域名", "https://checkout.creem.io.evil.example/ch_1QyIQDw9cbFWdA1ry5Qc6I", "creem", "checkout"],
  [false, "拒绝供应商任意子域", "https://foo.creem.io/ch_1QyIQDw9cbFWdA1ry5Qc6I", "creem", "checkout"],
  [false, "拒绝 Creem 裸域商品结算", "https://creem.io/checkout/prod_2kFHPq8fZ7lhE2HrJBX1fV/ch_1bLLeYqah0murSBfj6uPCq", "creem", "checkout"],
  [false, "拒绝 Creem 商品结算缺少商品号", "https://www.creem.io/checkout/ch_1bLLeYqah0murSBfj6uPCq", "creem", "checkout"],
  [false, "拒绝 Creem 静态付款页冒充会话", "https://www.creem.io/payment/prod_2kFHPq8fZ7lhE2HrJBX1fV", "creem", "checkout"],
  [false, "拒绝 URL 用户信息", "https://evil.example@checkout.creem.io/ch_1QyIQDw9cbFWdA1ry5Qc6I", "creem", "checkout"],
  [false, "拒绝非默认端口", "https://checkout.creem.io:8443/ch_1QyIQDw9cbFWdA1ry5Qc6I", "creem", "checkout"],
  [false, "拒绝 Creem 任意路径", "https://checkout.creem.io/anything", "creem", "checkout"],
  [false, "拒绝 Creem 未批准主题", "https://checkout.creem.io/ch_1QyIQDw9cbFWdA1ry5Qc6I?theme=light", "creem", "checkout"],
  [false, "拒绝 Creem 额外查询参数", "https://checkout.creem.io/ch_1QyIQDw9cbFWdA1ry5Qc6I?theme=dark&next=https%3A%2F%2Fevil.example", "creem", "checkout"],
  [false, "拒绝 Creem 重复主题参数", "https://checkout.creem.io/ch_1QyIQDw9cbFWdA1ry5Qc6I?theme=dark&theme=dark", "creem", "checkout"],
  [false, "拒绝 Creem 商品结算额外查询参数", "https://www.creem.io/checkout/prod_2kFHPq8fZ7lhE2HrJBX1fV/ch_1bLLeYqah0murSBfj6uPCq?theme=dark&next=https%3A%2F%2Fevil.example", "creem", "checkout"],
  [false, "拒绝 Creem 用途错配", "https://creem.io/my-orders/login/abc123", "creem", "checkout"],
  [false, "拒绝爱发电作为门户", "https://afdian.com/a/greenroom", "afdian", "portal"],
  [false, "拒绝爱发电未批准查询参数", "https://afdian.com/a/greenroom?redirect=https://evil.example", "afdian", "checkout"],
  [false, "拒绝 Paddle 任意本站路径", `${SITE}/pricing?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97`, "paddle", "checkout"],
  [false, "拒绝 Paddle 任意供应商页面", "https://developer.paddle.com/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97", "paddle", "checkout"],
  [false, "拒绝 Paddle 缺少交易号", `${SITE}/pay?intent=ci_0123456789abcdef0123456789abcdef`, "paddle", "checkout"],
  [false, "拒绝 Paddle 缺少结算意图", `${SITE}/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97`, "paddle", "checkout"],
  [false, "拒绝 Paddle 结算来源错配", `https://preview.greenroom.ungetsu.net/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97`, "paddle", "checkout"],
  [false, "拒绝 Paddle 任意站内回流", `${SITE}/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97&intent=ci_0123456789abcdef0123456789abcdef&return_to=%2Fapp`, "paddle", "checkout"],
  [false, "拒绝 Paddle 绝对地址回流", `${SITE}/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97&intent=ci_0123456789abcdef0123456789abcdef&return_to=https%3A%2F%2Fevil.example`, "paddle", "checkout"],
  [false, "拒绝 Paddle 重复回流参数", `${SITE}/pay?_ptxn=txn_01m0xbj679p6tra7mt89y1ws97&intent=ci_0123456789abcdef0123456789abcdef&return_to=%2Fapp%2Fsettings%2Fplan&return_to=%2Fapp%2Fsettings%2Fplan`, "paddle", "checkout"],
  [false, "拒绝 Paddle 门户渠道错配", "https://customer-portal.paddle.com/cpl_01j7zbyqs3vah3aafp4jf62qaw?action=overview&token=pga_test", "creem", "portal"],
  [false, "拒绝 Paddle 门户缺少临时令牌", "https://customer-portal.paddle.com/cpl_01j7zbyqs3vah3aafp4jf62qaw?action=overview", "paddle", "portal"],
  [false, "拒绝编码斜杠绕过路径", "https://checkout.creem.io/ch_good%2Fevil", "creem", "checkout"],
  [false, "拒绝非法运行时渠道", "https://customer-portal.paddle.com/cpl_test?action=overview&token=pga_test", "bogus", "portal"],
  [false, "拒绝非法运行时用途", "https://creem.io/my-orders/login/abc123", "creem", "refund"],
];

const failures = [];
for (const [expected, label, value, channel, purpose] of cases) {
  const accepted = !!trustedPaymentUrl(value, channel, purpose, SITE);
  if (accepted !== expected) failures.push(`${label}：expected=${expected}, got=${accepted}`);
}

if (failures.length) {
  console.error(`支付跳转安全卡口不通过，共 ${failures.length} 处：\n\n${failures.map((x) => `  ✗ ${x}`).join("\n")}`);
  process.exit(1);
}
console.log(`支付跳转安全卡口通过：${cases.length} 个合法与恶意 URL 样本符合渠道和用途策略。`);
