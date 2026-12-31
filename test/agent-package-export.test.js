// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What leaves the computer when an agent is exported (src/main/agents/agent-package.ts, agent-package-mask.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { maskForPackage } = require(paths.file('src/main/agents/agent-package-mask.ts'));
const { buildPackage, folderName } = require(paths.file('src/main/agents/agent-package.ts'));

const FOLDERS = [
  { path: '/home/jo', as: '~' },
  { path: '/srv/work/fernwood-shop', as: '<project folder>' },
];
const TOKEN = `ghp_${'a1B2'.repeat(9)}`;
const PEM = ['-----BEGIN ', 'PRIVATE KEY-----\nMIIBVgIBADANBgkqhkiG\n-----END ', 'PRIVATE KEY-----'].join('');
const masked = (text, folders = FOLDERS) => maskForPackage(text, folders).text;
const whats = (text, folders = FOLDERS) => Object.fromEntries(maskForPackage(text, folders).removed.map(({ what, count }) => [what, count]));

test('secrets, private keys and Axiboard tokens are taken out and counted', () => {
  const text = `token ${TOKEN}\n${PEM}\nuse axb_abcdefgh1234`;
  const out = masked(text);
  for (const secret of [TOKEN, 'MIIBVgIBADANBgkqhkiG', 'axb_abcdefgh1234']) assert.ok(!out.includes(secret), secret);
  assert.deepEqual(whats(text), { 'secret or private key': 2, 'Axiboard token': 1 });
});

test('addresses of the tailnet, email addresses and ids do not leave', () => {
  const text = 'ssh box.tail1234.ts.net or 100.101.102.103 or [fd7a:115c:a1e0::12] mail jo@example.org id 0f8fad5b-d9cb-469f-a165-70867728950e, 100.20.1.1 stays';
  assert.equal(masked(text), 'ssh <tailnet address> or <tailnet address> or [<tailnet address>] mail <email> id <id>, 100.20.1.1 stays');
  assert.deepEqual(whats(text), { 'tailnet address': 3, 'email address': 1, id: 1 });
});

test('a project inside the home folder is named as a project, any other home path as home', () => {
  const folders = [
    { path: '/home/jo', as: '~' },
    { path: '/home/jo/fernwood-shop', as: '<project folder>' },
  ];
  assert.equal(masked('cd /home/jo/fernwood-shop/src && ls /home/jo/notes /Users/ann/x', folders), 'cd <project folder>/src && ls ~/notes ~/x');
  assert.deepEqual(whats('/home/jo/fernwood-shop /home/jo/notes', folders), { 'folder path': 2 });
});

test('a known folder that is the start of another name takes the whole name with it', () => {
  // With the home /home/jo, the path of the user john must not leave as "~hn".
  assert.equal(masked('see /home/john/notes and /home/jo.bak/x.'), 'see ~/notes and ~/x.');
  assert.equal(masked('in /srv/work/fernwood-shop-old/a, then /srv/work/fernwood-shop.'), 'in <project folder>/a, then <project folder>.');
});

test('a root alone is not a known folder, or every path would go with it', () => {
  const folders = [
    { path: '/', as: '<project folder>' },
    { path: 'C:\\', as: '<project folder>' },
  ];
  assert.equal(masked('/etc/hosts and C:\\Windows', folders), '/etc/hosts and C:\\Windows');
});

test('a Windows folder is found in any case and with either separator, doubled as in JSON', () => {
  const folders = [{ path: 'D:\\code\\tidewater-api', as: '<project folder>' }];
  assert.equal(masked('d:/Code/Tidewater-API/a D:\\\\code\\\\tidewater-api\\\\b', folders), '<project folder>/a <project folder>\\\\b');
  assert.equal(masked('\\\\nas\\share\\lantern-infra\\x', [{ path: '\\\\nas\\share\\lantern-infra', as: '<project folder>' }]), '<project folder>\\x');
});

test('no part of a Windows user name with spaces stays', () => {
  for (const text of ['C:/Users/Jane Doe/work', 'c:\\users\\jane doe\\work', 'C:\\\\Users\\\\Jane Doe\\\\x', '/mnt/c/Users/Jane Doe/a', 'open "C:\\Users\\Jane Doe"']) {
    assert.doesNotMatch(masked(text, []), /jane|doe/i, text);
  }
  assert.equal(masked('D:\\Users\\Mary Ann Lee\\x', []), '~\\x');
  // Without anything that says where the name stops, only its first word is taken for it.
  assert.equal(masked('C:\\Users\\bob is the home of this and more words', []), '~ is the home of this and more words');
});

