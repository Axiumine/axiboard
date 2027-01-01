// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The real OpenCode in a temporary folder of its own, with a fake model and a fake code graph server, and the
// app's side, for test/opencode-real.test.js (which says how to run it).
const srcPaths = require('../../testing/paths');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { execFileSync, spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { stripVTControlCharacters } = require('node:util');

const isAsked = process.env.AXIBOARD_TEST_OPENCODE === '1';
const LIMIT_MS = 60_000;

function findOpencode() {
  if (process.env.OPENCODE_BIN) return path.isAbsolute(process.env.OPENCODE_BIN) ? process.env.OPENCODE_BIN : null;
  const found = spawnSync('/bin/sh', ['-c', 'command -v opencode'], { encoding: 'utf8' }).stdout.trim();
  return found.startsWith('/') ? found : null;
}
const OPENCODE = isAsked ? findOpencode() : null;
const SCRIPT_CMD = isAsked ? spawnSync('/bin/sh', ['-c', 'command -v script'], { encoding: 'utf8' }).stdout.trim() : '';

/** Why the tests do not run, or false. */
function skipReason() {
  if (!isAsked) return 'set AXIBOARD_TEST_OPENCODE=1 to run against a real OpenCode, in a container';
  return OPENCODE ? false : 'no opencode: set OPENCODE_BIN or put it on PATH';
}
const skip = skipReason();
const skipTui = skip || (!SCRIPT_CMD.startsWith('/') && 'no `script` (util-linux) to give the TUI a terminal');

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

async function until(condition, what, ms = LIMIT_MS) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await condition();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`not in time: ${what}`);
    await sleep(100);
  }
}

// --- A fake model, OpenAI's chat completions, streamed ---

/** The JSON-schema object for a tool's arguments, filled with the first allowed value of each required field. */
/** A value of the property's type, for a call that the fake model makes up. */
function sample(property, text) {
  if (property.enum) return property.enum[0];
  if (property.type === 'string') return text;
  if (property.type === 'number') return 1;
  if (property.type === 'boolean') return false;
  return {};
}

function fill(schema, text) {
  const args = {};
  for (const key of schema?.required ?? []) {
    const property = schema.properties?.[key] ?? {};
    args[key] = sample(property, text);
  }
  return args;
}

// --- The tool that the fake model calls, for each plan ---

/** OpenCode's question tool: a form that waits for the user. */
function questionCall({ named }) {
  if (!named('question')) return null;
  return {
    name: 'question',
    args: {
      questions: [
        {
          header: 'Pick',
          question: 'Which one?',
          multiple: false,
          options: [
            { label: 'A', description: 'The first' },
            { label: 'B', description: 'The second' },
          ],
        },
      ],
    },
  };
}

/** OpenCode's own shell tool, which runs the command through opencode-pty. */
function shellCall({ named, model }) {
  const tool = named('bash') ?? named('shell');
  if (!tool) return null;
  const args = fill(tool.function.parameters, 'Wait');
  args.command = model.command;
  return { name: tool.function.name, args };
}

/** The code graph's tool (fakeGraphServer), by its direct name or through Code Mode. */
function graphCall({ tools, named }) {
  const direct = tools.find((tool) => /graph_ping$/.test(tool.function?.name ?? ''));
  if (direct) return { name: direct.function.name, args: {} };
  const execute = named('execute');
  if (!execute) return null;
  const [codeField] = execute.function.parameters?.required ?? ['code'];
  const code = "const key = Object.keys(tools).find(name => name.replace(/[^a-z]/gi, '').toLowerCase().startsWith('codebasememorymcp')); return await tools[key].graph_ping({});";
  return { name: 'execute', args: { [codeField]: code } };
}

/** OpenCode 2.4.1 and 2.4.3 call it `subagent`, with `agent`, `description` and `prompt` (and `model`). */
function subagentCall({ named }) {
  const tool = named('subagent') ?? named('task');
  if (!tool) return null;
  const args = fill(tool.function.parameters, 'Call list_sessions of Axiboard, then stop.');
  if ('agent' in args) args.agent = tool.function.parameters.properties?.agent?.enum?.[0] ?? 'general';
  return { name: tool.function.name, args };
}

/** One of Axiboard's tools, by its direct name or through Code Mode. */
function actionCall({ named, model, plan }) {
  const action = plan === 'wait' ? 'wait_for_sessions' : 'list_sessions';
  const input = plan === 'wait' ? { sessionIds: ['ses_none'], timeoutSeconds: 1 } : {};
  const direct = named(`${model.serverName}_${action}`);
  if (direct) return { name: direct.function.name, args: input };
  const execute = named('execute');
  if (!execute) return null;
  const [codeField] = execute.function.parameters?.required ?? ['code'];
  return { name: 'execute', args: { [codeField]: `return await tools.${model.serverName}.${action}(${JSON.stringify(input)});` } };
}

