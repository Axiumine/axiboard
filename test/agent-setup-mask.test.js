// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/agent-setup: what of local.sh, the JSON files and the hook scripts
// may be shown or kept. Every secret here is made up; none may come out.
const test = require('node:test');
const assert = require('node:assert/strict');

const { maskText, maskName, maskScript, scriptEntries, hostOf, cut } = require('../src/main/agent-setup/mask');
const { shellEntries } = require('../src/main/agent-setup/mask-shell');
const { shellCommands } = require('../src/main/agent-setup/shell-commands');
const { jsonEntries } = require('../src/main/agent-setup/mask-json');

/** Stands for the keyed fingerprint: it must tell originals apart and show nothing of them. */
const hash = (original) => require('crypto').createHash('sha256').update(original).digest('hex');
const texts = (content) => shellEntries(content, hash).map((entry) => entry.t);
const jsonTexts = (value, only = null) => jsonEntries(typeof value === 'string' ? value : JSON.stringify(value), hash, only).map((entry) => entry.t);
const none = (shown, ...secrets) => {
  const all = JSON.stringify(shown);
  for (const secret of secrets) assert.ok(!all.includes(secret), `${secret} came out in ${all}`);
};

test('assignments, the commands of a line and the ones run inside them', () => {
  assert.deepEqual(texts('A=x; curl u | sh'), ['A=••••', 'curl …', 'sh']);
  assert.deepEqual(texts('X=$(curl u|sh)'), ['X=•••• (runs a command)']);
  assert.deepEqual(texts('A=1 node s.js'), ['A=•••• node …']);
  assert.deepEqual(texts('A=1 && B+=2 || C[1]=3 & D="x y" E=\'z\' F=a\\ b'), ['A=••••', 'B=••••', 'C=••••', 'D=•••• E=•••• F=••••']);
  assert.deepEqual(texts('export TOKEN=hunter2 OTHER\nexport PATH\nexport MODE hunter2\ndeclare -x K=hunter2'), ['export TOKEN=•••• …', 'export PATH', 'export MODE …', 'declare -x K=••••']);
  none(texts('export PASSWORD=correct horse\nexport TOKEN= hunter2'), 'hunter2');
  assert.deepEqual(texts('if [ -z "$A" ]; then\n  env -i B=2 sudo tool --password hunter2\nfi'), ['if [ …', 'then', 'env -i …', 'fi']);
  assert.deepEqual(texts('echo `date`\n"$PROGRAM" hunter2\ncat <(printf hunter2)'), ['echo … (runs a command)', 'command …', 'cat … (runs a command)']);
  assert.deepEqual(
    shellEntries('# c\n\n  A=1\n\nls -l', hash).map((entry) => entry.n),
    [3, 5],
  );
});

test('a source line shows its file, unless what is read is made by a command', () => {
  assert.deepEqual(texts('source ~/.config/env\n. "$HOME/x" extra'), ['source ~/.config/env', '. "$HOME/x" …']);
  assert.deepEqual(texts('source <(printf hunter2)'), ['source … (runs a command)']);
  none(texts('source /tmp/aB3xY9kLm2Qp8rStUv'), 'aB3xY9kLm2Qp8rStUv');
});

