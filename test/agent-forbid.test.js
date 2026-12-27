// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_RULES, parseRules, forbiddenBy } = require(srcPaths.file('agent-forbid'));

test('default rules hold commands that affect shared work', () => {
  const parsed = parseRules(DEFAULT_RULES);
  for (const command of ['git add -A', 'git add .', 'git commit -am x', 'git stash', 'git reset --hard', 'git pull', 'git push --force', 'git push origin +main', 'prettier --write .', 'git -C "some dir" --no-pager pull']) {
    assert.equal(typeof forbiddenBy(command, parsed), 'string', command);
  }
  for (const command of ['git add src/a.js', 'git commit -m x -- src/a.js', 'git push', 'git checkout -b feat/x', 'prettier --check .']) {
    assert.equal(forbiddenBy(command, parsed), null, command);
  }
});

test('a line that is not a regular expression is left out, and the others still hold', () => {
  const parsed = parseRules('git +(stash\n![\ngit +clean\n!git +clean +-n');
  assert.equal(parsed.rules.length, 1);
  assert.equal(parsed.exceptions.length, 1);
  assert.equal(forbiddenBy('git clean -fd', parsed), 'git +clean');
  assert.equal(forbiddenBy('git clean -n', parsed), null);
  assert.equal(forbiddenBy('git stash', parsed), null);
});

test('remove every exception before returning the first matching rule', () => {
  const parsed = parseRules('# comment\n!git +stash +list\ngit +stash\nstash');
  assert.equal(forbiddenBy('git stash list && git stash list', parsed), null);
  assert.equal(forbiddenBy('git stash list && git stash', parsed), 'git +stash');
});

/** Each command of `held` is held for PowerShell by `parsed`, and none of `passed`. */
function assertPowerShell(parsed, held, passed) {
  for (const command of held) assert.equal(typeof forbiddenBy(command, parsed, 'PowerShell'), 'string', command);
  for (const command of passed) assert.equal(forbiddenBy(command, parsed, 'PowerShell'), null, command);
}

test('the built-in list holds in PowerShell the deletion of a tree, however it is written', () => {
  assertPowerShell(
    parseRules(DEFAULT_RULES),
    [
      'Remove-Item -Recurse -Force .\\build',
      'remove-item build -recurse',
      'REMOVE-ITEM -LiteralPath "a b" -Force -Recurse',
      'Remove-Item "a;b" -r -fo',
      'Remove-Item "$env:TEMP"\\x -Recurse',
      'rm -r build',
      'ri build -rec',
      'del -Recurs build',
      'erase -R build',
      'rd build -r:$true',
      'rmdir -re build',
      'rm -rf build',
      'rm --recursive build',
      'cd x; rm -r y',
      'if ($a) { rm -r y }',
      '$null = rm -r y',
      'Microsoft.PowerShell.Management\\Remove-Item x -Recurse',
      'Remove-Item x `\n  -Recurse',
      'ls\nrm -r y',
      '& rm -r y',
      'Get-ChildItem -Recurse | Remove-Item -Force',
      'gci . -r -Filter *.log | % { ri $_ }',
      'dir -rec|del',
      '[System.IO.Directory]::Delete($path, $true)',
      'cmd /c rmdir /s /q build',
      'cmd.exe /c "del /q /s build"',
    ],
    [
      'Remove-Item a.txt',
      'Remove-Item -Force a.txt',
      'rm a.txt -Force',
      'rm a.txt -ErrorAction SilentlyContinue',
      'del a.txt -Verbose',
      'Remove-Item -Filter *.tmp -Path out',
      'Remove-Item x -Recurse:$false',
      'Remove-Item "a -r b"',
      'Get-ChildItem -Recurse',
      'Get-ChildItem -r | Select-String del',
      'Get-ChildItem | Remove-Item',
      'Get-Help Remove-Item -Recurse',
      'Get-Content rm.txt -Raw',
      'Copy-Item a b -Recurse -Force',
      'ls; cp -r a b',
      '[IO.Directory]::Delete($empty)',
      'Get-ChildItem model -Recurse',
      'cmd /c dir /s',
    ],
  );
});

test('the built-in list holds in PowerShell what both shells share, and its processes and rights', () => {
  assertPowerShell(
    parseRules(DEFAULT_RULES),
    [
      'git reset --hard',
      'GIT.EXE reset --hard',
      'cd x\nGit stash',
      'git pull\nnpm test',
      'git -C "a dir" --no-pager pull',
      'prettier --write .\\',
      'black src\\',
      'kill -Name node',
      'Stop-Process -Id 4 -Force',
      'get-process node | spps',
      'TaskKill /F /IM node.exe',
      '(Get-Process node).Kill()',
      'sudo apt update',
      'Start-Process pwsh -Verb RunAs',
      'saps cmd -verb:"runas"',
      'runas /user:x cmd',
    ],
    [
      'git status',
      'git branch -d merged',
      'git checkout -b feat/x',
      'git add .\\src\\a.ts',
      'git commit -m x -- a.ts',
      'git push',
      'prettier --check .\\',
      'Get-Process node',
      'Get-Command Stop-Process',
      'Get-Help taskkill',
      'Start-Process notepad -Verb Open',
      'Write-Host done -ForegroundColor Black .\\out',
      'npm run build; Write-Output "ok"',
    ],
  );
});

