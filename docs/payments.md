# 支付与开通

Greenroom 仅使用 Creem 托管结账。站内不采集银行卡、钱包凭据或支付验证码。
支付方式由 Creem 按商品类型、买家地区和设备条件展示；钱包不是独立的 Greenroom 支付渠道。

## 商品与币种

- 商品与权益的唯一源头是 `worker/src/commercialization/catalog.js`。生成的前端目录与渠道商品必须一致。
- 当前 Creem 目录使用独立 USD 价格、含税结算，每次一件商品。
- CNY 与 USD 是两套独立定价，不按汇率换算。人民币结算未开放时，国内定价保持预览状态，不静默转为美元订单。
- 2026-09-17 直接查看 Greenroom 商店测试模式的新建商品表单：Currency 仅可选 USD、EUR；SEK 禁用，没有 CNY。
- 同日使用既有一次性沙盒商品、虚构买家和 China 账单地区进入付款方式页，实际看到 Alipay、Apple Pay 和 Google Pay。仅验证展示，没有支付。
- 支付宝的公开发布范围为一次性结账，不能据此承诺月付或年付自动续费支持支付宝。Apple Pay 能否实际使用仍受买家设备、钱包与银行卡条件限制。
- 不能把沙盒钱包展示、渠道配置就绪或接口成功视为真实付款及权益到账证明。

BYOK 永久授权按地区独立定价：中国大陆 ¥68，其他地区 US$9.99。当前 Creem 商户仅支持美元和欧元；人民币结账尚未接通，中国大陆保持 ¥68 预览，不自动转成美元订单。

## 接入与配置

| 配置 | 用途 |
| --- | --- |
| `PAY_CREEM_CHECKOUT_ENABLED` | 新建结账会话 |
| `PAY_CREEM_WEBHOOK_ENABLED` | 接收续费、退款及付款通知，与新销售解耦 |
| `PAY_CREEM_PORTAL_ENABLED` | 已有客户查看收据、更新支付方式和管理订阅，与新销售解耦 |
| `CREEM_CATALOG_JSON` | 全部当前付费 SKU 的 Creem product ID 映射 |
| `CREEM_LEGACY_CATALOG_JSON` | 仅用于履约 Creem 历史商品，不开放新销售 |
| `CREEM_TEST` | 沙盒与生产切换，必须同时使用对应凭据和商品目录 |
| `CREEM_API_KEY` | 仅服务端持有的 API 凭据 |
| `CREEM_WEBHOOK_SECRET` | 原始请求体验签密钥 |
| `COMMERCE_SIGNING_SECRET` | 账号、商品与结账意图的服务端签名 |

密钥只通过既有 secret 管理流程配置，不进入源码、命令参数、截图或日志。
生产回调地址为 `https://greenroom-api.ungetsu.net/api/pay/hook/creem`。

当前结账地址由服务端已配置 product ID 和供应商返回的 checkout ID 构建：

- 生产：`https://www.creem.io/checkout/<product-id>/<checkout-id>`。
- 沙盒：`https://www.creem.io/test/checkout/<product-id>/<checkout-id>`。

客户端同时校验 HTTPS、精确域名、路径、ID 形态与允许的查询参数；不能直接信任任意 `checkout_url`。
自定义域名和嵌入式结账未在本次启用，不能单改商户后台就认为产品已支持。

## 付款与权益

1. 客户端读取 `/api/pay/config`，只按真实配置决定商品是否可购买。
2. 登录用户调用 `/api/pay/checkout`。服务器校验商品资格并创建签名结账意图。
3. 用户在 Creem 托管页面支付，站内不渲染支付表单。
4. Creem 通知先读取原始请求体、验签，再解析事件。金额、币种、数量、商品与账号必须全部匹配。
5. 订单通过唯一账本入口开通，幂等键为 `UNIQUE(channel, ext_id)`；保留额度批次、年度分期发放及退款墓碑。
6. `/activate` 只按本人 `/api/pay/status` 返回的结果显示处理中、完成或退款，不因 URL 含 `paid=1` 就开通。
7. 客户门户、退款申请和原订单查询继续保留。暂停新销售不能阻止已有 Creem 客户取消续费。

未知结果不能当作失败后直接重新扣款。退款请求网络中断时保留待确认状态，防止重复退款；签名事件处理失败返回 503，保留重投机会。

## BYOK 永久授权与计量

本地实现已将模型费用与软件权益分开：有有效付费方案的账户可以使用自带模型连接，模型调用费用由对应服务商收取，不扣 Greenroom Credits；实时转写等平台服务仍使用原有额度规则。方案到期、退款审核、全额退款和争议会重新检查 BYOK 使用资格，不自动切回托管模型扣费。

`byok_lifetime` 为一次性 **中国大陆 ¥68、其他地区 US$9.99**的独立授权，不发放 Credits，不自动续费。当前美元商品采用含税价格；人民币收款须另接支持的渠道。正式 Creem 商品为 `prod_2y9KgLRfIbH14lYAlZhnwz`。许可在付款认领的同一 D1 事务中开通，重复回调不会重复发放；授权写入失败会回滚认领并保留重试。

七日内可申请退款，不适用 Credits 使用占比条件。退款等待期暂停该订单的 BYOK 资格，全额退款或拒付撤销该订单许可；其他有效方案或独立授权不受影响。退款后可重新购买。永久授权与原有托管方案分别保存，不改变原订阅的续订安排。持有有效永久授权的用户可购买现有 Credits 加油包，用于转写或主动切换到托管模型。

定价、开通确认、通知邮件与 Creem 封面使用独立 BYOK 光学灯具主视觉，来源见 `docs/assets/commerce/byok-artwork.txt`。

模型连接的生产启用条件见 [部署文档](../DEPLOYMENT.md#byok-rollout)。本地交互预览和模拟上游测试不等同于真实密钥调用、付款或权益到账。

## 旧渠道退役

旧渠道的新购入口、商品配置脚本、支付适配器、回调路由、站内支付 SDK 和订单号认领入口已移除。
`/pay` 旧书签安全跳转到 `/pricing`，不读取旧交易参数，不加载第三方支付脚本。

本次不删除历史订单、账本、迁移文件、商户账户或远端 secret。历史渠道订单仍可保留查询和人工退款审核，不再自动向旧渠道发请求。
发布前必须确认不存在仍依赖退役渠道的有效订阅或待处理退款；如有，先安排取消续费与退款的人工处理路径。

## 回归与验证

```sh
node scripts/check-pay.mjs
node scripts/check-payment-urls.mjs
node scripts/check-pay-flow.mjs
node scripts/check-commerce-provisioning.mjs
cd worker && npm run test:security
```

支付流程脚本运行真实生产模块、内存 SQLite 和虚构身份，拦截全部支付及模型上游，不产生真实交易。
覆盖商品资格、签名意图、金额与币种、重复事件、年度排期、退款与在途额度竞态、客户门户、退役渠道拒绝及测试/生产地址隔离。

商品配置使用 `node scripts/provision-commerce-catalog.mjs --provider creem --environment test --offline` 查看计划；默认 dry-run。生产写入必须有明确授权并通过工具的双重确认参数。
真实付款、退款和权益到账需另行验证，不能由本地测试替代。

## 本次外部依据

- Creem 2.0 官方公告：`https://creem.featurebase.app/en/changelog/creem-20-we-are-live-in-product-hunt`。
- 创建商品 API：`https://docs.creem.io/api-reference/endpoint/create-product`。
- 2026-09-17 Greenroom 商店测试模式的新建商品 Currency 下拉框与实际沙盒结账页。