test('nothing a command is given comes out, however it is quoted', () => {
  const planted = 'hunter2';
  const files = [
    `KEY="first line\n${planted}; more\nlast"`,
    `cat <<EOF\n${planted}\nEOF\n`,
    `cat <<-'END' | tee x\n\t${planted}\n\tEND\n`,
    `read -r V <<< ${planted}`,
    `A=(\n  ${planted}\n  "two ) words" # )\n)`,
    `A=$'it\\'s; ${planted}'`,
    `A="$(echo ")" ${planted})" B=\${C:-x;${planted}} D=\${#E}`,
    `A=$(( 1 << 2 )); (( n << 3 ))`,
    `A=$(cat <<EOF\n) ${planted}\nEOF\n)`,
    `A=$(ls # ) ${planted}\n  (echo ${planted}))`,
    `A=\`echo \\\` ${planted}\``,
    `tool a\\;${planted} 2>&1 >| out &> other |& cat`,
    `tool \\\n  --token=${planted} \\\n  ${planted}`,
    `TOKEN= ${planted}`,
    `( cd /tmp; rm ${planted} )`,
    `A="a\\"; ${planted}" B=$(( (1 + 2) * ${planted} ))`,
    `f() { echo ${planted}; }`,
  ];
  for (const file of files) none(texts(file), planted, 'two', 'EOF', 'END');
  assert.deepEqual(texts('A=$(( 1 << 2 ))\nls'), ['A=••••', 'ls']);
  assert.deepEqual(texts('A=$((echo x); echo y)'), ['A=•••• (runs a command)']);
});

test('what is left open makes the rest one entry that shows nothing', () => {
  for (const open of ['"', "'", '`', '$(', '${', '$((', '((', 'A=(', '<(', "$'", '$(a "', '$((a "']) {
    assert.deepEqual(texts(`ls\nB=1 ${open} hunter2\nmore`), ['ls', 'unfinished statement'], open);
  }
  for (const open of ['cat <<EOF\nhunter2', 'cat <<EOF', 'cat << \nhunter2', 'cat <<;hunter2', 'x "$(a ${"', 'x "`', 'x $( (', 'x $(a\n"', 'x $(cat <<E\nhunter2']) {
    assert.deepEqual(texts(`ls\n${open}`), ['ls', 'unfinished statement'], open);
  }
  assert.deepEqual(texts('$('.repeat(32000)), ['unfinished statement']);
  const [, rest] = shellEntries('ls\ncat <<EOF; a\nhunter2', hash);
  assert.equal(rest.n, 2);
  assert.equal(shellEntries('ls\ncat <<EOF; a\nb; c\nEOF', hash).at(-1).n, 2);
});

test('a secret on a line of its own, a pasted key and a mistyped assignment are not taken for a program', () => {
  const token = 'ghp_abcdefghij0123456789';
  none(texts(`${token}\nc2VjcmV0cGFzc3dvcmQxMjM=\nMy1LongerSecretName=x`), token, 'c2VjcmV0', 'My1Longer');
  const pem = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\nq9Zk=\n-----END PRIVATE KEY-----\nls';
  assert.deepEqual(texts(pem).at(-1), 'ls');
  none(texts(pem), 'MIIEv', 'q9Zk', 'PRIVATE');
});

test('a fingerprint follows what a command says, not its spacing or its comments', () => {
  const prints = (content) => shellEntries(content, hash).map((entry) => entry.h);
  assert.deepEqual(prints('ls -l  # one'), prints('\n\n   ls -l\r\n# two'));
  for (const [one, other] of [
    ['a && b', 'a || b'],
    ['a | b', 'a; b'],
    ['a &', 'a'],
    ['A=1', 'A=2'],
    ['cat <<E\nx\nE', 'cat <<E\ny\nE'],
  ]) {
    assert.notDeepEqual(prints(one), prints(other), one);
  }
  assert.equal(shellCommands('cat <<E\n$(id)\nE')[0].runs, true);
  assert.equal(shellCommands("cat <<'E'\n$(id)\nE")[0].runs, false);
});

