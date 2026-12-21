# prompts

`tasks.json` 是产品层话术的唯一源头，由托管 Worker 的 `/api/gen`、`/api/agent` 渲染，前端只交结构化材料、不写话术。仓库不提供第二套可运行的提示词或模型后端。纪律、结构与校验方式见 [docs/prompt-registry.md](../docs/prompt-registry.md)；构建产物有没有话术残留由 `scripts/check-prompts.mjs` 把关。
