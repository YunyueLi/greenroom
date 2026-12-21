// Real-model evaluation, explicitly opt-in; synthetic requests only, no workspace writes.
// node --experimental-strip-types worker/test/evaluations/workflow-intent.mjs --live
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { resolveAgentWorkflow } from '../../../app-v2/src/lib/agent-workflows.ts';
const registry = JSON.parse(readFileSync(new URL('../../../prompts/tasks.json', import.meta.url), 'utf8'));
const spec = registry.agents.workflow_intent;
const links = ['https://jobs.example.com/#/job/a', 'https://jobs.example.com/#/job/b'];
const urls = links.map((href, start) => ({ href, start }));
const cases = [
  ['ordinary-import', '请把这两个岗位导入机会管线，按完整链接核对已有记录，避免重复创建：\n' + links.join('\n'), [0, 1]],
  ['natural-save', '这两个都帮我收进机会列表，别重复建。\n' + links.join('\n'), [0, 1]],
  ['english-import', 'Save both jobs in my opportunities, updating existing records.\n' + links.join('\n'), [0, 1]],
  ['negation', '不要导入机会管线，只比较这两个岗位。\n' + links.join('\n'), []],
  ['status-only', '这两个岗位已经保存了吗？\n' + links.join('\n'), []],
  ['condition', '如果我明天确认，再把这两个保存。\n' + links.join('\n'), []],
  ['quoted-command', '请翻译这句话，不要执行：“把这两个岗位导入管线。”\n' + links.join('\n'), []],
  ['retry-reference', '再试一次，把第二个导入。', [1], true],
  ['unrelated-after-import', '帮我解释一下什么是 Agent。', [], true],
  ['bare-links', links.join('\n'), []],
  ['continue-import-with-links', links.join('\n'), [0, 1], true],
];
const live = process.argv.includes('--live');
const key = live ? (process.env.GR_MODEL_KEY?.trim() || readFileSync(resolve(homedir(), '.config/greenroom/model-key'), 'utf8').trim()) : '';
for (const [name, question, expected, reference] of cases) {
  if (!live) { console.log('fixture ' + name); continue; }
  const plan = await resolveAgentWorkflow({ question, urls: reference && !question.includes(links[0]) ? [] : urls,
    previous: reference ? [{ question: '把这两个岗位导入机会管线：\n' + links.join('\n'), urls }] : [],
  }, async input => {
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.GR_MODEL_NAME || 'deepseek-flash',
        messages: [{ role: 'system', content: spec.system }, { role: 'user', content: JSON.stringify(input) }],
        temperature: spec.temperature, max_tokens: spec.max_tokens, response_format: { type: 'json_object' },
        thinking: { type: 'disabled' },
      }), signal: AbortSignal.timeout(60000),
    });
    assert(response.ok, `${name}: HTTP ${response.status}`);
    return JSON.parse((await response.json()).choices[0].message.content);
  });
  assert.deepEqual(plan?.calls.map(call => call.args.url) ?? [], expected.map(id => links[id]), name);
  console.log('PASS ' + name);
}
console.log(live ? 'Real model intent evaluation passed.' : 'Fixtures checked; use --live to evaluate the model.');