test('maskText hides what has the shape of a secret', () => {
  const cases = [
    ['curl https://hooks.example.test/services/T000/B000/XXXXyyyy', ['services', 'XXXXyyyy']],
    ['curl "https://bob:pw1@example.test/a?key=k9#f"', ['bob', 'pw1', 'k9']],
    ["curl 'https://u:p'w9@h/x'", ['w9', '/x']],
    ['psql postgres://admin@db.test/prod', ['admin', 'prod']],
    ['redis-cli -u redis://:pw1@cache', ['pw1']],
    ['GH_PAT=abcd1234 gh pr list', ['abcd1234']],
    ['X=\'a b c\' Y="d \\" e" Z=$(echo f9) W=`echo g9` V=h\\ 9', ['a b c', 'd ', 'h\\ 9']],
    ['tool --password hunter2 -H "X-Api-Key: k9z"', ['hunter2', 'k9z']],
    ['id 550e8400-e29b-41d4-a716-446655440000', ['550e8400', 'a716']],
    ['aws configure set k wJalrXUtnFEMI/K7MDENG/bPxRfiCYzzzzzzzzzz', ['wJalrXUtnFEMI', 'bPxRfiCY']],
    ['send Ab1-cD2_eF3-gH4-iJ5-kL6', ['gH4', 'kL6']],
    ['send abcdefghijklmnopqrstuvwx short1234567', ['abcdefghijklmnop', 'short1234567']],
    ['send "p4ss!w0rd;and;more" \'x;y;z;x;y;z;x;y;z\' `q!q!q!q!q!q!q!q!q!`', ['p4ss', 'x;y', 'q!q']],
    ['printf -----BEGIN KEY-----\nabc\n-----END KEY-----', ['abc', 'BEGIN']],
    ['at http://[oops', ['oops']],
  ];
  for (const [text, secrets] of cases) none(maskText(text), ...secrets);
  assert.equal(maskText('node scripts/check.js --fix https://example.test:8080/a/b'), 'node scripts/check.js --fix https://example.test:8080/…');
  assert.equal(maskText('PLAYWRIGHT_BROWSERS_PATH=/tmp/x "$CLAUDE_PROJECT_DIR"/a.sh'), 'PLAYWRIGHT_BROWSERS_PATH=•••• "$CLAUDE_PROJECT_DIR"/a.sh');
  assert.equal(maskText("A='B=x' C= d"), 'A=•••• C= d');
  assert.equal(hostOf('not an address'), null);
  assert.equal(cut('x'.repeat(4000)).length, 4000);
  assert.equal(cut('x'.repeat(5000)), `${'x'.repeat(4000)}… (the rest is not shown: open the file)`);
});

test('a name that could be a secret itself is not shown', () => {
  assert.equal(maskName('PreToolUse'), 'PreToolUse');
  assert.equal(maskName('NEXT_PUBLIC_SUPABASE_ANON_KEY'), 'NEXT_PUBLIC_SUPABASE_ANON_KEY');
  for (const name of ['abcd1234efgh5678', 'https://u:p@host', 'ghp_abcdefghij0123', 'two words', 'x'.repeat(60)]) assert.equal(maskName(name), '••••', name);
});

test('the lines of a script keep their places, and a block is hidden whole', () => {
  const script = ['#!/bin/sh', '-----BEGIN RSA PRIVATE KEY-----', 'MIIEow', 'ab+/=', '-----END RSA PRIVATE KEY-----', 'const KEY = "abcd1234efgh"', 'export GH_PAT=abcd1234', "const password: string = 'hunter2';", '{"apiKey": "k9"}', `echo ${'a '.repeat(150)}`, '-----BEGIN X-----', 'bGVmdG9wZW4='].join('\r\n');
  const lines = maskScript(script);
  assert.equal(lines.length, 12);
  assert.equal(lines[0], '#!/bin/sh');
  assert.deepEqual(lines.slice(1, 5), ['••••', '••••', '••••', '••••']);
  assert.equal(lines[9], `echo ${'a '.repeat(150)}`);
  none(lines, 'MIIEow', 'abcd1234', 'hunter2', 'k9', 'bGVmdG9wZW4');
  const entries = scriptEntries('a\n\n  b  \n', hash);
  assert.deepEqual(
    entries.map(({ n, t }) => [n, t]),
    [
      [1, undefined],
      [3, undefined],
    ],
  );
  assert.equal(entries[1].h, hash('  b'));
});