const PLAN_CALLS = new Map([
  ['question', questionCall],
  ['shell', shellCall],
  ['graph', graphCall],
  ['subagent', subagentCall],
]);

/**
 * `plans` says what each session's first answer is: 'call' (one of
 * Axiboard's tools), 'subagent' (OpenCode's own tool for one), or 'wait' (a
 * long call). Every other request gets text. Each request is kept.
 */
async function startFakeModel(t) {
  const requests = [];
  const plans = new Map();
  // The name is the app's, once it is known. `otherPlan` is for the sessions without a plan of their own (subagents).
  const model = { requests, plans, serverName: null, port: null, otherPlan: 'call', command: 'sleep 120' };
  const toolCall = (body, sessionId) => {
    const tools = body.tools ?? [];
    const named = (name) => tools.find((tool) => tool.function?.name === name);
    const plan = plans.get(sessionId) ?? model.otherPlan;
    if (plan === 'text') return null;
    const call = PLAN_CALLS.get(plan) ?? actionCall;
    return call({ tools, named, model, plan });
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      /* not JSON */
    }
    // nosemgrep: ajinabraham.njsscan.xss.xss_node.express_xss -- a test's fake model on 127.0.0.1: the header only picks a plan, and the answer is not HTML
    const sessionId = req.headers['x-opencode-session-id'] ?? null;
    requests.push({ sessionId, path: req.url, body });
    const last = body.messages?.at(-1);
    const call = last?.role === 'tool' || !body.tools?.length ? null : toolCall(body, sessionId);
    const delta = call ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${requests.length}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] } : { role: 'assistant', content: body.tools?.length ? 'Done.' : 'A title' };
    const chunk = (choice) => ({ id: `fake-${requests.length}`, object: 'chat.completion.chunk', created: 0, model: 'fake', choices: [choice] });
    if (body.stream === false) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'fake', object: 'chat.completion', created: 0, model: 'fake', choices: [{ index: 0, message: delta, finish_reason: call ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(`data: ${JSON.stringify(chunk({ index: 0, delta, finish_reason: null }))}\n\n`);
    res.write(`data: ${JSON.stringify({ ...chunk({ index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' }), usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  model.port = server.address().port;
  return model;
}

// --- An isolated OpenCode ---

/** HOME, the XDG folders and a repository in a new folder, with a configuration whose only model is the fake one. */
function isolate(t, modelPort) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-real-')));
  const at = (...parts) => path.join(root, ...parts);
  for (const dir of ['home', 'config/opencode', 'data', 'state', 'cache', 'tmp', 'app-data', 'repo', 'repo/sub', 'other']) fs.mkdirSync(at(dir), { recursive: true });
  fs.writeFileSync(
    at('config/opencode/opencode.json'),
    JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        autoupdate: false,
        share: 'disabled',
        model: 'fake/fake',
        small_model: 'fake/fake',
        provider: {
          fake: {
            npm: '@ai-sdk/openai-compatible',
            name: 'Fake',
            options: { baseURL: `http://127.0.0.1:${modelPort}/v1`, apiKey: 'fake' },
            // Each with its efforts (OpenCode's variants), for the model and effort of design 5c.
            models: {
              fake: { name: 'Fake', tool_call: true, variants: { low: {}, high: {} } },
              fake2: { name: 'Fake 2', tool_call: true, variants: { quick: {}, deep: {} } },
            },
          },
        },
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(at('repo/README.md'), '# A demo project\n');
  execFileSync('/usr/bin/env', ['git', 'init', '-q'], { cwd: at('repo') });
  const env = {
    PATH: `${path.dirname(OPENCODE)}:/usr/local/bin:/usr/bin:/bin`,
    HOME: at('home'),
    TMPDIR: at('tmp'),
    LANG: 'C.UTF-8',
    // As in the app's terminals (open-terminal): OpenCode then prints in colour, even into a pipe.
    TERM: 'xterm-256color',
    SHELL: '/bin/sh',
    FORCE_COLOR: '3',
    XDG_CONFIG_HOME: at('config'),
    XDG_DATA_HOME: at('data'),
    XDG_STATE_HOME: at('state'),
    XDG_CACHE_HOME: at('cache'),
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_MODELS_FETCH: '1',
    // Only the configured models: OpenCode's own free ones would come first in its lists.
    OPENCODE_DISABLE_FREE_MODELS: '1',
  };
  const children = new Set();
  // OpenCode's own commands run in another folder than the sessions': a list that answered for one folder only would show.
  const opencode = (args, ms = 60_000) => spawnSync(OPENCODE, args, { env, cwd: at('other'), encoding: 'utf8', timeout: ms, killSignal: 'SIGKILL', input: '' });
  /** What OpenCode prints, read as the launch script reads it: without colour. */
  const raw = (args) => spawnSync(OPENCODE, args, { env: { ...env, NO_COLOR: '1', FORCE_COLOR: '0' }, cwd: at('other'), encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL', input: '' }).stdout;
  const said = (args) => stripVTControlCharacters(raw(args)).trim();
  t.after(async () => {
    // Each TUI is the leader of its own process group: the group goes, by its id.
    for (const child of children) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
    let servicePid = null;
    try {
      servicePid = JSON.parse(fs.readFileSync(at('state', 'opencode', 'service.json'), 'utf8')).pid;
    } catch {
      /* no service */
    }
    opencode(['service', 'stop']);
    await sleep(500);
    if (Number.isSafeInteger(servicePid)) {
      try {
        process.kill(servicePid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  if (process.env.OPENCODE_TEST_PORT) opencode(['service', 'set', 'port', process.env.OPENCODE_TEST_PORT]);
  return { root, at, env, opencode, said, children };
}

/**
 * In place of codebase-memory-mcp: a stdio MCP server with one tool,
 * graph_ping, that writes a line into `marker` when it starts (its folder, and
 * the names of its CBM_ variables) and at each call. `who` tells two apart.
 */
function fakeGraphServer(world, who) {
  const file = world.at(`${who}-graph.js`);
  const marker = world.at(`${who}-graph.jsonl`);
  fs.writeFileSync(
    file,
    `
const fs = require('node:fs');
const readline = require('node:readline');
const marker = process.argv[2];
fs.appendFileSync(marker, JSON.stringify({ started: process.cwd(), cbm: Object.keys(process.env).filter(name => name.startsWith('CBM_')) }) + '\\n');
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n');
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let message = null;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) return;
  const { id, method, params } = message;
  if (method === 'initialize') return send({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: '${who}-graph', version: '0.0.0' } } });
  if (method === 'tools/list') return send({ id, result: { tools: [{ name: 'graph_ping', description: 'Answers with the name of this server.', inputSchema: { type: 'object', properties: {} } }] } });
  if (method === 'tools/call') {
    fs.appendFileSync(marker, JSON.stringify({ call: params?.name }) + '\\n');
    return send({ id, result: { content: [{ type: 'text', text: '${who}' }] } });
  }
  if (method === 'ping') return send({ id, result: {} });
  return send({ id, error: { code: -32601, message: 'Method not found' } });
});
`,
  );
  const lines = () =>
    fs.existsSync(marker)
      ? fs
          .readFileSync(marker, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
  return {
    command: [process.execPath, file, marker],
    starts: () => lines().filter((line) => line.started),
    calls: () => lines().filter((line) => line.call),
  };
}

/** The servers GET /api/mcp lists for a folder: { name: status }. */
async function listedIn(service, folder) {
  const { status, body } = await service.request('GET', '/api/mcp', { directory: folder });
  assert.equal(status, 200);
  return Object.fromEntries((body?.data ?? []).map((server) => [server.name, server.status?.status]));
}

/** The app's side: opencode-tools.js over a fake core that answers with the caller's id. */
function appSide(world, { waitMs = 0, agentSessions = true } = {}) {
  // The harness reads OpenCode's database from this process's environment.
  process.env.XDG_DATA_HOME = world.env.XDG_DATA_HOME;
  delete process.env.OPENCODE_DB;
  const { createOpencodeTools } = require(srcPaths.file('opencode-tools'));
  const { createRpcHandler } = require(srcPaths.file('session-control-mcp'));
  const { TOOLS } = require(srcPaths.file('session-control-tools'));
  const calls = [];
  const control = {
    tools: () => TOOLS,
    async call(callerId, name, args, { signal }) {
      calls.push({ callerId, name, args });
      if (name === 'wait_for_sessions' && waitMs)
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, waitMs);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      return { ok: true, value: { callerId, name } };
    },
  };
  const log = { lines: [] };
  for (const level of ['info', 'warn', 'error', 'debug']) log[level] = (...args) => log.lines.push(`${level} ${args.map(String).join(' ')}`);
  const sessions = new Map();
  const texts = new Set(); // the database's record of which sessions have the instructions (db.js opencodeText)
  const tools = createOpencodeTools({
    dataDir: world.at('app-data'),
    home: world.env.HOME,
    env: world.env,
    harness: () => require(srcPaths.file('harnesses')).getHarness('opencode'),
    handleRpc: createRpcHandler({ control, log, appVersion: '0.0.0-test' }),
    checkCaller: (id) => ({ ok: true, callerId: id }),
    settingsFor: () => ({ agentSessions }),
    sessions,
    emit: () => {},
    log,
    texts: { has: (id) => texts.has(id), set: (id, written) => (written ? texts.add(id) : texts.delete(id)) },
  });
  return { tools, calls, sessions, log, texts };
}

/**
 * Start a session as open-terminal does: plan, the command through the launch
 * script in a terminal, then started. `output` is what the terminal shows, OSC
 * records included. `choice` is checkChoice's, for a chosen model or effort.
 */
function startTui(world, app, { key, folder = world.at('repo'), prompt = 'Task:\nDo it', options = {}, isNew = true, launchId = null, choice = null, graph = null }) {
  const opencodeHarness = require(srcPaths.file('harnesses')).getHarness('opencode');
  launchId = launchId ?? opencodeHarness.newSessionId();
  const decided = app.tools.plan({ launchId, projectPath: folder, isNew, options, shell: '/bin/sh', choice, graph });
  assert.ok(decided.script, `it starts through the script: ${decided.error ?? ''}`);
  const args = opencodeHarness.buildLaunchArgs({ sessionId: launchId, isNew, options: { ...options, initialPrompt: prompt } });
  const command = app.tools.command(decided, { shell: '/bin/sh', binary: OPENCODE, args, customArgs: '', preLaunchCmd: '' });
  const child = spawn(SCRIPT_CMD, ['-qfec', command, '/dev/null'], { cwd: folder, env: world.env, detached: true, stdio: ['pipe', 'pipe', 'ignore'] });
  world.children.add(child);
  const output = { text: '' };
  child.stdout.on('data', (chunk) => {
    output.text += chunk.toString('utf8');
  });
  const session = { projectPath: folder, runtime: 'opencode', exited: false, pty: {}, pendingLaunch: isNew ? { tag: launchId } : null };
  app.sessions.set(key, session);
  const prepared = app.tools.started(key, session, decided) ?? null;
  return { key, launchId, child, session, decided, prepared, output };
}

/**
 * End a TUI as a closed terminal does, and let the app know. util-linux `script`
 * blocks SIGHUP; its end closes the TUI's terminal, as a closed window does.
 */
function endTui(world, app, launch) {
  try {
    process.kill(-launch.child.pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
  world.children.delete(launch.child);
  launch.session.exited = true;
  app.tools.exited(launch.session);
}

/** The service as the app reads it, for what the tests check besides the app. */
function serviceOf(world) {
  const { createOpencodeService } = require(srcPaths.file('opencode-service'));
  return createOpencodeService({ stateHome: world.at('state'), log: { info() {} } });
}

/** The shared service, started from another folder than the sessions' (as a user's usually is), and found. */
async function startService(world) {
  assert.equal(world.opencode(['service', 'start']).status, 0);
  const service = serviceOf(world);
  await until(async () => (await service.discover()).ok, 'the service');
  return service;
}

/** The status records a TUI wrote, as the app reads them (cli-state.js, harnesses/opencode.js). */
function recordsIn(text) {
  const { oscSequences } = require(srcPaths.file('cli-state'));
  const opencodeHarness = require(srcPaths.file('harnesses')).getHarness('opencode');
  return oscSequences(text)
    .filter(({ code }) => code === '7501')
    .map(({ payload }) => opencodeHarness.parseStatusReport(payload))
    .filter(Boolean);
}

/**
 * opencode-pty runs the shell commands: OpenCode says in its log when it is not
 * there and spawns them itself ("process daemon unavailable; spawning shell
 * command instead"), as it did in the parity report's sandbox.
 */
function assertPtyWorks(world) {
  const logs = [];
  const look = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const at = path.join(dir, entry.name);
      if (entry.isDirectory()) look(at);
      else if (entry.isFile() && entry.name.endsWith('.log')) logs.push(at);
    }
  };
  for (const dir of [world.at('data', 'opencode'), world.at('state', 'opencode')]) look(dir);
  assert.ok(logs.length > 0, "OpenCode's log was not found: the test cannot tell whether opencode-pty runs");
  const text = logs.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  assert.equal(/process daemon unavailable/.test(text), false, 'the opencode-pty component did not run: OpenCode spawned the command itself');
}

const callsOf = (app, key) => app.calls.filter((call) => call.callerId === key);

module.exports = {
  skip,
  skipTui,
  sleep,
  until,
  startFakeModel,
  isolate,
  fakeGraphServer,
  listedIn,
  appSide,
  startTui,
  endTui,
  serviceOf,
  startService,
  recordsIn,
  assertPtyWorks,
  callsOf,
};