test('the PowerShell lines of the built-in list leave Bash as it was', () => {
  const parsed = parseRules(DEFAULT_RULES);
  for (const command of ['Remove-Item -Recurse x', 'del -r x', 'taskkill /F', 'GIT reset']) assert.equal(forbiddenBy(command, parsed), null, command);
  for (const command of ['rm -rf x', 'rm x -R', 'find . -delete']) assert.equal(typeof forbiddenBy(command, parsed, 'Bash'), 'string', command);
});

test('a list of your own holds in both shells, in any case of letters in PowerShell only', () => {
  const parsed = parseRules('!npm +run +clean +--dry\nnpm +run +clean\nStop-Computer');
  assert.equal(forbiddenBy('NPM Run Clean', parsed), null);
  assert.equal(forbiddenBy('npm run clean', parsed), 'npm +run +clean');
  assertPowerShell(parsed, ['NPM Run Clean', 'stop-computer -Force'], ['Npm Run Clean --DRY', 'git reset --hard', 'rm -r x']);
});

test('in a list with a PowerShell section, each shell reads its own lines and both the first ones', () => {
  const parsed = parseRules('both\n# [Bash]\nonly-bash\n # [PowerShell] \n!only-ps +-n\nonly-ps');
  assert.deepEqual(
    ['both', 'only-bash', 'only-ps'].map((c) => forbiddenBy(c, parsed)),
    ['both', 'only-bash', null],
  );
  assertPowerShell(parsed, ['both', 'Only-PS'], ['Bot', 'only-bash', 'ONLY-PS -N']);
});

test('a deletion of a tree is held in PowerShell when it is written on several lines', () => {
  assertPowerShell(
    parseRules(DEFAULT_RULES),
    [
      'Get-ChildItem -Recurse |\n  Remove-Item -Force',
      'Get-ChildItem build -r |\r\nRemove-Item',
      'Get-ChildItem -r\n| Remove-Item',
      'Get-ChildItem -r\r\n\r\n  | Remove-Item',
      'Get-ChildItem -r |\n\n\tdel',
      'gci -r | % {\n  Remove-Item $_ -Force\n}',
      'Get-ChildItem -Recurse | ForEach-Object {\n Remove-Item $_.FullName\n}',
      'Remove-Item a,\n  b -Recurse',
      'rm (\n  Join-Path a b) -r',
    ],
    ['Get-ChildItem -Recurse\nRemove-Item a.txt', 'Get-ChildItem -r |\n  Select-String del', 'Get-ChildItem -r\n| Measure-Object\nrm a.txt'],
  );
});

test('a program is known in PowerShell after an assignment and by its path', () => {
  assertPowerShell(
    parseRules(DEFAULT_RULES),
    ['$o = git.exe reset --hard', '$o=GIT reset --hard', '$env:OUT = Git stash', 'C:\\tools\\git.exe reset --hard', '& C:\\tools\\Git.EXE pull', 'x; .\\bin\\git stash', 'x; $o = git stash', 'if ($a) { $b.c = GIT reset }'],
    ['$o = C:\\tools\\git.exe status', 'C:\\git\\reset.ps1', '.\\git\\reset --hard', 'git log --format=Reset', 'Get-Content C:\\tools\\reset.txt'],
  );
});

test('the deletion of a tree through cmd is held with other options of cmd, and a search is not', () => {
  assertPowerShell(
    parseRules(DEFAULT_RULES),
    ['cmd /s /c "rmdir /s /q build"', 'cmd /d /c rd /s /q build', 'cmd /c rmdir/s/q build', 'cmd /e:on /k del /s x', 'cmd /c "cd x && rd /s /q y"', 'cmd /c del /q /s build'],
    ['cmd /c dir model /s', 'cmd /c findstr password /s *.txt', 'cmd /s /c dir', 'cmd /c rmdir empty', 'cmd /c del a.txt /q'],
  );
});

test('a tab separates words in PowerShell as a space does', () => {
  assertPowerShell(parseRules(DEFAULT_RULES), ['rm\t-r x', 'Remove-Item\tx\t-Recurse', 'git\treset --hard'], ['rm\ta.txt']);
});

test('a "# [Bash]" line alone says which lines are for Bash, and a header is never a rule', () => {
  const parsed = parseRules('both\n-z\n# [Bash]\nfoo');
  assert.equal(forbiddenBy('foo', parsed), 'foo');
  assertPowerShell(parsed, ['both', 'x -z'], ['foo']);
  const spaced = parseRules('both\n # [PowerShell] \nz');
  assert.equal(forbiddenBy('x # e y', spaced, 'PowerShell'), null);
  assert.equal(forbiddenBy('x # e y', spaced), null);
});
