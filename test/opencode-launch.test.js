// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How an OpenCode session that gets Axiboard's tools starts
// (opencode-launch.js): its launch script, run by the real /bin/sh (and dash)
// with a fake `opencode` program, and what the app does meanwhile
// (prepareOpencodeLaunch), with a fake file system, service and timers. The
// last tests run both together.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { pgrep } = require('./helpers/programs');
const fs = require('node:fs');
const path = require('node:path');
const { SCRIPT, ensureWrapper, createLaunchFolder, removeLaunchFolder, canUseScript, launchCommand, NOT_STARTED, onPosix, tempDir, fakeOpencode, setUp, runScript } = require('./helpers/opencode-launch-rig');

const SHELLS = ['/bin/sh', '/bin/dash'].filter((shell) => fs.existsSync(shell));

// The shells and the fake program may be slow when the computer is busy. The
// waits are measured from what the script did (its `state`), and this much
// later is still far from what a wrong script would do (10 s, or forever).
const LOAD_SLACK_MS = 3000;
const REQUIRED_WAIT_MS = 10_000;

/** The script did not wait for `ready`: a required start ended long before its 10 s. */
const didNotWait = (result) => result.ended - (result.stateAt ?? result.started) < REQUIRED_WAIT_MS - 1000;

const waitFor = async (condition, what, ms = 10_000) => {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`not in time: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

// --- The files ---

test('the script is written once into the data folder, for this user only, and rewritten when it changed', onPosix, (t) => {
  const dir = tempDir(t);
  const launchDir = path.join(dir, 'opencode-launch');
  const script = ensureWrapper(launchDir);
  assert.equal(script, path.join(launchDir, 'opencode-launch.sh'));
  assert.equal(fs.readFileSync(script, 'utf8'), SCRIPT);
  assert.equal(fs.statSync(launchDir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(script).mode & 0o777, 0o600);
  fs.writeFileSync(script, 'echo changed\n');
  // eslint-disable-next-line sonarjs/file-permissions -- too open on purpose: ensureWrapper must take it away again
  fs.chmodSync(script, 0o666);
  ensureWrapper(launchDir);
  assert.equal(fs.readFileSync(script, 'utf8'), SCRIPT);
  assert.equal(fs.statSync(script).mode & 0o777, 0o600);
  fs.rmSync(script);
  fs.symlinkSync(path.join(dir, 'elsewhere'), script);
  assert.throws(() => ensureWrapper(launchDir), /not a file/, 'a link is not followed');
});

test('each launch has a new random folder for this user only, which is removed without following links', onPosix, (t) => {
  const dir = tempDir(t);
  const launchDir = path.join(dir, 'opencode-launch');
  const first = createLaunchFolder(launchDir);
  const second = createLaunchFolder(launchDir);
  assert.notEqual(first, second);
  assert.match(path.basename(first), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(fs.statSync(first).mode & 0o777, 0o700);
  fs.writeFileSync(path.join(first, 'state'), 'x');
  fs.mkdirSync(path.join(dir, 'keep'));
  fs.writeFileSync(path.join(dir, 'keep', 'file'), 'x');
  fs.symlinkSync(path.join(dir, 'keep'), path.join(first, 'link'));
  removeLaunchFolder(first);
  assert.equal(fs.existsSync(first), false);
  assert.equal(fs.existsSync(path.join(dir, 'keep', 'file')), true);
  removeLaunchFolder(first); // already gone
  removeLaunchFolder(path.join(dir, 'keep')); // not one of the launch folders
  assert.equal(fs.existsSync(path.join(dir, 'keep', 'file')), true);
});

// --- When the script is used ---

test('the script is used with bash, zsh and sh only, never on Windows, in WSL or with --server or --standalone', () => {
  for (const shell of ['/bin/zsh', '/bin/bash', '/bin/sh', '/usr/local/bin/bash']) assert.equal(canUseScript({ shell, platform: 'darwin' }), true, shell);
  for (const shell of ['/opt/none/fish', '/usr/bin/nu', 'C:\\x\\powershell.exe', 'C:\\x\\cmd.exe', 'C:\\Windows\\System32\\wsl.exe']) {
    assert.equal(canUseScript({ shell, platform: 'darwin' }), false, shell);
  }
  assert.equal(canUseScript({ shell: 'C:\\Git\\bin\\bash.exe', platform: 'win32' }), false);
  for (const customArgs of ['--server', '--standalone', "--port 1 '--server'", '--server=x', 'x;--standalone', '"--standalone"']) {
    assert.equal(canUseScript({ shell: '/bin/zsh', platform: 'darwin', customArgs }), false, customArgs);
  }
  for (const customArgs of ['', '--model x', '--servers', '--x-server', 'standalone']) {
    assert.equal(canUseScript({ shell: '/bin/zsh', platform: 'darwin', customArgs }), true, customArgs);
  }
});

// --- 8. The script ---

for (const shell of SHELLS) {
  test(`${shell}: the service starts in the session's shell, the app is told where it is, and OpenCode starts once it is ready`, onPosix, async (t) => {
    const setup = setUp(t, { env: { MARK: 'from the session', XDG_STATE_HOME: '/Users/demo/state' } });
    // Required: OpenCode can then only start because of `ready`, however slow the computer is.
    const done = runScript(shell, setup, { mode: 'required' });
    await waitFor(() => fs.existsSync(path.join(setup.folder, 'state')), 'the state');
    assert.equal(fs.readFileSync(path.join(setup.folder, 'state'), 'utf8'), '/Users/demo/state\nrecent\n');
    assert.deepEqual(
      setup.log().map(({ service, mark, stdin }) => [service, mark, stdin]),
      [
        [['get', 'disabled'], 'from the session', ''],
        [['start'], 'from the session', ''],
      ],
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(
      setup.log().some((entry) => entry.tui),
      false,
      'OpenCode waits for the app',
    );
    fs.writeFileSync(path.join(setup.folder, 'ready'), '');
    const result = await done;
    assert.deepEqual([result.code, result.stdout, result.stderr], [0, '', '']);
    assert.deepEqual(setup.log().at(-1).tui, ['--session', 'ses_a']);
    assert.ok(setup.log().at(-1).at >= fs.statSync(path.join(setup.folder, 'ready')).mtimeMs - 5, 'after ready');
  });

  test(`${shell}: without XDG_STATE_HOME, the state folder is the default one in HOME`, onPosix, async (t) => {
    const setup = setUp(t);
    fs.writeFileSync(path.join(setup.folder, 'ready'), '');
    await runScript(shell, setup);
    assert.equal(fs.readFileSync(path.join(setup.folder, 'state'), 'utf8'), `${setup.env.HOME}/.local/state\nrecent\n`);
  });

  test(`${shell}: spaces, quotes, new lines, an empty prompt and odd words reach OpenCode as they were`, onPosix, async (t) => {
    const setup = setUp(t);
    fs.writeFileSync(path.join(setup.folder, 'ready'), '');
    const args = ['--session', 'ses_a', '--prompt', 'Task:\nit\'s a "test" with  spaces\n\n$HOME `ls` \\ *', '', '-x', '--', '$(echo no)'];
    const result = await runScript(shell, setup, { args });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(setup.log().at(-1).tui, args);
  });

  test(`${shell}: OpenCode's exit code and signal are the session's`, onPosix, async (t) => {
    const setup = setUp(t);
    fs.writeFileSync(path.join(setup.folder, 'ready'), '');
    assert.equal((await runScript(shell, setup, { env: { FAKE_EXIT: '7' } })).code, 7);
    const killed = await runScript(shell, setup, { env: { FAKE_SIGNAL: 'SIGTERM' } });
    assert.deepEqual([killed.code, killed.signal], [null, 'SIGTERM']);
  });

  test(`${shell}: optional, without ready OpenCode still starts, after 3 s at most`, onPosix, async (t) => {
    const setup = setUp(t);
    const result = await runScript(shell, setup);
    assert.deepEqual([result.code, result.stdout, result.stderr], [0, '', '']);
    const waited = setup.log().at(-1).at - result.stateAt;
    assert.deepEqual(setup.log().at(-1).tui, ['--session', 'ses_a']);
    assert.ok(waited >= 2900 && waited < 3000 + LOAD_SLACK_MS, `waited ${waited} ms`);
  });

  test(`${shell}: required, without ready OpenCode does not start: the sentence, and exit 1`, onPosix, async (t) => {
    const setup = setUp(t);
    const result = await runScript(shell, setup, { mode: 'required' });
    assert.equal(result.code, 1);
    assert.equal(result.stderr, `${NOT_STARTED}\n`);
    assert.equal(NOT_STARTED, 'Axiboard could not set the model for this session, so OpenCode was not started.');
    assert.equal(
      setup.log().some((entry) => entry.tui),
      false,
    );
    const waited = result.ended - result.stateAt;
    assert.ok(waited >= 9900 && waited < REQUIRED_WAIT_MS + LOAD_SLACK_MS, `waited ${waited} ms`);
  });

  test(`${shell}: required, with ready, OpenCode starts`, onPosix, async (t) => {
    const setup = setUp(t);
    fs.writeFileSync(path.join(setup.folder, 'ready'), '');
    const result = await runScript(shell, setup, { mode: 'required' });
    assert.equal(result.code, 0);
    assert.deepEqual(setup.log().at(-1).tui, ['--session', 'ses_a']);
  });

  test(`${shell}: the service is started only when OpenCode answers that it is not turned off; else OpenCode starts at once`, onPosix, async (t) => {
    for (const [answer, env] of [
      ['turned off', { FAKE_DISABLED: 'true' }],
      ['another word', { FAKE_DISABLED: 'maybe' }],
      ['nothing', { FAKE_DISABLED: '' }],
      ['"false" with an error', { FAKE_GET_STATUS: '2' }],
    ]) {
      const setup = setUp(t, { env });
      const result = await runScript(shell, setup);
      assert.equal(result.code, 0, answer);
      assert.deepEqual(
        setup
          .log()
          .filter((entry) => entry.service)
          .map((entry) => entry.service),
        [['get', 'disabled']],
        answer,
      );
      assert.equal(fs.readFileSync(path.join(setup.folder, 'state'), 'utf8').split('\n')[1], 'unstarted', answer);
      const required = await runScript(shell, setup, { mode: 'required' });
      assert.deepEqual([required.code, required.stderr], [1, `${NOT_STARTED}\n`], answer);
      assert.ok(didNotWait(required), `${answer}: it did not wait for ready`);
    }
  });

  test(`${shell}: a start that fails still lets OpenCode start, and the app is still told`, onPosix, async (t) => {
    const setup = setUp(t, { env: { FAKE_START_STATUS: '3' } });
    fs.writeFileSync(path.join(setup.folder, 'ready'), '');
    const result = await runScript(shell, setup);
    assert.equal(result.code, 0);
    assert.equal(fs.existsSync(path.join(setup.folder, 'state')), true);
    assert.deepEqual(setup.log().at(-1).tui, ['--session', 'ses_a']);
  });

  test(`${shell}: OpenCode older than 2.4.1, or not OpenCode, starts at once and its service is left alone`, onPosix, async (t) => {
    for (const [version, kind] of [
      ['2.4.0', 'old'],
      ['1.19.6', 'old'],
      ['opencode 2.3.9', 'old'],
      ['nonsense', 'unknown'],
      ['', 'unknown'],
    ]) {
      const setup = setUp(t, { env: { FAKE_VERSION: version } });
      const result = await runScript(shell, setup);
      assert.equal(result.code, 0, version);
      assert.deepEqual(
        setup.log().filter((entry) => entry.service),
        [],
        version,
      );
      assert.equal(fs.readFileSync(path.join(setup.folder, 'state'), 'utf8').split('\n')[1], kind, version);
      const required = await runScript(shell, setup, { mode: 'required' });
      assert.deepEqual([required.code, required.stderr], [1, `${NOT_STARTED}\n`], version);
      assert.ok(didNotWait(required), `${version}: it did not wait for ready`);
    }
    for (const version of ['2.4.1', 'v2.4.3', 'opencode 2.5.0', '2.4.10-beta.1', '3.0.0', '10.0.0']) {
      const setup = setUp(t, { env: { FAKE_VERSION: version } });
      fs.writeFileSync(path.join(setup.folder, 'ready'), '');
      await runScript(shell, setup);
      assert.equal(setup.log().filter((entry) => entry.service).length, 2, version);
    }
  });

  test(`${shell}: a launch folder that is gone prints nothing and OpenCode starts`, onPosix, async (t) => {
    const setup = setUp(t);
    removeLaunchFolder(setup.folder);
    const result = await runScript(shell, setup);
    assert.deepEqual([result.code, result.stdout, result.stderr], [0, '', '']);
    const required = await runScript(shell, setup, { mode: 'required' });
    assert.deepEqual([required.code, required.stdout, required.stderr], [1, '', `${NOT_STARTED}\n`]);
    assert.ok(didNotWait(required), 'it did not wait for ready');
  });
}

