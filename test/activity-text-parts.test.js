// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small parts of the activity: the masking of secrets, what a call was aimed
// at, the events' helpers, the words and numbers the tab and the history share,
// and the prices (src/main/activity/{redact,targets,events,pricing}.ts and
// shared/src/activity-text.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { redact } = require(paths.file('src/main/activity/redact'));
const targets = require(paths.file('src/main/activity/targets'));
const events = require(paths.file('src/main/activity/events'));
const { costOf, PRICES_READ } = require(paths.file('src/main/activity/pricing'));
const text = require(paths.file('shared/src/activity-text'));

// Shapes of real secrets, built by concatenation so that no scanner takes them for one.
const aws = ['AK', 'IA', 'IOSFODNN7', 'EXAMPLE'].join('');
const openai = ['sk', '-', 'abcdefghij', '0123456789'].join('');
const github = ['gh', 'p_', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('');
const slack = ['xo', 'xb-', '1234567890-abcdefghij'].join('');
const jwt = ['ey', 'Jhbgcioijiuzi1nijp9.payload.signature'].join('');

test('a token is masked by the way it starts', () => {
  for (const secret of [aws, openai, github, slack, jwt]) {
    assert.equal(redact(`use ${secret} now`), 'use *** now', secret.slice(0, 6));
  }
  assert.equal(redact(['sk', '_live_', 'abcdefgh1234'].join('')), '***');
  assert.equal(redact('npm' + '_abcdefgh1234'), '***');
  assert.equal(redact('hf' + '_abcdefgh1234'), '***');
});

test('the value of a header, of an address and of a named secret is masked', () => {
  assert.equal(redact('curl -H "Authorization: Bearer abc123def456"'), 'curl -H "Authorization: Bearer ***"');
  assert.equal(redact('curl -H "authorization: basic dXNlcjpwYXNz"'), 'curl -H "authorization: basic ***"');
  assert.equal(redact('git clone https://bob:' + 'hunter22@example.com/x.git'), 'git clone https://bob:***@example.com/x.git');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up key that the test expects redact() to mask
  assert.equal(redact('API_KEY=abc123 npm run x'), 'API_KEY=*** npm run x');
  assert.equal(redact('{"password": "hunter22", "name": "demo"}'), '{"password": ***, "name": "demo"}');
  assert.equal(redact("DB_PASSWORD='a b c' run"), 'DB_PASSWORD=*** run');
  assert.equal(redact('STRIPE_KEY=value'), 'STRIPE_KEY=***');
  assert.equal(redact('tool --token=abcdef --name=demo'), 'tool --token=*** --name=demo');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up value of --secret that the test expects redact() to mask
  assert.equal(redact('tool --secret abcdef --name demo'), 'tool --secret *** --name demo');
});

test('a secret with no name of its own is masked where programs take it', () => {
  // Made-up words, joined here: the check for secrets in the repository would stop at them.
  const word = 'hunter' + '22';
  for (const [text, masked] of [
    [`curl "https://example.com/v1?api_key=${word}"`, 'curl "https://example.com/v1?api_key=***"'],
    [`wget https://example.com/y?access_token=${word}&page=2`, 'wget https://example.com/y?access_token=***&page=2'],
    [`curl 'https://example.com/v1?page=2&token=${word}'`, "curl 'https://example.com/v1?page=2&token=***'"],
    [`DB_PASS=${word} run`, 'DB_PASS=*** run'],
    [`MYSQL_PWD=${word} mysql`, 'MYSQL_PWD=*** mysql'],
    [`mysql -h db -uroot -p${word} shop`, 'mysql -h db -uroot -p*** shop'],
    [`curl -u admin:${word} https://example.com`, 'curl -u admin:*** https://example.com'],
    [`curl --user "admin:${word}" https://example.com`, 'curl --user "admin:***" https://example.com'],
    [`curl -H "Authorization: Token ${word}"`, 'curl -H "Authorization: Token ***"'],
    [`curl -H 'Authorization: ${word}'`, "curl -H 'Authorization: ***'"],
    [`curl -H "Cookie: sid=${word}; theme=dark"`, 'curl -H "Cookie: ***"'],
    [`{"Authorization":"Token ${word}","Accept":"json"}`, '{"Authorization":***,"Accept":"json"}'],
    [`aws configure set aws_secret_access_key ${word}`, 'aws configure set aws_secret_access_key ***'],
    [`PASSWORD=-${word} run`, 'PASSWORD=*** run'],
    [`sshpass -p ${word} ssh host`, 'sshpass -p *** ssh host'],
    [`docker login -u bob -p ${word} registry`, 'docker login -u bob -p *** registry'],
    [`openssl enc -aes-256-cbc -k ${word} -in a`, 'openssl enc -aes-256-cbc -k *** -in a'],
    [`openssl rsa -passin pass:${word}`, 'openssl rsa -passin pass:***'],
    [`gh secret set NAME --body ${word}`, 'gh secret set NAME --body ***'],
  ])
    assert.equal(redact(text), masked);
});

test('what looks like the place of a secret and is not one stays', () => {
  // nosemgrep: generic.secrets.security.detected-ssh-password.detected-ssh-password -- commands with no password written in them, which redact() must leave as they are
  for (const text of ['PWD=/Users/demo ls', 'mysql -h db -p shop', 'mkdir -p a/b', 'docker run -p 80:80 image', 'curl -H "Authorization: $TOKEN"', 'curl https://example.com/a?page=2', 'https://example.com:8080/path', 'sshpass -p "$PASS" ssh host', 'ls --color=auto', 'echo the token expired', 'git log --author=demo'])
    assert.equal(redact(text), text);
});

test('a secret in a quoted value of a name that is no secret is masked too: a command in a JSON object', () => {
  assert.equal(redact('{"command":"deploy --token=hunter22 now","cwd":"/Users/demo"}'), '{"command":"deploy --token=*** now","cwd":"/Users/demo"}');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key -- a made-up key that the test expects redact() to mask
  assert.equal(redact("FOO='run API_KEY=abc123 x'"), "FOO='run API_KEY=*** x'");
  assert.equal(redact('{"env":"A=1","note":"nothing here"}'), '{"env":"A=1","note":"nothing here"}');
});

test('what is not a secret stays, and so does a reference to one', () => {
  assert.equal(redact('NAME=value ls'), 'NAME=value ls');
  assert.equal(redact('echo $TOKEN'), 'echo $TOKEN');
  assert.equal(redact('TOKEN=$OTHER run'), 'TOKEN=$OTHER run');
  assert.equal(redact('TOKEN=`cat file` run'), 'TOKEN=`cat file` run');
  assert.equal(redact('tool --token --other x'), 'tool --token --other x');
  assert.equal(redact('password: <redacted>'), 'password: <redacted>');
  assert.equal(redact('monkey=1'), 'monkey=1');
});

test('a command is kept without the here-documents it carries: a file or a script is not what was done', () => {
  const command = "cat > notes.txt <<'EOF'\nfirst line\nsecond EOF line\nEOF\nnpm test";
  assert.deepEqual(targets.targetsOf('Bash', { command }), ["cat > notes.txt <<'EOF'\n…\nEOF\nnpm test"]);
  assert.equal(targets.withoutDocuments('python3 - <<PY\nprint(1)'), 'python3 - <<PY\n…');
  assert.equal(targets.withoutDocuments('cat <<-"END" | sh\n\tls\n\tEND'), 'cat <<-"END" | sh\n…\n\tEND');
  assert.equal(targets.withoutDocuments('grep a <<< "text"\nls'), 'grep a <<< "text"\nls');
  assert.equal(targets.gistOf(targets.withoutDocuments('python3 - <<PY\nprint(1)\nPY')), 'python3 - <<PY … PY');
});

test('targets: each tool is aimed at its own field, and a tool not known has none', () => {
  const of = (tool, input) => targets.targetsOf(tool, input);
  assert.deepEqual(of('Bash', { command: ' ls -la ' }), ['ls -la']);
  assert.deepEqual(of('PowerShell', { command: 'dir' }), ['dir']);
  assert.deepEqual(of('Monitor', { command: 'tail -f x' }), ['tail -f x']);
  for (const tool of ['Read', 'Edit', 'MultiEdit', 'Write']) assert.deepEqual(of(tool, { file_path: '/Users/demo/a.ts' }), ['/Users/demo/a.ts']);
  assert.deepEqual(of('NotebookEdit', { notebook_path: '/Users/demo/n.ipynb' }), ['/Users/demo/n.ipynb']);
  assert.deepEqual(of('LS', { path: '/Users/demo' }), ['/Users/demo']);
  assert.deepEqual(of('Grep', { pattern: 'foo', path: 'src' }), ['foo in src']);
  assert.deepEqual(of('Glob', { pattern: '*.ts' }), ['*.ts']);
  assert.deepEqual(of('WebFetch', { url: 'https://example.com/a?token=1#top' }), ['https://example.com/a']);
  assert.deepEqual(of('WebSearch', { query: 'node sqlite' }), ['node sqlite']);
  assert.deepEqual(of('Task', { subagent_type: 'explorer' }), ['explorer']);
  assert.deepEqual(of('Agent', { subagent_type: 'planner' }), ['planner']);
  assert.deepEqual(of('Skill', { skill: 'review' }), ['review']);
  assert.deepEqual(of('ToolSearch', { query: 'select:x' }), ['select:x']);
  assert.deepEqual(of('Bash', { command: 5 }), ['']);
  assert.deepEqual(of('Bash', null), ['']);
  assert.deepEqual(of('Bash', 'ls'), ['']);
  assert.deepEqual(of('mcp__server__tool', { a: 1 }), ['']);
  assert.deepEqual(of('constructor', { command: 'x' }), ['']);
});

test('targets: a target is masked, looked at in part and cut', () => {
  const [masked] = targets.targetsOf('Bash', { command: `deploy --token=abcdef ${aws}` });
  assert.equal(masked, 'deploy --token=*** ***');
  const [long] = targets.targetsOf('Bash', { command: 'x'.repeat(5000) });
  assert.equal(long.length, targets.TARGET_MAX);
  assert.ok(long.endsWith('…'));
  assert.equal(targets.keep('y'.repeat(targets.TARGET_MAX)).length, targets.TARGET_MAX);
});

test('targets: a patch names each file it changes once, in its order', () => {
  const patch = '*** Begin Patch\n*** Update File: src/a.ts\n@@\n*** Add File: src/b.ts\n*** Delete File: old.txt\n*** Update File: src/a.ts\n*** End Patch';
  assert.deepEqual(targets.patchedFiles(patch), ['src/a.ts', 'src/b.ts', 'old.txt']);
  assert.deepEqual(targets.targetsOf('apply_patch', patch), ['src/a.ts', 'src/b.ts', 'old.txt']);
  assert.deepEqual(targets.targetsOf('apply_patch', { not: 'text' }), []);
});

test('targets: the gist of a command leaves out where it runs and how its output is cut', () => {
  const gist = targets.gistOf;
  assert.equal(gist('cd /Users/demo/app && npm test 2>&1 | tail -20'), 'npm test');
  assert.equal(gist('cd /Users/demo/app; ls'), 'ls');
  assert.equal(gist('export FOO=bar && make'), 'make');
  assert.equal(gist('FOO=1 BAR=2 make'), 'make');
  assert.equal(gist('npm run build 2>/dev/null | head -n 5'), 'npm run build');
  assert.equal(gist('  git   status \n --short '), 'git status --short');
  assert.equal(gist('a'.repeat(500)).length, 160);
  assert.equal(gist(''), '');
  assert.ok(targets.WRITES.has('Edit') && targets.WRITES.has('NotebookEdit') && !targets.WRITES.has('Read'));
  assert.ok(targets.COMMANDS.has('Bash') && targets.COMMANDS.has('PowerShell'));
});

test('events: a line is a record only when it is a JSON object', () => {
  assert.deepEqual(events.parseLine('{"a":1}'), { a: 1 });
  assert.equal(events.parseLine('[1]'), null);
  assert.equal(events.parseLine('null'), null);
  assert.equal(events.parseLine('{not json'), null);
  assert.equal(events.isRecord([]), false);
  assert.deepEqual(events.recordOf('x'), {});
  assert.deepEqual(events.recordOf({ a: 1 }), { a: 1 });
  assert.equal(events.textOf(4), '');
  assert.equal(events.textOf('a'), 'a');
  assert.equal(events.countOf(7), 7);
  for (const value of [-1, 0, NaN, Infinity, '5', null]) assert.equal(events.countOf(value), 0);
});

test('formatting: durations, tokens and costs', () => {
  assert.equal(text.formatDuration(420.4), '420 ms');
  assert.equal(text.formatDuration(1500), '2 s');
  assert.equal(text.formatDuration(72_000), '1 min 12 s');
  assert.equal(text.formatDuration(120_000), '2 min');
  assert.equal(text.formatDuration(3_600_000), '1 h');
  assert.equal(text.formatDuration(5_400_000), '1 h 30 min');
  assert.equal(text.formatTokens(999), '999');
  assert.equal(text.formatTokens(1500), '1.5 k');
  assert.equal(text.formatTokens(250_000), '250 k');
  assert.equal(text.formatTokens(2_340_000), '2.3 M');
  assert.equal(text.formatTokens(3_000_000_000), '3 G');
  assert.equal(text.formatCost(null), 'not known');
  assert.equal(text.formatCost(0.004), '< $0.01');
  assert.equal(text.formatCost(0), '$0.00');
  assert.equal(text.formatCost(1234.5), '$1,234.50');
  assert.equal(text.percent(1, 4), '25%');
  assert.equal(text.percent(1, 0), '0%');
  assert.equal(text.percent(0, 400), '0%');
  assert.equal(text.percent(1, 400), '<1%');
  assert.equal(text.shortTarget('cd /Users/demo/app && npm test'), 'npm test');
  assert.equal(text.shortTarget('cd /Users/demo/app; npm test'), 'npm test');
  assert.equal(text.shortTarget('cd /Users/demo/app'), 'cd /Users/demo/app');
  assert.equal(text.shortTarget('npm test && cd ..'), 'npm test && cd ..');
  assert.equal(text.times(1, 'session'), '1 session');
  assert.equal(text.times(1500, 'action'), '1,500 actions');
  assert.equal(text.tokenTotal({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }), 10);
});

test('formatting: the cost of several models, partial when one has no price', () => {
  const usage = (costUsd) => ({ model: 'm', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, responses: 1, costUsd });
  assert.deepEqual(text.costTotal([]), { usd: null, isPartial: false });
  assert.deepEqual(text.costTotal([usage(null)]), { usd: null, isPartial: false });
  assert.deepEqual(text.costTotal([usage(1), usage(2)]), { usd: 3, isPartial: false });
  assert.deepEqual(text.costTotal([usage(1), usage(null)]), { usd: 1, isPartial: true });
  assert.equal(text.costText([usage(1), usage(null)]), '$1.00 and more');
  assert.equal(text.costText([usage(2)]), '$2.00');
  assert.deepEqual(
    [
      { costUsd: 2, unpriced: 0 },
      { costUsd: 2, unpriced: 1 },
      { costUsd: 0, unpriced: 1 },
    ].map(text.weekCost),
    ['$2.00', '$2.00 and more', 'not known'],
  );
});

test('names: a CLI, a tool of an MCP server and the settings', () => {
  assert.equal(text.cliLabel('claude'), 'Claude Code');
  assert.equal(text.cliLabel('codex'), 'Codex');
  assert.equal(text.cliLabel('opencode'), 'OpenCode');
  assert.equal(text.cliLabel('other'), 'other');
  assert.equal(text.toolLabel('Bash'), 'Bash');
  assert.equal(text.toolLabel('mcp__axiboard__read_plan'), 'axiboard: read_plan');
  assert.equal(text.toolLabel('mcp__plugin_foo_bar__a__b'), 'bar: a__b');
  assert.equal(text.toolLabel('mcp__plugin_x__a'), 'plugin_x: a');
  assert.equal(text.toolLabel('mcp__server'), 'mcp__server');
  assert.deepEqual(
    text.ACTIVITY_USES.map(({ use }) => use),
    ['index', 'cost', 'output', 'view', 'review', 'memory'],
  );
  assert.equal(text.HISTORY_SECTIONS.at(-1).id, 'legend');
});

test('a signal is told in a line, whatever its kind', () => {
  const base = { subject: 'npm test', count: 4, sessions: 3, errors: 2, actions: [] };
  const told = (kind) => text.signalText({ ...base, kind });
  assert.deepEqual(told('repeated-command'), { subject: 'npm test', detail: 'run 4 times in 3 sessions: a script or a tool could do it' });
  assert.equal(told('throwaway-script').subject, 'Scripts in npm test, written in the command');
  assert.match(told('throwaway-script').detail, /^4 times in 3 sessions/);
  assert.equal(told('retried').detail, 'failed and was tried again 4 times in 3 sessions');
  assert.equal(told('failing-tool').detail, 'fails 50% of the time: 2 of 4 calls in 3 sessions');
  assert.equal(text.signalText({ ...base, kind: 'retried', subject: 'mcp__s__t' }).subject, 's: t');
  assert.match(told('reread-file').detail, /^read 4 times in 3 sessions/);
});

test('prices: by model, with the day and the window after its name', () => {
  const tokens = { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000, cacheWriteLong: 1_000_000 };
  assert.match(PRICES_READ, /^\d{4}-\d\d-\d\d$/);
  // opus 4.5: 5 in, 25 out, 0.5 read, 6.25 written for five minutes, 10 for an hour.
  assert.equal(costOf('claude-opus-4-5', tokens), 5 + 25 + 0.5 + 6.25 + 10);
  assert.equal(costOf('claude-opus-4-5-20251101', tokens), costOf('claude-opus-4-5', tokens));
  assert.equal(costOf('claude-opus-4-5[1m]', tokens), costOf('claude-opus-4-5', tokens));
  // opus 5.6 and sonnet 5.6 cost what 5.5 does, the faster mode of opus too.
  for (const isFast of [false, true]) assert.equal(costOf('claude-opus-5-6', tokens, isFast), (isFast ? 2 : 1) * (4 + 20 + 0.2 + 5 + 8));
  assert.equal(costOf('claude-sonnet-5-6', tokens), 2 + 10 + 0.1 + 2.5 + 4);
  assert.equal(costOf('some-unknown-model', tokens), null);
  assert.equal(costOf('constructor', tokens), null);
});

test('prices: the faster mode costs more where the model has one', () => {
  const tokens = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0 };
  assert.equal(costOf('claude-fable-5-2', tokens), 8);
  assert.equal(costOf('claude-fable-5-2', tokens, true), 16);
  assert.equal(costOf('claude-opus-4-5', tokens, true), 5);
});

