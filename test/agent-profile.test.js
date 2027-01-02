// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profile as the desktop and the phone share it (shared/src/agent-profile.ts, agent-knowledge.ts,
// agent-templates.ts): what is taken of a draft, the options of a start, and the stricter of two permissions.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const paths = require('../testing/paths');

const Agent = require(paths.file('shared/src/agent-profile.ts'));
const Knowledge = require(paths.file('shared/src/agent-knowledge.ts'));
const { AGENT_TEMPLATES } = require(paths.file('shared/src/agent-templates.ts'));
const { MODEL_OPTIONS } = require(paths.file('src/main/start-choice.ts'));

const { readAgentDraft, agentLaunchOptions, strictest, slugOf, agentEffortFits } = Agent;

test('a draft is taken field by field, cleaned', () => {
  const draft = readAgentDraft({
    name: '  Reviewer ',
    role: ' Reads a change. ',
    instructions: 'One\r\nTwo\rThree\ttab',
    cli: 'claude',
    model: ' opus ',
    effort: 'high',
    claudeConfigDir: ' default ',
    permissions: { permissionMode: null, dangerouslySkipPermissions: false },
    toolGroups: ['screen', 'read', 'read'],
    callable: false,
    proposes: true,
    icon: 'search',
    color: 'orange',
  });
  assert.deepEqual(draft, {
    name: 'Reviewer',
    role: 'Reads a change.',
    instructions: 'One\nTwo\nThree\ttab',
    cli: 'claude',
    model: 'opus',
    effort: 'high',
    claudeConfigDir: 'default',
    permissions: { permissionMode: null, dangerouslySkipPermissions: false },
    toolGroups: ['read', 'screen'],
    callable: false,
    proposes: true,
    icon: 'search',
    color: 'orange',
  });
  assert.deepEqual(readAgentDraft({ toolGroups: null, name: undefined }), { toolGroups: null });
  assert.deepEqual(readAgentDraft({ effort: 'anything' }), { effort: 'anything' }, 'without a CLI the effort is checked later');
  assert.deepEqual(readAgentDraft({ cli: 'opencode', effort: 'thinking' }), { cli: 'opencode', effort: 'thinking' });
});

test('a draft with a key or a value it does not know is refused', () => {
  const wrong = [
    [null, /must be an object/],
    [[], /must be an object/],
    [{ customArgs: '--yolo' }, /Unsupported agent setting: customArgs/],
    [{ name: 1 }, /must be text/],
    [{ name: '   ' }, /is empty/],
    [{ name: 'a\nb' }, /single line/],
    [{ name: 'x'.repeat(61) }, /longer than 60/],
    [{ role: 'x'.repeat(201) }, /longer than 200/],
    [{ instructions: 3 }, /must be text/],
    [{ instructions: 'a\u0000' }, /unsafe/],
    [{ instructions: 'x'.repeat(20001) }, /longer than 20000/],
    [{ cli: 'sh' }, /Invalid CLI/],
    [{ model: '--dangerously-skip-permissions' }, /Invalid model/],
    [{ cli: 'claude', effort: 'ultra' }, /Invalid effort/],
    [{ permissions: null }, /must be an object/],
    [{ permissions: ['plan'] }, /must be an object/],
    [{ permissions: { allowedTools: 'Bash' } }, /Unsupported permission/],
    [{ permissions: { permissionMode: 'root' } }, /Invalid permission/],
    [{ toolGroups: 'read' }, /Invalid tool groups/],
    [{ toolGroups: ['shell'] }, /Invalid tool groups/],
    [{ callable: 1 }, /on or off/],
    [{ proposes: 'yes' }, /on or off/],
    [{ icon: 'skull' }, /Invalid icon/],
    [{ color: '#ff0000' }, /Invalid color/],
    [{ color: 2 }, /Invalid color/],
  ];
  for (const [value, message] of wrong) assert.throws(() => readAgentDraft(value), message, JSON.stringify(value));
  assert.equal(agentEffortFits('codex', 'ultra'), true);
});

test('a start takes the model of the profile on its own CLI, and the permissions that CLI has', () => {
  const profile = { cli: 'claude', model: 'opus', effort: 'high', permissions: { permissionMode: 'plan', codexSandbox: 'read-only', codexApproval: 'never', dangerouslySkipPermissions: false } };
  assert.deepEqual(agentLaunchOptions(profile, 'claude'), { model: 'opus', effort: 'high', permissionMode: 'plan', dangerouslySkipPermissions: false });
  assert.deepEqual(agentLaunchOptions(profile, 'codex'), { codexSandbox: 'read-only', codexApproval: 'never', dangerouslySkipPermissions: false });
  assert.deepEqual(agentLaunchOptions(profile, 'opencode'), { dangerouslySkipPermissions: false });
  assert.deepEqual(agentLaunchOptions({ cli: 'codex', model: '', effort: '', permissions: {} }, 'codex'), {});
  for (const cli of Agent.AGENT_CLIS) {
    const options = agentLaunchOptions({ cli, model: 'm', effort: 'low', permissions: {} }, cli);
    assert.deepEqual(Object.keys(options), [MODEL_OPTIONS[cli].model, MODEL_OPTIONS[cli].effort], cli);
  }
});