const profile = {
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  name: 'Fernwood reviewer',
  role: 'Reviews /srv/work/fernwood-shop',
  instructions: `Write to jo@example.org\n${TOKEN}`,
  cli: 'claude',
  model: 'opus',
  effort: 'high',
  icon: 'check',
  color: 'blue',
  claudeConfigDir: 'work-account',
  permissions: { dangerouslySkipPermissions: true },
  toolGroups: ['sessions'],
};
const skill = (name, extra = {}) => ({ name, description: 'Ship it "now"', body: 'cd /home/jo/x', files: [], proposal: null, approvedHash: 'h', ...extra });
const memory = (text, extra = {}) => ({ kind: 'fact', text, state: 'active', stale: false, projectId: null, repository: null, ...extra });
const input = (extra = {}) => ({
  profile,
  actions: [{ id: 'a1', name: 'Check', prompt: 'look in /home/jo/y', opens: 'ask', shortcut: 'Mod+K' }],
  skills: [skill('ship'), skill('waiting', { approvedHash: '', body: '' }), skill('never-approved', { approvedHash: '' })],
  memory: [memory('mail jo@example.org', { kind: 'lesson' }), memory('of a project', { projectId: 'p1' }), memory('of a repository', { repository: 'r' }), memory('old', { stale: true }), memory('proposed', { state: 'proposed' })],
  includeMemory: false,
  folders: FOLDERS,
  notice: '',
  shipped: new Set(),
  ...extra,
});

test('an export has the settings, the approved skills and nothing of account, permissions, tools or ids', () => {
  const { files, leftOut, removed } = buildPackage(input());
  assert.deepEqual(
    files.map(({ path }) => path),
    ['agent.json', 'INSTRUCTIONS.md', 'skills/ship/SKILL.md'],
  );
  const manifest = JSON.parse(files[0].text);
  assert.deepEqual(Object.keys(manifest), ['format', 'version', 'name', 'role', 'cli', 'model', 'effort', 'icon', 'color', 'actions']);
  assert.deepEqual(manifest.actions, [{ name: 'Check', prompt: 'look in ~/y', opens: 'ask' }]);
  assert.equal(manifest.role, 'Reviews <project folder>');
  assert.equal(files[2].text, '---\nname: "ship"\ndescription: "Ship it \\"now\\""\n---\n\ncd ~/x\n');
  const all = files.map(({ text }) => text).join('');
  for (const secret of [TOKEN, 'jo@example.org', '/home/jo', 'fernwood-shop', 'work-account', 'Mod+K', 'dangerously', profile.id]) assert.ok(!all.includes(secret), secret);
  assert.deepEqual(removed, [
    { file: 'agent.json', what: 'folder path', count: 2 },
    { file: 'INSTRUCTIONS.md', what: 'secret or private key', count: 1 },
    { file: 'INSTRUCTIONS.md', what: 'email address', count: 1 },
    { file: 'skills/ship/SKILL.md', what: 'folder path', count: 1 },
  ]);
  assert.ok(leftOut.includes('Skills that wait for your approval: 2.'));
  assert.ok(leftOut.includes('Memories: 4.'));
});

test('memory goes only when asked, and only what holds everywhere', () => {
  const { files, leftOut } = buildPackage(input({ includeMemory: true }));
  assert.equal(files.at(-1).path, 'memory.md');
  assert.equal(files.at(-1).text, '# Memory\n\n- [lesson] mail <email>\n');
  assert.ok(leftOut.includes('Memories: 3 (those of a project or out of date).'));
});

test('with no memory that holds everywhere there is no memory file, and nothing is said to be left out', () => {
  const { files, leftOut } = buildPackage(input({ includeMemory: true, skills: [], memory: [] }));
  assert.deepEqual(
    files.map(({ path }) => path),
    ['agent.json', 'INSTRUCTIONS.md'],
  );
  assert.equal(leftOut.length, 2);
});

test('the hash is that of the files shown: it changes when any of them does', () => {
  const { hash } = buildPackage(input());
  assert.equal(buildPackage(input()).hash, hash);
  assert.notEqual(buildPackage(input({ skills: [skill('ship', { body: 'other' })] })).hash, hash);
});

test('the folder of an export is named from the masked name', () => {
  assert.equal(folderName(buildPackage(input())), 'fernwood-reviewer-agent');
  const named = buildPackage(input({ profile: { ...profile, name: 'jo@example.org' } }));
  assert.equal(folderName(named), 'email-agent');
  assert.match(folderName({ files: [] }), /-agent$/);
  assert.match(folderName({ files: [{ text: '{}' }] }), /-agent$/);
});

test('a copy to share brings the files of a skill, masked, and the notice its texts ask for', () => {
  const files = [{ path: 'scripts/run.sh', text: `cd /home/jo/x # ${TOKEN}` }];
  const preview = buildPackage(input({ skills: [skill('ship', { files })], notice: 'MIT License\n' }));
  assert.deepEqual(
    preview.files.map((file) => file.path),
    ['agent.json', 'INSTRUCTIONS.md', 'skills/ship/SKILL.md', 'skills/ship/scripts/run.sh', 'NOTICE.txt'],
  );
  assert.ok(preview.files[3].text.startsWith('cd ~/x # ') && !preview.files[3].text.includes(TOKEN));
  assert.equal(preview.files[4].text, 'MIT License\n');
});