for (const shell of ['/bin/sh', '/bin/dash', '/bin/bash', '/bin/zsh'].filter((file) => fs.existsSync(file))) {
  test(`${shell}: OpenCode's answers in colour, as with the terminal's FORCE_COLOR, are read as the plain ones`, onPosix, async (t) => {
    // Exactly what OpenCode 2.4.1 printed, and the plain text.
    const fake = fakeOpencode(tempDir(t));
    const printed = spawnSync(fake, ['--version'], { env: { ...process.env, FORCE_COLOR: '3', NO_COLOR: '' }, encoding: 'utf8' }).stdout;
    assert.equal(printed, '\x1b[1mopencode\x1b[0m \x1b[2mv\x1b[0m\x1b[1m2.4.1\x1b[0m\n');
    for (const env of [{ FORCE_COLOR: '3' }, { FAKE_ALWAYS_COLOR: '1' }, {}]) {
      const setup = setUp(t, { env });
      fs.writeFileSync(path.join(setup.folder, 'ready'), '');
      const result = await runScript(shell, setup);
      const what = `${shell}, ${JSON.stringify(env)}`;
      assert.equal(result.code, 0, what);
      assert.equal(fs.readFileSync(path.join(setup.folder, 'state'), 'utf8').split('\n')[1], 'recent', what);
      assert.deepEqual(
        setup
          .log()
          .filter((entry) => entry.service)
          .map((entry) => entry.service),
        [['get', 'disabled'], ['start']],
        what,
      );
      // The service gets the session's own environment, colour included, as when the TUI starts it.
      assert.deepEqual(setup.log().find((entry) => entry.service?.[0] === 'start').colourEnv, [env.FORCE_COLOR ?? null, null], what);
      assert.deepEqual(setup.log().at(-1).tui, ['--session', 'ses_a'], what);
    }
  });
}

