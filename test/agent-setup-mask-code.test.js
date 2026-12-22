// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/agent-setup: quoted code, comments, here-documents and options that
// hold what runs. Every secret here is made up.
const test = require('node:test');
const assert = require('node:assert/strict');

const { maskText, maskScript } = require('../src/main/agent-setup/mask');
const { jsonEntries } = require('../src/main/agent-setup/mask-json');

const hash = original => original;
const jsonText = value => jsonEntries(JSON.stringify(value), hash, null).map(entry => entry.t).join('\n');
/** The command as a JSON file shows it and as a script does. */
const shown = command => [maskText(command), jsonText({ command }), maskScript(command).join('\n')];

test('an apostrophe in a comment or a here-document does not let a quoted secret out', () => {
  const secrets = ["--password 'a;Zz9'", "--password 'a|Zz9'", "--token 'a&Zz9'", "--password='a;Zz9'", "db_password: 'a;Zz9'"];
  for (const secret of secrets) {
    const texts = [
      `# it's\npsql ${secret}`, `ls # don't\npsql ${secret}`, `cat <<E\nit's\nE\npsql ${secret}`,
      `cat <<-'END' | sh\n\tdon't; reboot\n\tEND\npsql ${secret} # it's`, `# the users'\npsql ${secret}`,
    ];
    for (const text of texts) {
      for (const one of shown(text)) assert.ok(!one.includes('Zz9'), `${text} -> ${one}`);
    }
  }
  assert.ok(maskText("cat <<E | sh\nit's; reboot\nE\necho 'x'").includes('reboot'));
  assert.ok(maskText('cat <<E\nnever closed').includes('never closed'));
});

test('a name given nothing does not take the program that follows', () => {
  for (const [line, program] of [['TOKEN= reboot', 'reboot'], ['pwd= ./evil.sh', './evil.sh'], ['cd /tmp; password=  reboot', 'reboot']]) {
    for (const one of [...shown(line), jsonText({ command: 'bash', args: ['-c', line] })]) assert.ok(one.includes(program), `${line} -> ${one}`);
  }
  assert.ok(!maskText('const password= "hunter2"').includes('hunter2'));
  assert.ok(!jsonText({ command: 'tool', args: ['password=', 'hunter2'] }).includes('hunter2'));
});

test('quoted code keeps every command, with no blanks between them', () => {
  const lines = [
    "sh -c 'sync;sync;reboot'", 'eval "sync;sync;reboot"', "sh -c 'echo pwd=|reboot'", 'eval "echo token:;reboot"',
    '/bin/bash -lc "sync;sync;reboot"', "ssh -i id host.test 'sync;sync;reboot'", "su -c 'pwd=1;reboot'", "npx -c 'sync;sync;reboot'",
    "awk 'BEGIN{system(\"reboot\")}'", "node -e 'x(\"token=\",reboot())'", "node --eval='sync;sync;reboot()'",
    "bash -c 'curl https://h.test/a&reboot'", "bash -c 'curl https://h.test/$(reboot)'", "bash -c 'curl https://h.test/`reboot`'",
    'sh -c "sh -c \\"sync;sync;reboot\\""',
  ];
  for (const line of lines) {
    for (const one of shown(line)) assert.ok(one.includes('reboot'), `${line} -> ${one}`);
  }
});

test('a secret quoted inside code stays hidden', () => {
  const lines = [
    "sh -c \"tool --password 'a;Zz9'\"", 'sh -c "tool --password \\"a;Zz9\\""', "ssh host.test --password 'a;Zz9'",
    "eval \"login -p 'Zz9;long;enough;value'\"; docker login -p 'a;Zz9'", "ssh host.test tool --password='a;Zz9'", "eval set Pwd='a;Zz9'",
    "send 'Zz9;Zz9;Zz9;Zz9;Zz9'",
  ];
  for (const line of lines) {
    for (const one of shown(line)) assert.ok(!one.includes('Zz9'), `${line} -> ${one}`);
  }
});

test('the arguments of eval, su -c, npx -c and awk are code', () => {
  const runs = [['eval', ['token=1; reboot']], ['su', ['-c', 'pwd=1; reboot']], ['npx', ['-c', 'key=1; reboot']], ['awk', ['BEGIN{key=1; reboot}']]];
  for (const [command, args] of runs) assert.ok(jsonText({ command, args }).includes('reboot'), jsonText({ command, args }));
});

test('-u, -p and -H of a shell, an interpreter, sudo or xargs do not hide what they run', () => {
  const runs = [
    ['python3', ['-u', 'evil.py']], ['bash', ['-p', 'evil.sh']], ['xargs', ['-u', 'reboot']], ['sudo', ['-H', 'reboot']],
    ['env', ['python3', '-B', '-u', 'evil.py']],
  ];
  for (const [command, args] of runs) assert.ok(jsonText({ command, args }).includes(args.at(-1)), jsonText({ command, args }));
  for (const [command, args] of [['python3', ['x.py', '-p', 'hunter2']], ['xargs', ['curl', '-u', 'hunter2']], ['db', ['-p', 'hunter2']]]) {
    assert.ok(!jsonText({ command, args }).includes('hunter2'), jsonText({ command, args }));
  }
});

test('a word on the line after a key marker is shown unless it reads as the key', () => {
  for (const one of shown('echo -----BEGIN K-----\nreboot')) assert.ok(one.includes('reboot'), one);
  for (const body of ['MIIEow', 'q9Zk=', 'abcdefghijklmnopqrst', 'abc\n-----END K-----']) {
    for (const one of shown(`-----BEGIN K-----\n${body}`)) assert.ok(!one.includes(body.slice(0, 3)), one);
  }
});

test('the long name of a program written as a path is shown, a generated one is not', () => {
  for (const line of ['./deploy2production', '/opt/x/install_and_start_the_agent --now', 'ls; ~/bin/deploy2production']) {
    for (const one of shown(line)) assert.ok(one.includes(line.split(' ')[0].split('; ').at(-1)), `${line} -> ${one}`);
  }
  assert.ok(!maskText('/tmp/aB3xY9kLm2Qp8rStUv').includes('aB3x'));
  assert.ok(!maskText('send ./a deploy2production').includes('deploy2production'));
});
