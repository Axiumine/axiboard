// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/shell-profiles.ts on both families of systems. The module decides at load whether it runs on Windows, so each
// test loads its own copy with the platform it says (process.platform is replaced while the module loads), over a file system
// and a command runner that are stand-ins: no shell of this computer is looked at.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');

const file = srcPaths.file('shell-profiles');

/** A copy of the module loaded as if the process ran on `platform`. On Windows it lists the WSL distributions as it loads: here, by a wsl.exe that is not there. */
function load(platform) {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  const realExecFile = childProcess.execFile;
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  childProcess.execFile = (program, args, options, callback) => setImmediate(() => callback(new Error('no wsl.exe here')));
  delete require.cache[file];
  try {
    return require(file);
  } finally {
    Object.defineProperty(process, 'platform', real);
    childProcess.execFile = realExecFile;
  }
}

/** Only the files in `present` exist; /etc/shells says `shells`, or cannot be read. */
function fakeFiles(t, present, shells = null) {
  const exists = new Set(present);
  t.mock.method(fs, 'existsSync', (p) => exists.has(p));
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (p, ...rest) => {
    if (p !== '/etc/shells') return read(p, ...rest);
    if (shells === null) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return shells;
  });
}

function withEnv(t, changes) {
  const saved = {};
  for (const [key, value] of Object.entries(changes)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test('on Linux or macOS the profiles are the shells of /etc/shells that are there, once for each name', (t) => {
  fakeFiles(t, ['/bin/zsh', '/usr/bin/zsh', '/bin/bash', '/usr/bin/fish', '/opt/odd/mysh'], '# a comment\n/bin/zsh\n/usr/bin/zsh\n\n/bin/bash\n/usr/bin/fish\n/opt/odd/mysh\n/bin/missing\n');
  const shells = load('linux');
  assert.equal(shells.isWindows, false);
  assert.deepEqual(shells.discoverShellProfiles(), [
    { id: 'zsh', name: 'Zsh', path: '/bin/zsh' },
    { id: 'bash', name: 'Bash', path: '/bin/bash' },
    { id: 'fish', name: 'Fish', path: '/usr/bin/fish' },
    { id: 'mysh', name: 'mysh', path: '/opt/odd/mysh' },
  ]);
});

test('without /etc/shells the profiles are zsh, bash and sh where they exist', (t) => {
  fakeFiles(t, ['/bin/bash', '/bin/sh'], null);
  assert.deepEqual(load('darwin').discoverShellProfiles(), [
    { id: 'bash', name: 'Bash', path: '/bin/bash' },
    { id: 'sh', name: 'POSIX Shell', path: '/bin/sh' },
  ]);
});

test('on Windows: cmd, PowerShell 7 and 5, Git Bash, MSYS2 and each WSL distribution, in this order', (t) => {
  withEnv(t, { COMSPEC: 'C:\\WINDOWS\\system32\\cmd.exe', ProgramFiles: 'C:\\Program Files', SystemRoot: 'C:\\WINDOWS', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' });
  const shells = load('win32');
  const there = [
    process.env.COMSPEC,
    require('node:path').join('C:\\Program Files', 'PowerShell', '7-preview', 'pwsh.exe'),
    require('node:path').join('C:\\WINDOWS', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    require('node:path').join('C:\\Users\\me\\AppData\\Local', 'Programs', 'Git', 'bin', 'bash.exe'),
    'C:\\msys64\\usr\\bin\\bash.exe',
  ];
  fakeFiles(t, there);
  assert.deepEqual(
    shells.discoverShellProfiles('Ubuntu\0\r\n\0Debian\r\n\r\n').map((p) => [p.id, p.name, p.args ?? null]),
    [
      ['cmd', 'Command Prompt', null],
      ['pwsh', 'PowerShell 7', null],
      ['powershell', 'Windows PowerShell', null],
      ['git-bash', 'Git Bash', null],
      ['msys2', 'MSYS2', null],
      ['wsl:Ubuntu', 'WSL — Ubuntu', ['-d', 'Ubuntu']],
      ['wsl:Debian', 'WSL — Debian', ['-d', 'Debian']],
    ],
  );
});

test('on Windows without any of them, and without WSL, there is no profile; with the first PowerShell 7 folder it is found there', (t) => {
  withEnv(t, { COMSPEC: undefined, ProgramFiles: undefined, SystemRoot: undefined, LOCALAPPDATA: undefined });
  const shells = load('win32');
  fakeFiles(t, [require('node:path').join('C:\\Program Files', 'PowerShell', '7', 'pwsh.exe')]);
  assert.deepEqual(
    shells.discoverShellProfiles().map((p) => p.id),
    ['pwsh'],
  );
});

test('the profiles are discovered once, and a chosen one is used while it is there', (t) => {
  fakeFiles(t, ['/bin/zsh', '/bin/bash', '/bin/sh'], '/bin/zsh\n/bin/bash\n');
  withEnv(t, { SHELL: undefined });
  const shells = load('linux');
  assert.equal(shells.getShellProfiles(), shells.getShellProfiles());
  assert.deepEqual(shells.resolveShell('bash'), { id: 'bash', name: 'Bash', path: '/bin/bash' });
  assert.deepEqual(shells.resolveShell('gone'), { id: 'auto', name: 'Auto', path: '/bin/zsh' });
  assert.deepEqual(shells.resolveShell('auto'), { id: 'auto', name: 'Auto', path: '/bin/zsh' });
  assert.deepEqual(shells.resolveShell(null), { id: 'auto', name: 'Auto', path: '/bin/zsh' });
});

test('auto: the SHELL of the environment, then zsh, bash and sh, then sh', (t) => {
  withEnv(t, { SHELL: '/opt/mine/fish' });
  fakeFiles(t, ['/opt/mine/fish', '/bin/bash', '/bin/sh']);
  const shells = load('linux');
  assert.equal(shells.resolveShell().path, '/opt/mine/fish');
  process.env.SHELL = '/opt/mine/gone';
  assert.equal(shells.resolveShell().path, '/bin/bash');
  fs.existsSync.mock.restore();
  fakeFiles(t, []);
  assert.deepEqual(shells.resolveShell(), { id: 'auto', name: 'Auto', path: '/bin/sh' });
});

test('on Windows with no ProgramFiles or LOCALAPPDATA auto looks in the usual folders, and in the folder of the program itself', (t) => {
  withEnv(t, { SHELL: undefined, ProgramFiles: undefined, LOCALAPPDATA: undefined, COMSPEC: undefined });
  const shells = load('win32');
  const path = require('node:path');
  fakeFiles(t, [path.join('C:\\Program Files', 'Git', 'bin', 'bash.exe')]);
  assert.equal(shells.resolveShell().path, path.join('C:\\Program Files', 'Git', 'bin', 'bash.exe'));
  fs.existsSync.mock.restore();
  fakeFiles(t, [path.join('', 'Programs', 'Git', 'bin', 'bash.exe')]);
  assert.equal(shells.resolveShell().path, path.join('', 'Programs', 'Git', 'bin', 'bash.exe'));
});

test('on Windows auto looks for Git Bash and MSYS2, then falls back to the command interpreter', (t) => {
  withEnv(t, { SHELL: undefined, COMSPEC: 'C:\\WINDOWS\\system32\\cmd.exe', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\L' });
  const shells = load('win32');
  const path = require('node:path');
  fakeFiles(t, [path.join('C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe')]);
  assert.equal(shells.resolveShell().path, path.join('C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'));
  fs.existsSync.mock.restore();
  fakeFiles(t, ['C:\\msys64\\usr\\bin\\bash.exe']);
  assert.equal(shells.resolveShell().path, 'C:\\msys64\\usr\\bin\\bash.exe');
  fs.existsSync.mock.restore();
  fakeFiles(t, []);
  assert.equal(shells.resolveShell().path, 'C:\\WINDOWS\\system32\\cmd.exe');
  delete process.env.COMSPEC;
  assert.equal(shells.resolveShell().path, 'powershell.exe');
});

test('a Windows path becomes the path WSL has, and a WSL shell is told by its name', () => {
  const shells = load('linux');
  assert.equal(shells.windowsToWslPath('C:\\Users\\Me\\app'), '/mnt/c/Users/Me/app');
  assert.equal(shells.windowsToWslPath('relative\\path'), 'relative/path');
  assert.equal(shells.windowsToWslPath(''), '');
  assert.equal(shells.windowsToWslPath(null), null);
  assert.equal(shells.isWslShell('/mnt/c/Windows/System32/wsl.exe'), true);
  assert.equal(shells.isWslShell('/usr/bin/wsl'), true);
  assert.equal(shells.isWslShell('/bin/bash'), false);
});

test('an argument is quoted for the family of its shell', () => {
  const shells = load('linux');
  assert.equal(shells.quoteArgForShell('/bin/bash', "it's"), "'it'\\''s'");
  assert.equal(shells.quoteArgForShell('wsl.exe', 'a b'), "'a b'");
  assert.equal(shells.quoteArgForShell('C:\\pwsh.exe', "it's"), "'it''s'");
  // PowerShell reads the typographic single quotes as quotes too: left alone, one of them ends the string.
  for (const quote of ['\u2018', '\u2019', '\u201A', '\u201B']) {
    assert.equal(shells.quoteArgForShell('powershell.exe', `x${quote};calc;#`), `'x${quote}${quote};calc;#'`);
  }
  assert.equal(shells.quoteArgForShell('cmd.exe', 'say "hi" & go'), '"say \\"hi\\" ^& go"');
  assert.equal(shells.quoteArgForShell('/bin/sh', null), "''");
  assert.equal(shells.quoteArgvForShell('/bin/zsh', ['a', 'b c', 5]), "'a' 'b c' '5'");
});

test('the prefixes of a POSIX shell: environment files, the Claude account, the conversation and the proxy; nothing for the others', () => {
  const shells = load('linux');
  assert.equal(shells.isPosixShell(null), false);
  assert.equal(shells.isPosixShell('wsl.exe'), false);
  assert.equal(shells.isPosixShell('/bin/fish'), false);
  assert.equal(shells.isPosixShell('/bin/zsh'), true);
  assert.equal(shells.envSourcePrefix('/bin/zsh', ['/a/local.sh', '/b/env']), "set -a; . '/a/local.sh'; . '/b/env'; set +a; ");
  assert.equal(shells.envSourcePrefix('/bin/zsh', ['C:\\p\\local.sh'], { windows: true }), "set -a; . 'C:/p/local.sh'; set +a; ");
  assert.equal(shells.envSourcePrefix('/bin/zsh', []), '');
  assert.equal(shells.envSourcePrefix('/bin/zsh', 'not a list'), '');
  assert.equal(shells.envSourcePrefix('/bin/fish', ['/a']), '');
  assert.equal(shells.claudeAccountPrefix('/bin/bash', null), 'unset CLAUDE_CONFIG_DIR; ');
  assert.equal(shells.claudeAccountPrefix('/bin/bash', '/cfg'), "export CLAUDE_CONFIG_DIR='/cfg'; ");
  assert.equal(shells.claudeAccountPrefix('/bin/fish', '/cfg'), '');
  assert.match(shells.claudeConversationPrefix('/bin/bash', '/cfg', 'projects/x.jsonl'), /^\[ -e "\$\{CLAUDE_CONFIG_DIR:-\$HOME\/\.claude}\/"'projects\/x\.jsonl' ] \|\| export CLAUDE_CONFIG_DIR='\/cfg'; $/);
  assert.equal(shells.claudeConversationPrefix('/bin/fish', '/cfg', 'x'), '');
  assert.equal(shells.loopbackProxyPrefix('/bin/fish', '127.0.0.1'), '');
  assert.match(shells.loopbackProxyPrefix('/bin/bash', '127.0.0.1'), /^_ax_proxy_upper=.*'127\.0\.0\.1';;.*unset _ax_proxy_upper _ax_proxy_lower && $/);
  assert.match(shells.loopbackProxyPrefix('wsl.exe', '127.0.0.1'), /export NO_PROXY=/);
});

test('the arguments a shell starts with, with and without a command', () => {
  const shells = load('linux');
  assert.deepEqual(shells.shellArgs('/bin/bash', 'echo hi'), ['-l', '-i', '-c', 'echo hi']);
  assert.deepEqual(shells.shellArgs('/bin/bash'), ['-l', '-i']);
  assert.deepEqual(shells.shellArgs('/usr/bin/fish', 'echo hi'), ['-l', '-c', 'echo hi']);
  assert.deepEqual(shells.shellArgs('/usr/bin/fish'), ['-l', '-i']);
  assert.deepEqual(shells.shellArgs('/usr/bin/nu', 'echo hi'), ['-l', '-c', 'echo hi']);
  assert.deepEqual(shells.shellArgs('/usr/bin/nu', null), ['-l', '-i']);
  assert.deepEqual(shells.shellArgs('C:\\pwsh.exe', 'echo hi'), ['-NoLogo', '-Command', 'echo hi']);
  assert.deepEqual(shells.shellArgs('C:\\powershell.exe'), ['-NoLogo', '-NoExit']);
  assert.deepEqual(shells.shellArgs('C:\\cmd.exe', 'echo hi'), ['/C', 'echo hi']);
  assert.deepEqual(shells.shellArgs('C:\\cmd.exe'), []);
  assert.deepEqual(shells.shellArgs('wsl.exe', 'echo hi', ['-d', 'Ubuntu']), ['-d', 'Ubuntu', '--', 'bash', '-l', '-i', '-c', 'echo hi']);
  assert.deepEqual(shells.shellArgs('wsl.exe'), ['--', 'bash', '-l', '-i']);
  assert.deepEqual(shells.shellArgs('wsl.exe', 'echo hi'), ['--', 'bash', '-l', '-i', '-c', 'echo hi']);
});