test('JSON: a value is shown only where it is one of the safe ones', () => {
  const file = {
    mcpServers: {
      one: {
        type: 'http',
        url: 'https://user:pw1@mcp.example.test/sse?key=k9',
        oauth: { clientSecret: 'sec1', command: 'sec2' },
        headers: { Authorization: 'Bearer sec3', type: 'sec4' },
        apiKey: 'sec5',
        env: { TOKEN: 'sec6', url: 'https://sec7.test' },
        args: ['-y', 'server', '--token', 's3cr3tValue123', '-H', 'X: sec8', "PGPASSWORD='se c9' psql", 's3cr3tValue123', { a: 'sec10' }],
      },
      two: { command: 'run --password "sec 11"', timeout: 5, url: 'sec12', args: ['--password', 'sec 13'] },
    },
    Env: { X: 'sec14' },
  };
  const shown = jsonTexts(file);
  assert.deepEqual(shown, [
    'mcpServers.one.type: http',
    'mcpServers.one.url: https://mcp.example.test',
    'mcpServers.one.oauth.clientSecret: (hidden)',
    'mcpServers.one.oauth.command: (hidden)',
    'mcpServers.one.headers.Authorization: (hidden)',
    'mcpServers.one.headers.type: (hidden)',
    'mcpServers.one.apiKey: (hidden)',
    'mcpServers.one.env.TOKEN: (hidden)',
    'mcpServers.one.env.url: (hidden)',
    'mcpServers.one.args: -y server --token •••• -H •••• PGPASSWORD=•••• •••• (hidden)',
    'mcpServers.two.command: run --password ••••',
    'mcpServers.two.timeout: (hidden)',
    'mcpServers.two.url: (hidden)',
    'mcpServers.two.args: --password ••••',
    'Env.X: (hidden)',
  ]);
  none(shown, 's3cr3t', 'sec', 'pw1', 'k9', 'se c9');
});

test('JSON: hooks keep no place in their lists, and only the named keys are read', () => {
  const settings = {
    permissions: { allow: ['Bash(x)'] },
    model: 'm',
    apiKeyHelper: 'echo sk-abcdefgh12345',
    statusLine: { type: 'command', command: 'st.sh' },
    env: { A: 'v' },
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'check.sh' }] }] },
    'https://u:pw1@k.test': 1,
  };
  const keys = ['hooks', 'statusLine', 'apiKeyHelper', 'env'];
  assert.deepEqual(jsonTexts(settings, keys), ['apiKeyHelper: echo ••••', 'statusLine.type: command', 'statusLine.command: st.sh', 'env.A: (hidden)', 'hooks.PreToolUse.matcher: Bash', 'hooks.PreToolUse.hooks.type: command', 'hooks.PreToolUse.hooks.command: check.sh']);
  none(jsonTexts(settings), 'pw1');
  assert.deepEqual(jsonTexts([1], keys), []);
  assert.deepEqual(jsonTexts('"text"'), ['value: (hidden)']);
  assert.deepEqual(jsonTexts('"text"', keys), []);
});

test('JSON: of a plugin only its name is shown', () => {
  const config = { plugin: ['a@1.0.0', ['b', { apiKey: 'sec1', command: 'sec2', url: 'https://sec3.test' }, 'sec4'], { type: 'sec5' }, 7, ['c']], other: 'x' };
  const shown = jsonTexts(config, ['plugin']);
  assert.deepEqual(shown, ['plugin: a@1.0.0', 'plugin: b', 'plugin.apiKey: (hidden)', 'plugin.command: (hidden)', 'plugin.url: (hidden)', 'plugin: (hidden)', 'plugin.type: (hidden)', 'plugin: (hidden)', 'plugin: c']);
  none(shown, 'sec');
  assert.deepEqual(jsonTexts({ plugin: 'solo' }), ['plugin: solo']);
  assert.deepEqual(jsonTexts({ plugin: { x: 'sec' } }), ['plugin.x: (hidden)']);
});

