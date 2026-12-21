export type ModelProtocol = "chat_completions" | "responses" | "messages";
export const MODEL_PROVIDERS = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", protocol: "responses", docsUrl: "https://platform.openai.com/api-keys", logo: "/model-providers/openai.svg" },
  { id: "anthropic", name: "Claude", baseUrl: "https://api.anthropic.com/v1", protocol: "messages", docsUrl: "https://platform.claude.com/settings/keys", logo: "/model-providers/claude.svg" },
  { id: "gemini", name: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", protocol: "chat_completions", docsUrl: "https://aistudio.google.com/apikey", logo: "/model-providers/gemini.svg" },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", protocol: "chat_completions", docsUrl: "https://platform.deepseek.com/api_keys", logo: "/model-providers/deepseek.svg" },
  { id: "moonshot", name: "Kimi", baseUrl: "https://api.moonshot.cn/v1", protocol: "chat_completions", docsUrl: "https://platform.moonshot.cn/console/api-keys", logo: "/model-providers/kimi.svg" },
  { id: "qwen", name: "Qwen", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", protocol: "chat_completions", docsUrl: "https://bailian.console.aliyun.com/", logo: "/model-providers/qwen.svg" },
  { id: "glm", name: "GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4", protocol: "chat_completions", docsUrl: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys", logo: "/model-providers/glm.svg" },
  { id: "doubao", name: "豆包", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", protocol: "chat_completions", docsUrl: "https://console.volcengine.com/ark/", logo: "/model-providers/doubao.svg" },
  { id: "minimax", name: "MiniMax", baseUrl: "https://api.minimax.cn/v1", protocol: "chat_completions", docsUrl: "https://platform.minimax.io/user-center/basic-information/interface-key", logo: "/model-providers/minimax.svg" },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", protocol: "chat_completions", docsUrl: "https://openrouter.ai/settings/keys", logo: "/model-providers/openrouter.svg" },
  { id: "xai", name: "Grok", baseUrl: "https://api.x.ai/v1", protocol: "responses", docsUrl: "https://console.x.ai/", logo: "/model-providers/grok.svg" },
  { id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1", protocol: "chat_completions", docsUrl: "https://console.mistral.ai/", logo: "/model-providers/mistral.svg" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", protocol: "chat_completions", docsUrl: "https://console.groq.com/keys", logo: "/model-providers/groq.svg" },
  { id: "together", name: "Together AI", baseUrl: "https://api.together.xyz/v1", protocol: "chat_completions", docsUrl: "https://api.together.ai/settings/api-keys", logo: "/model-providers/together.svg" },
  { id: "siliconflow", name: "硅基流动", baseUrl: "https://api.siliconflow.cn/v1", protocol: "chat_completions", docsUrl: "https://cloud.siliconflow.cn/", logo: "/model-providers/siliconflow.svg" },
  { id: "nvidia", name: "NVIDIA", baseUrl: "https://integrate.api.nvidia.com/v1", protocol: "chat_completions", docsUrl: "https://build.nvidia.com/", logo: "/model-providers/nvidia.svg" },
  { id: "custom", name: "自定义", baseUrl: "", protocol: "chat_completions", docsUrl: "", logo: "" },
] as const;
export type ModelProviderId = typeof MODEL_PROVIDERS[number]["id"];
export const modelProvider = (id: string) => MODEL_PROVIDERS.find(provider => provider.id === id);