test('a version or an answer about the service that does not come in 3 s is not taken for one', onPosix, async (t) => {
  const slowVersion = setUp(t, { env: { FAKE_VERSION_HANGS: '1' } });
  assert.equal((await runScript('/bin/sh', slowVersion)).code, 0);
  assert.equal(fs.readFileSync(path.join(slowVersion.folder, 'state'), 'utf8').split('\n')[1], 'unknown', 'not "old": no message about the version');
  assert.deepEqual(
    slowVersion.log().filter((entry) => entry.service),
    [],
  );
  const slowAnswer = setUp(t, { env: { FAKE_GET_HANGS: '1' } });
  assert.equal((await runScript('/bin/sh', slowAnswer)).code, 0);
  assert.equal(fs.readFileSync(path.join(slowAnswer.folder, 'state'), 'utf8').split('\n')[1], 'unstarted');
  assert.deepEqual(
    slowAnswer
      .log()
      .filter((entry) => entry.service)
      .map((entry) => entry.service),
    [['get', 'disabled']],
    'not started',
  );
  for (const setup of [slowVersion, slowAnswer]) {
    assert.equal(pgrep(['-f', setup.opencode], { encoding: 'utf8' }).stdout.trim(), '', 'nothing of it is left');
  }
});

test('a service start that never ends is stopped after 5 s, and OpenCode still starts', onPosix, async (t) => {
  const setup = setUp(t, { env: { FAKE_START_HANGS: '1' } });
  fs.writeFileSync(path.join(setup.folder, 'ready'), '');
  const result = await runScript('/bin/sh', setup); // its own limit (20 s) fails the test if the start is never stopped
  assert.equal(result.code, 0);
  assert.ok(result.stateAt - result.started >= 4900, `${result.stateAt - result.started} ms before the app was told`);
  assert.deepEqual(setup.log().at(-1).tui, ['--session', 'ses_a']);
  const left = pgrep(['-f', setup.opencode], { encoding: 'utf8' }).stdout.trim();
  assert.equal(left, '', 'nothing of it is left');
});