test('the stricter of two permissions, key by key', () => {
  const mode = (a, b) => strictest(a === undefined ? {} : { permissionMode: a }, b === undefined ? {} : { permissionMode: b }).permissionMode;
  const order = ['plan', 'dontAsk', 'default', null, 'acceptEdits', 'auto', 'bypassPermissions'];
  for (const [i, strict] of order.entries()) {
    for (const loose of order.slice(i)) {
      assert.equal(mode(strict, loose), strict, `${strict} ${loose}`);
      assert.equal(mode(loose, strict), strict, `${loose} ${strict}`);
    }
  }
  // An absent one is the folder's: it wins over what is looser than the default, and loses to the rest.
  for (const value of ['plan', 'dontAsk', 'default', null]) assert.equal(mode(value, undefined), value);
  for (const value of ['acceptEdits', 'auto', 'bypassPermissions']) assert.equal(mode(undefined, value), undefined);
  assert.equal(mode('nonsense', 'bypassPermissions'), 'bypassPermissions', 'what is not known is the loosest');
  assert.deepEqual(strictest({ codexSandbox: 'workspace-write', codexApproval: 'never', dangerouslySkipPermissions: true }, { codexSandbox: '', codexApproval: 'on-request', dangerouslySkipPermissions: false }), { codexSandbox: '', codexApproval: 'on-request', dangerouslySkipPermissions: false });
  assert.deepEqual(strictest({}, {}), {});
});

test('a slug is kebab-case ASCII, never empty and not taken', () => {
  assert.equal(slugOf('Postgres Expert!'), 'postgres-expert');
  assert.equal(slugOf('  Événement -- Über  '), 'evenement-uber');
  assert.equal(slugOf('🦊'), 'agent');
  assert.equal(slugOf('Reviewer', ['reviewer', 'reviewer-2']), 'reviewer-3');
  assert.equal(slugOf(`${'a'.repeat(59)} b`), 'a'.repeat(59));
});

test('the icons are the app’s own, the colors are of the palette', () => {
  const { ICONS, PICONS } = require(paths.file('src/renderer/ui/icons.ts'));
  for (const icon of Agent.AGENT_ICONS) assert.ok(PICONS[icon] ?? ICONS[icon], icon);
  const palette = fs.readFileSync(paths.file('src/renderer/legacy/palette.css'), 'utf8');
  assert.deepEqual(Agent.AGENT_COLORS, Object.keys(Agent.AGENT_COLOR_VARS));
  for (const variable of Object.values(Agent.AGENT_COLOR_VARS)) assert.ok(palette.includes(`${variable}:`), variable);
});

test('a colour of the palette names its value, and the accent is left to the theme', () => {
  assert.equal(Agent.agentPlainColor('blue'), '#4fc3f7');
  assert.equal(Agent.agentPlainColor('indigo'), null);
  assert.equal(Agent.agentPlainColor('constructor'), null);
});

test('the six ready agents are drafts that are taken as they are', () => {
  assert.equal(AGENT_TEMPLATES.length, 6);
  assert.equal(new Set(AGENT_TEMPLATES.map((template) => template.id)).size, 6);
  for (const { name, role, instructions, icon, color } of AGENT_TEMPLATES) {
    assert.deepEqual(readAgentDraft({ name, role, instructions, icon, color }), { name, role, instructions, icon, color });
    const lines = instructions.split('\n').length;
    assert.ok(lines >= 15 && lines <= 40, `${name}: ${lines} lines`);
  }
});

test('the limits of what an agent knows', () => {
  assert.equal(Knowledge.AGENT_MEMORY_TEXT_MAX, 500);
  assert.equal(Knowledge.AGENT_MEMORY_BUDGET, 6000);
  assert.equal(Knowledge.AGENT_PROPOSALS_MAX, 20);
  assert.ok(Knowledge.isAgentSkillName('safe-migration'));
  for (const wrong of ['Safe migration', '-x', 'a--b', '', 'x'.repeat(65)]) assert.equal(Knowledge.isAgentSkillName(wrong), false, wrong);
  assert.deepEqual([Knowledge.AGENT_SKILL_NAME_MAX, Knowledge.AGENT_SKILL_DESCRIPTION_MAX, Knowledge.AGENT_SKILL_BODY_MAX, Knowledge.AGENT_ACTION_PROMPT_MAX], [64, 1024, 60000, 8000]);
  assert.deepEqual(Knowledge.AGENT_PLACEHOLDERS, ['{{selection}}', '{{project}}', '{{branch}}']);
});

test('the bypass of a profile is shown and sent for its own CLI alone', () => {
  const profile = { cli: 'claude', model: '', effort: '', permissions: { dangerouslySkipPermissions: true } };
  assert.deepEqual(agentLaunchOptions(profile, 'claude'), { dangerouslySkipPermissions: true });
  assert.deepEqual(agentLaunchOptions(profile, 'codex'), {});
  assert.deepEqual(agentLaunchOptions(profile, 'opencode'), {});
});