test('prices: over the size of the window the long rates are used', () => {
  const small = { input: 100_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0 };
  const big = { ...small, input: 300_000 };
  // gpt-5.4 is flat for the cache and has a long tier over 272,000 tokens: input x2, output x1.5.
  assert.equal(costOf('gpt-6.2-sol', small), 0.2 + 10);
  assert.equal(costOf('gpt-6.2-sol', big), (300_000 * 4) / 1e6 + 15);
  // haiku 5.5 changes its rates over 100,000 tokens.
  assert.equal(costOf('claude-haiku-5-5', { ...small, input: 100_000 }), 0.01 + 0.5);
  assert.equal(costOf('claude-haiku-5-5', { ...small, input: 100_001 }), (100_001 * 0.5) / 1e6 + 2.5);
});

test('a signal is named by what it is about', () => {
  assert.equal(text.signalName({ kind: 'throwaway-script', subject: 'Python' }), 'Scripts in Python, written in the command');
  for (const kind of ['retried', 'failing-tool']) assert.equal(text.signalName({ kind, subject: 'Bash' }), text.toolLabel('Bash'), kind);
  for (const kind of ['repeated-command', 'reread-file']) assert.equal(text.signalName({ kind, subject: 'src/a.ts' }), 'src/a.ts', kind);
});

test('the agents to choose from are named with their actions and failures, and there are none without a subagent', () => {
  const agents = [
    { type: 'Explore', count: 40, errors: 2 },
    { type: null, count: 3, errors: 0 },
  ];
  assert.deepEqual(text.agentChoices(agents, ''), [
    { id: '', label: 'All' },
    { id: text.MAIN_AGENT, label: 'Main agent' },
    { id: 'Explore', label: 'Explore (40, 2 errors)' },
    { id: text.UNTYPED_AGENT, label: `${text.UNTYPED_NAME} (3)` },
  ]);
  assert.deepEqual(text.agentChoices([], ''), []);
  assert.deepEqual(text.agentChoices([], 'Plan').at(-1), { id: 'Plan', label: 'Plan (0)' });
  assert.deepEqual(text.agentChoices([], text.UNTYPED_AGENT).at(-1), { id: text.UNTYPED_AGENT, label: 'subagent (0)' });
});

test('why there is nothing to restore is said the same everywhere', () => {
  assert.match(text.SAME_AS_COPIES, /nothing to restore/);
});