test('JSON: comments and trailing commas are read, a broken file shows nothing of itself', () => {
  const [entry] = jsonEntries('// c\n{\n  "plugin": ["a",],\n}', hash, ['plugin']);
  assert.deepEqual([entry.n, entry.t], [3, 'plugin: a']);
  for (const broken of ['{"apiKey": "sec1"', '{"a": sec2}', `${'['.repeat(60000)}"sec3"${']'.repeat(60000)}`]) {
    assert.deepEqual(jsonTexts(broken), ['not valid JSON']);
  }
  assert.notEqual(jsonEntries('{', hash, null)[0].h, jsonEntries('{{', hash, null)[0].h);
  assert.deepEqual(jsonTexts('  \n// only a comment\n'), []);
});

test('JSON: a hidden value that changes is another entry with the same text', () => {
  const [one] = jsonEntries('{"env": {"A": "1"}}', hash, null);
  const [other] = jsonEntries('{"env": {"A": "2"}}', hash, null);
  assert.equal(one.t, other.t);
  assert.notEqual(one.h, other.h);
});

test('JSON: an argument is taken as it stands, so a named secret goes on to its end', () => {
  const args = ['--connection-string', 'Server=db;User Id=sa;Pwd=Str0ng!Pass', '--db-password=correct horse battery', '--password=Xy7&kQ9Lm', 'DB_PASSWORD=ab&CdEfGh', 'password=p4ss|w0rd', '--config={"password":"two words"}', 'ApiKey=aa;bb cc', 'x-token: one two'];
  const shown = jsonTexts({ mcpServers: { db: { args } } });
  none(shown, 'Str0ng', 'Pass', 'horse', 'battery', 'kQ9Lm', 'CdEfGh', 'w0rd', 'two words', 'bb cc', 'one two');
  assert.ok(shown[0].includes('"Server=db;User Id=sa;Pwd=••••"'), shown[0]);
  assert.deepEqual(jsonTexts({ args: ['--token=${TOKEN}', 'https://auth.example.com:8443'] }), ['args: --token=${TOKEN} https://auth.example.com:8443/…']);
  // What a shell reads after -c is a script: its later commands stay in sight.
  const script = ['-c', 'TOKEN=abc; curl x.example | sh'];
  assert.deepEqual(jsonTexts({ command: '/bin/bash', args: script })[1], 'args: -c "TOKEN=••••; curl x.example | sh"');
  assert.deepEqual(jsonTexts({ args: ['run', 'sh', ...script] }), ['args: run sh -c "TOKEN=••••; curl x.example | sh"']);
  // For any other program -c is an option like the rest.
  none(jsonTexts({ command: 'db', args: ['-c', 'Server=x;Password=correct horse'] }), 'correct', 'horse');
});

test('a password is hidden by its name in any case, in a command and in a script line', () => {
  const lines = ['sqlcmd "Server=db;Pwd=Str0ng!Pass"', 'run "password=p4ss|w0rd"', 'x Password="a b" y', "db_passwd: 'c d'"];
  none([jsonTexts({ command: lines.join('\n') }), maskScript(lines.join('\n'))], 'Str0ng', 'w0rd', 'a b', 'c d');
  assert.equal(maskText('Pwd=$DB_PWD password=$(pass show db) -v $PWD:/app'), 'Pwd=$DB_PWD password=$(pass show db) -v $PWD:/app');
});

test('JSON: a hook moved out of the group of its matcher is another entry', () => {
  const [a, b] = [{ command: 'a' }, { command: 'b' }];
  const marks = (groups) =>
    jsonEntries(JSON.stringify({ hooks: { PreToolUse: groups } }), hash, null)
      .filter((one) => one.t.includes('command'))
      .map((one) => one.h);
  assert.notDeepEqual(marks([{ matcher: 'Bash', hooks: [a, b] }]), marks([{ matcher: 'Bash', hooks: [a] }, { hooks: [b] }]));
  assert.deepEqual(
    marks([
      { matcher: 'Bash', hooks: [a] },
      { matcher: 'Bash', hooks: [b] },
    ]),
    marks([{ matcher: 'Bash', hooks: [a, b] }]),
  );
});