test('the script never echoes, never reads or runs a file of the launch folder, and ends in exec "$@"', () => {
  assert.equal(/\becho\b|\bcat\b|\. "\$ax_launch|sh "\$ax_launch|\$\*/.test(SCRIPT), false);
  assert.match(SCRIPT, /\nexec "\$@"\n$/);
});

// --- The command ---

const SCRIPT_PATH = '/Users/demo/data/opencode-launch/opencode-launch.sh';
const FOLDER = '/Users/demo/data/opencode-launch/8f1c2c4e-1d3a-4c55-9a77-0d6f3b2a9e10';

const command = (options) =>
  launchCommand({
    shell: '/bin/zsh',
    binary: 'opencode',
    args: ['--session', 'ses_a', '--prompt', "it's"],
    script: SCRIPT_PATH,
    launchFolder: FOLDER,
    mode: 'optional',
    ...options,
  });

test('the command: through preLaunchCmd, the script runs inside it, so the service starts under it too', () => {
  assert.equal(command({ preLaunchCmd: 'aws-vault exec profile --', customArgs: '--model x' }), `aws-vault exec profile -- /bin/sh '${SCRIPT_PATH}' '${FOLDER}' optional opencode '--session' 'ses_a' '--prompt' 'it'\\''s' --model x`);
});

