// Explicit real-model regression using synthetic materials only. No workspace writes.
// node worker/test/evaluations/chat-language.mjs [--live]
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const require = createRequire(resolve(root, 'app-v2/package.json'));
const { build } = require('esbuild');
const source = readFileSync(resolve(root, 'worker/src/index.js'), 'utf8');
const built = await build({ stdin: { contents: source + '\nexport { render, agentTools, upstreamOpts, TASKS };', resolveDir: resolve(root, 'worker/src') }, bundle: true, write: false, format: 'esm', platform: 'neutral' });
const worker = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
const spec = worker.TASKS.agents.console;
const system = worker.render(spec.system, {});
const tools = worker.agentTools(['create_opportunity'], {});
const sourceNames = ['示例科技', 'AI 产品经理'];
const jd = '示例科技招聘 AI 产品经理：负责需求分析与产品迭代，要求三年产品经验，熟悉 AI 工具，有千万级 DAU 产品经验优先。';
const cases = [
  { id: 'zh-jd', text: jd, lang: 'zh' },
  { id: 'english-jd-chinese-ui', text: 'Example Labs — AI Product Manager. Responsibilities: product discovery and roadmap. Requirements: three years of product experience and familiarity with AI tools.', lang: 'zh' },
  { id: 'english-history-chinese-question', text: '帮我把这条岗位保存下来：' + jd, lang: 'zh', history: [{ role: 'user', content: '看看岗位' }, { role: 'assistant', content: "I'll save this opportunity first, then look at how it lines up with your background." }] },
  { id: 'explicit-english', text: 'Please reply in English and save this job: ' + jd, lang: 'en' },
];
const live = process.argv.includes('--live');
const selected = process.argv.find(arg => arg.startsWith('--case='))?.slice(7);
if (selected) assert(cases.some(c => c.id === selected), 'Unknown case');
const key = live ? (process.env.GR_MODEL_KEY?.trim() || readFileSync(resolve(homedir(), '.config/greenroom/model-key'), 'utf8').trim()) : '';
const target = { base: 'https://api.deepseek.com', model: process.env.GR_MODEL_NAME || 'deepseek-flash', key, wire: 'openai', providers: null };
function checkLanguage(text, lang, label) {
  if (!text?.trim()) return;
  if (lang === 'en') {
    const prose = sourceNames.reduce((value, name) => value.replaceAll(name, ''), text);
    assert(!/\p{Script=Han}/u.test(prose), label + ': unexpected Chinese outside source names');
  }
  else {
    assert(/\p{Script=Han}/u.test(text), label + ': missing Chinese');
    assert(!/\b[A-Za-z]+(?:[ ,'-]+[A-Za-z]+){7,}[.!?]/u.test(text), label + ': English sentence');
  }
}
async function round(messages, available) {
  const response = await fetch(target.base + '/chat/completions', {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: target.model, messages: [{ role: 'system', content: system }, ...messages], temperature: spec.temperature, max_tokens: 700, stream: true, ...(available.length ? { tools: available, tool_choice: 'auto' } : {}), ...worker.upstreamOpts(target) }),
    signal: AbortSignal.timeout(60000),
  });
  assert(response.ok, 'Model HTTP ' + response.status);
  const text = await response.text();
  const calls = new Map();
  let content = '';
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:') || line.slice(5).trim() === '[DONE]') continue;
    const event = JSON.parse(line.slice(5));
    const delta = event.choices?.[0]?.delta;
    content += delta?.content || '';
    for (const part of delta?.tool_calls || []) {
      const call = calls.get(part.index) || { id: '', type: 'function', function: { name: '', arguments: '' } };
      if (part.id) call.id = part.id;
      call.function.name += part.function?.name || '';
      call.function.arguments += part.function?.arguments || '';
      calls.set(part.index, call);
    }
  }
  return { role: 'assistant', content, ...(calls.size ? { tool_calls: [...calls.values()] } : {}) };
}
assert(!system.includes('{{'), 'Unresolved prompt fragments');
assert.equal(tools[0].function.name, 'create_opportunity');
console.log(JSON.stringify({ live, model: target.model, cases: cases.length, scope: 'Production prompt renderer; synthetic tool results; no hosted billing or persistence.' }));
if (live) for (const c of cases.filter(c => !selected || c.id === selected)) {
  const messages = [...(c.history || []), { role: 'user', content: c.text + '\n\n---\n（下面这段是系统附上的现状，不是他打的字）\n界面语言是中文。他这条消息看不出语言时用中文答。\n他的工作台没有机会，简历没有。' }];
  const first = await round(messages, tools);
  checkLanguage(first.content, c.lang, c.id + ': preamble');
  assert.equal(first.tool_calls?.length, 1, c.id + ': must create opportunity');
  assert.equal(first.tool_calls[0].function.name, 'create_opportunity');
  messages.push(first, { role: 'tool', tool_call_id: first.tool_calls[0].id, content: JSON.stringify({ ok: true, id: 'synthetic-opportunity', company: 'Example Labs', role: 'AI Product Manager', message: 'Opportunity saved. No resume is available for matching.' }) });
  const final = await round(messages, []);
  assert(final.content.trim(), c.id + ': empty final');
  console.log(JSON.stringify({ case: c.id, preamble: first.content, final: final.content }));
  checkLanguage(final.content, c.lang, c.id + ': final');
  console.log(c.id + ': passed');
}