test("the command: without preLaunchCmd, the script only when the shell's opencode is a program, not an alias or a function", () => {
  assert.equal(
    command({}),
    [
      `{ set -- '--session' 'ses_a' '--prompt' 'it'\\''s'`,
      `case "$(command -v 'opencode')" in /*) /bin/sh '${SCRIPT_PATH}' '${FOLDER}' optional opencode "$@"`,
      `;; *) { command printf '%s\\n%s\\n' "\${XDG_STATE_HOME:-$HOME/.local/state}" plain >'${FOLDER}/state.plain' && command mv -f '${FOLDER}/state.plain' '${FOLDER}/state'; } 2>/dev/null; opencode "$@"`,
      ';; esac',
      '}',
    ].join('\n'),
  );
  assert.equal(command({ mode: 'required', customArgs: '--model x' }).split('\n')[2], `;; *) printf '%s\\n' '${NOT_STARTED}' >&2; exit 1`);
});

/**
 * What a fake `opencode` gets from a command run by a user's shell, as a
 * session's shell runs it: interactive, after its startup file, which has
 * `startup` in it (aliases and functions come from there).
 */
async function throughShell(t, shell, { startup = '', mode = 'optional', preLaunchCmd = '', customArgs = '', ready = true } = {}) {
  const setup = setUp(t);
  if (ready) fs.writeFileSync(path.join(setup.folder, 'ready'), '');
  fs.mkdirSync(setup.env.HOME, { recursive: true });
  for (const name of ['.zshrc', '.bashrc']) fs.writeFileSync(path.join(setup.env.HOME, name), startup);
  const args = ['--session', 'ses_a', '--prompt', 'Task:\nit\'s "done"', ''];
  const text = launchCommand({ shell, binary: 'opencode', args, customArgs, preLaunchCmd, script: setup.script, launchFolder: setup.folder, mode });
  const run = spawnSync(shell, ['-i', '-c', text], {
    env: { ...setup.env, ZDOTDIR: setup.env.HOME },
    encoding: 'utf8',
    timeout: 20_000,
    killSignal: 'SIGKILL',
    input: '',
  });
  const stateFile = path.join(setup.folder, 'state');
  return { run, log: setup.log(), args, state: fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf8') : null, setup };
}

for (const shell of ['/bin/zsh', '/bin/bash', '/bin/sh'].filter((file) => fs.existsSync(file))) {
  test(`${shell}: the command runs the script, and OpenCode gets every argument and the custom ones`, onPosix, async (t) => {
    const { run, log, args } = await throughShell(t, shell, { customArgs: "--extra 'a b'" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(log.filter((entry) => entry.service).length, 2);
    assert.deepEqual(log.at(-1).tui, [...args, '--extra', 'a b']);
  });

  test(`${shell}: preLaunchCmd wraps the script, so the service starts under it`, onPosix, async (t) => {
    const { run, log } = await throughShell(t, shell, { preLaunchCmd: 'env MARK=wrapped' });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(
      log.map((entry) => entry.mark),
      ['wrapped', 'wrapped', 'wrapped'],
    );
  });
}

for (const shell of ['/bin/zsh', '/bin/bash'].filter((file) => fs.existsSync(file))) {
  test(`${shell}: with an alias or a function called opencode, OpenCode starts as before, through it, and the script is not used`, onPosix, async (t) => {
    for (const [what, startup] of [
      ['alias', "alias opencode='opencode --from-alias'\n"],
      ['function', 'opencode() { command opencode --from-function "$@"; }\n'],
    ]) {
      const { run, log, args, state, setup } = await throughShell(t, shell, { startup });
      assert.equal(run.status, 0, `${what}: ${run.stderr}`);
      assert.deepEqual(
        log.filter((entry) => entry.service),
        [],
        what,
      );
      assert.deepEqual(log.at(-1).tui, [`--from-${what}`, ...args], what);
      assert.equal(state, `${setup.env.HOME}/.local/state\nplain\n`, `${what}: the app is told at once that the script is not used`);
      const required = await throughShell(t, shell, { startup, mode: 'required' });
      assert.equal(required.run.status, 1, `${what}, required`);
      // An interactive bash says "exit" after it.
      assert.ok(required.run.stderr.includes(`${NOT_STARTED}\n`), `${what}, required: ${required.run.stderr}`);
      assert.deepEqual(required.log, [], `${what}, required`);
    }
  });
}
