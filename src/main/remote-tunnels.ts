// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Remote access from the Internet, for the Fork: a Cloudflare Tunnel or ngrok,
// or both, publish the remote-access server's port without opening the
// router. Axiboard runs the agent (cloudflared, ngrok) while access is on,
// starts it again if it stops, and reads the address it publishes; those are
// the Internet routes a phone gets (remote-server.js). Through a tunnel a
// phone still needs the access key and its own key, and what it sends stays
// encrypted end to end: Cloudflare and ngrok see only ciphertext.
//
// Stored under `remoteTunnels`: { cloudflare: { hostname, accountId, zoneId,
// tunnelId, recordId, port, token }, ngrok: { domain, token } }. The tokens
// (the tunnel's own, ngrok's authtoken) are sealed by the app's secret box
// (secret-box.ts) first. The box is asynchronous, so an agent starts when its
// token has been opened, and the app goes on meanwhile. Cloudflare's API token
// is used to set the tunnel up and then dropped.

import fs from 'fs';
import path from 'path';
import { narrowed } from '../common/narrow';
import { fieldsOf, messageOf, isList } from '../common/unknown-values';
import { findBinary } from './find-binary';
import type { SecretBox } from './secret-box';

const CF_API = 'https://api.cloudflare.com/client/v4';
const RESTART_DELAYS_MS = [1000, 2000, 5000, 10_000, 30_000, 60_000];
// One label, as Cloudflare's free certificate covers *.domain but not deeper.
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

interface AgentState { running: boolean; url: string | null; error: string | null }
/** What an agent's output line means: { url } once published, { error } on a complaint, { refused } when its token was turned down. */
interface ParseResult { url?: string | null; error?: string | null; refused?: boolean }
interface OutputStream { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown }
/** The part of a child process the supervisor uses. */
interface AgentProcess {
  /** Undefined while the process did not start. */
  pid?: number;
  /** Null when the process could not be started far enough to have pipes. */
  stdout: OutputStream | null;
  stderr: OutputStream | null;
  on(event: 'error', listener: (err: Error) => void): unknown;
  on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown;
  kill(): unknown;
}
type Spawn = (bin: string, args: string[], options: { env: NodeJS.ProcessEnv; stdio: string[] }) => AgentProcess;
interface CommandSpec { bin: string; args: string[]; env?: Record<string, string> }
interface Supervisor {
  start(): void;
  stop(): void;
  restart(): void;
  reset(): void;
  state(): AgentState;
}
interface Logger { info(message: string): void; warn(message: string): void }
/** What setting a tunnel up stores. What is read back is not trusted to have this shape: it is read field by field. */
interface CloudflareSettings {
  hostname: string; accountId: string; zoneId: string; tunnelId: string; recordId?: string; port: number; token: string;
}
interface NgrokSettings { domain: string | null; token: string }
interface TunnelSettings { cloudflare?: CloudflareSettings; ngrok?: NgrokSettings }
interface CloudflareWhy { step: string; need: string }
/** What Cloudflare answers with, as far as it is read here: a zone, and anything with an id (a tunnel, a DNS record). */
interface Entry { id: string; token?: unknown }
interface Zone extends Entry { account: Entry }
interface NgrokEntry { msg?: string; url?: unknown; lvl?: string; err?: unknown }

/** Calls `onLine` with each whole line an agent prints, however its chunks cut them. */
function lineReader(onLine: (line: string) => void): (chunk: Buffer | string) => void {
  let rest = '';
  return (chunk) => {

    const text = rest + chunk.toString();
    const end = text.lastIndexOf('\n') + 1;
    rest = text.slice(end);
    for (const line of text.slice(0, end).split('\n')) if (line.trim()) onLine(line);
  };
}

/** What runAgent tells its caller: a line of output, the end of the process (or that it never began), and a fault of a process that runs. */
interface AgentEvents {
  onLine: (line: string) => void;
  onEnd: (proc: AgentProcess | null, patch: Partial<AgentState>, how: string) => void;
  onError: (message: string) => void;
}

/** Start an agent and follow it. Throws what `spawn` throws. */
function runAgent(spawn: Spawn, spec: CommandSpec, { onLine, onEnd, onError }: AgentEvents): AgentProcess {
  const proc = spawn(spec.bin, spec.args, { env: { ...process.env, ...spec.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout?.on('data', lineReader(onLine));
  proc.stderr?.on('data', lineReader(onLine));
  proc.on('error', (err: Error) => {
    // A process that never started has no pid, and no exit follows its error.
    if (proc.pid === undefined) onEnd(proc, { error: err.message }, 'could not be started');
    else onError(err.message);
  });
  proc.on('exit', (code: number | null, signal: string | null) => onEnd(proc, {}, `exited (${signal || code})`));
  return proc;
}

/** What a start came to: the process, or the message that says why there is none; null when it is no longer wanted or its failure was told to `onEnd`. */
type Started = { proc: AgentProcess; error?: undefined } | { proc: null; error: string } | null;

/** Asks for the command (it may take a while, to open a token) and starts the agent, unless `stale()` says it is no longer wanted. */
async function startAgent(command: () => CommandSpec | Promise<CommandSpec>, spawn: Spawn, events: AgentEvents, stale: () => boolean): Promise<Started> {
  let spec: CommandSpec;
  try {
    spec = await command();
  } catch (err) {
    return stale() ? null : { proc: null, error: messageOf(err) };
  }
  if (stale()) return null;
  try {
    return { proc: runAgent(spawn, spec, events) };
  } catch (err) {
    events.onEnd(null, { error: messageOf(err) }, 'could not be started');
    return null;
  }
}

/**
 * One agent process, kept running while wanted. `command()` gives what to run
 * (or throws a message to show; it may take a while, to open a token), and `parse(line)` turns its output into
 * { url } once it publishes and { error } when it complains; { refused: true }
 * too when its token was turned down, and then it is not started again until
 * its settings change or access is turned on again.
 */
function supervise({ name, spawn, command, parse, log, onChange, restartDelaysMs }: {
  name: string;
  spawn: Spawn;
  command: () => CommandSpec | Promise<CommandSpec>;
  parse: (line: string) => ParseResult | null;
  log: Logger;
  onChange: () => void;
  restartDelaysMs: number[];
}): Supervisor {
  let child: AgentProcess | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wanted = false;
  let attempt = 0; // counts the starts and the stops: a start that finds it changed while it waited for its command is no longer wanted
  let failures = 0;
  let refused = false;
  let state: AgentState = { running: false, url: null, error: null };

  const set = (patch: Partial<AgentState>) => { state = { ...state, ...patch }; onChange(); };

  /** The agent is gone: it exited, or it never started. Say so, and start it again after the back-off. */
  function ended(proc: AgentProcess | null, patch: Partial<AgentState>, how: string) {
    if (child !== proc) return;
    child = null;
    set({ running: false, url: null, ...patch });
    if (!wanted || refused) return;
    const delay = restartDelaysMs[Math.min(failures, restartDelaysMs.length - 1)];
    failures += 1;
    log.warn(`[tunnel] ${name} ${how}, starting it again in ${delay} ms`);
    timer = setTimeout(launch, delay);
  }

  const onLine = (line: string) => {
    const found = parse(line);
    if (!found) return;
    if (found.url) failures = 0;
    if (found.refused) refused = true;
    const { refused: _, ...patch } = found;
    set(patch);
  };

  async function begin(mine: number) {
    const started = await startAgent(command, spawn, { onLine, onEnd: ended, onError: (error) => set({ error }) }, () => mine !== attempt);
    if (started === null) return;
    child = started.proc;
    set(started.proc ? { running: true, url: null } : { running: false, url: null, error: started.error });
  }

  function launch() {
    timer = undefined;
    attempt += 1;
    void begin(attempt);
  }

  return {
    start() {
      wanted = true;
      refused = false;
      if (!child && !timer) launch();
    },
    stop() {
      wanted = false;
      attempt += 1;
      clearTimeout(timer);
      timer = undefined;
      const proc = child;
      child = null;
      if (proc) proc.kill();
      set({ running: false, url: null });
    },
    /** Start again, e.g. after its settings changed. */
    restart() {
      this.stop();
      this.start();
    },
    reset() {
      failures = 0;
      refused = false;
      set({ error: null });
    },
    state: () => state,
  };
}

const TUNNEL_EDIT = 'Account › Cloudflare Tunnel › Edit';
const DNS_EDIT = 'Zone › DNS › Edit';

const isText = (value: unknown): value is string => typeof value === 'string';
const isEntry = (value: unknown): value is Entry => isText(fieldsOf(value).id);
const isEntries = (value: unknown): value is Entry[] => isList(value) && value.every(isEntry);
const isZone = (value: unknown): value is Zone => isEntry(value) && isEntry(fieldsOf(value).account);
const isZones = (value: unknown): value is Zone[] => isList(value) && value.every(isZone);

/** Cloudflare's answer to a failed call (`step`, which needs `need`), in words the user can act on. */
function cloudflareError(status: number, errors: unknown, { step, need }: CloudflareWhy): string {
  const { code, message, error_chain: chain } = fieldsOf(isList(errors) ? errors[0] : undefined);
  const codes = [code, ...(isList(chain) ? chain : []).map((e) => fieldsOf(e).code)];
  if (codes.some((each) => each === 6003 || each === 6111 || each === 9106)) {
    return 'The Cloudflare token is not valid: copy it again from the Cloudflare dashboard (My Profile, API Tokens).';
  }
  if (status === 401 || status === 403 || code === 10000 || code === 9109) {
    return `Cloudflare refused ${step}: the token needs the permission ${need}.`;
  }
  return `Cloudflare: ${messageOf(message || `HTTP ${status}`)}`;
}

/** The address each running tunnel publishes, as the phone dials it. */
function routesOf(agents: Record<string, Supervisor>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, agent] of Object.entries(agents)) {
    const { url } = agent.state();
    if (url) out[name] = url;
  }
  return out;
}

/** Delete a stored Cloudflare tunnel and its DNS record; `call` asks Cloudflare's API. */
async function deleteTunnel(call: (method: string, apiPath: string) => Promise<unknown>, stored: unknown): Promise<void> {
  const { accountId, tunnelId, zoneId, recordId } = fieldsOf(stored);
  const tunnel = `/accounts/${String(accountId)}/cfd_tunnel/${String(tunnelId)}`;
  // A tunnel with connections cannot be deleted: drop them first.
  await call('DELETE', `${tunnel}/connections`).catch(() => {});
  await call('DELETE', tunnel);
  const record = `/zones/${String(zoneId)}/dns_records/${String(recordId)}`;
  if (recordId) await call('DELETE', record);
}

/** The tunnels' settings as `createTokens` needs them. */
interface TokenDeps {
  secrets: () => SecretBox;
  /** As stored: read field by field. */
  config: () => Record<string, unknown>;
  /** Stores a tunnel's token in the place of the one it has. */
  keep: (name: keyof TunnelSettings, token: string) => void;
  /** Whether remote access is on. */
  active: () => boolean;
  log: Logger;
}

/**
 * The token of a tunnel, opened in the mode that sealed it. A token that was sealed in another mode (an earlier version's
 * safeStorage, a build made on this computer) is sealed again in this build's mode once it has been read; a read that fails
 * leaves it as it was, and the error says so where the tunnel's status shows it.
 */
function createTokens({ secrets, config, keep, active, log }: TokenDeps): (name: keyof TunnelSettings) => Promise<string> {
  /** Puts the token back sealed in this build's mode, unless it changed meanwhile or access went off (best effort). */
  async function sealAgain(name: keyof TunnelSettings, old: string, plain: string) {
    try {
      const fresh = await secrets().seal(plain);
      if (active() && fieldsOf(config()[name]).token === old) keep(name, fresh);
    } catch (err) {
      log.warn(`[tunnel] the ${name} token could not be sealed again: ${messageOf(err)}`);
    }
  }
  return async (name) => {
    const stored = narrowed(fieldsOf(config()[name]).token, isText, 'an encrypted token');
    const opened = await secrets().open(stored).catch((error: unknown) => {
      throw new Error(`The ${name === 'cloudflare' ? 'Cloudflare' : 'ngrok'} token could not be read (${messageOf(error)}). Allow the keychain when it asks, or set the tunnel up again.`);
    });
    if (opened.reseal) void sealAgain(name, stored, opened.plain);
    return opened.plain;
  };
}

function createRemoteTunnels({
  getSetting, setSetting, secrets, spawn, fetch, log, port, configDir,
  findBinary: find = findBinary, restartDelaysMs = RESTART_DELAYS_MS, onChange = () => {},
}: {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  secrets: () => SecretBox;
  spawn: Spawn;
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body: string | undefined }) => Promise<{ status: number; json(): Promise<unknown> }>;
  log: Logger;
  port: () => number;
  configDir: string;
  findBinary?: (name: string) => string | null;
  restartDelaysMs?: number[];
  onChange?: () => void;
}) {
  let active = false;
  const config = () => fieldsOf(getSetting('remoteTunnels'));
  const save = (patch: { [K in keyof TunnelSettings]: TunnelSettings[K] | undefined }) => { // a key set to undefined is removed
    const next: Record<string, unknown> = { ...config(), ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    setSetting('remoteTunnels', next);
  };
  const tokenOf = createTokens({ secrets, config, active: () => active, log, keep: (name, token) => { save({ [name]: { ...fieldsOf(config()[name]), token } }); } });
  const binary = (name: string) => {
    const found = find(name);
    if (!found) throw new Error(`${name} is not installed. Install it with: brew install ${name}`);
    return found;
  };

  const cloudflare = supervise({
    name: 'cloudflared', spawn, log, onChange, restartDelaysMs,
    command: async () => {
      const cf = fieldsOf(config().cloudflare);
      if (cf.port !== port()) throw new Error(`The tunnel points to port ${String(cf.port)}: set Cloudflare up again for port ${port()}.`);
      return { bin: binary('cloudflared'), args: ['tunnel', '--no-autoupdate', 'run'], env: { TUNNEL_TOKEN: await tokenOf('cloudflare') } };
    },
    parse: (line: string) => {
      if (/Registered tunnel connection/.test(line)) return { url: `wss://${String(fieldsOf(config().cloudflare).hostname)}`, error: null };
      const error = /\sERR\s+(.*)$/.exec(line);
      if (!error) return null;
      return { error: error[1].trim(), refused: /Unauthorized|token is not valid|Invalid tunnel secret/i.test(line) };
    },
  });

  // ngrok wants a config file; this one only turns off its web page and update check.
  const ngrokConfig = () => {
    const file = path.join(configDir, 'ngrok.yml');
    if (!fs.existsSync(file)) {
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(file, 'version: "3"\nagent:\n  web_addr: false\n  update_check: false\n');
    }
    return file;
  };
  const ngrok = supervise({
    name: 'ngrok', spawn, log, onChange, restartDelaysMs,
    command: async () => {
      const ng = fieldsOf(config().ngrok);
      const bin = binary('ngrok');
      const args = ['http', String(port()), '--log', 'stdout', '--log-format', 'json', '--config', ngrokConfig()];
      const domain = String(ng.domain);
      if (ng.domain) args.push('--url', `https://${domain}`);
      return { bin, args, env: { NGROK_AUTHTOKEN: await tokenOf('ngrok') } };
    },
    parse: (line: string) => {
      let entry: NgrokEntry;
      try { entry = JSON.parse(line); } catch { return null; }
      if (entry.msg === 'started tunnel' && typeof entry.url === 'string') return { url: entry.url.replace(/^https?:/, 'wss:'), error: null };
      if (entry.lvl === 'eror' && entry.err && entry.err !== '<nil>') {
        const text = String(entry.err).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const code = text.find((l) => /^ERR_NGROK_\d+$/.test(l));
        // ERR_NGROK_10x: the authtoken itself; trying again with it is pointless.
        const refused = /^authentication failed/i.test(text[0]) || /^ERR_NGROK_10\d$/.test(code || '');
        return { error: code && text[0] !== code ? `${text[0]} (${code})` : text[0], refused };
      }
      return null;
    },
  });
  const agents: Record<keyof TunnelSettings, Supervisor> = { cloudflare, ngrok };

  /** Run the agents that are set up, while remote access is on. */
  function start() {
    active = true;
    for (const [name, agent] of Object.entries(agents)) if (config()[name]) agent.start();
  }

  function stop() {
    active = false;
    for (const agent of Object.values(agents)) agent.stop();
  }

  const routes = () => routesOf(agents);

  function status() {
    const cfg = config();
    return {
      cloudflare: { configured: !!cfg.cloudflare, hostname: fieldsOf(cfg.cloudflare).hostname || null, ...cloudflare.state() },
      ngrok: { configured: !!cfg.ngrok, domain: fieldsOf(cfg.ngrok).domain || null, ...ngrok.state() },
    };
  }

  async function cf(token: string, method: string, apiPath: string, body?: unknown, why: CloudflareWhy = { step: 'this', need: `${TUNNEL_EDIT} and ${DNS_EDIT}` }): Promise<unknown> {
    const res = await fetch(CF_API + apiPath, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = fieldsOf(await res.json().catch(() => null));
    if (!data.success) throw new Error(cloudflareError(res.status, data.errors, why));
    return data.result;
  }

  /**
   * Make (or reuse) a tunnel named for `name.domain`, point it at this
   * server's port and give it a DNS record. The API token is not kept.
   */
  async function setupCloudflare({ apiToken, domain, name }: { apiToken?: string; domain?: string; name?: string }) {
    const zoneName = String(domain || '').trim().toLowerCase().replace(/\.$/, '');
    const label = String(name || '').trim().toLowerCase();
    if (!apiToken) throw new Error('Paste a Cloudflare API token.');
    if (!DOMAIN_RE.test(zoneName)) throw new Error('Write the domain, like example.com.');
    if (!NAME_RE.test(label)) throw new Error('The name must be one word of letters, digits and dashes, like axiboard (no dots).');
    const hostname = `${label}.${zoneName}`;
    const zones = narrowed(await cf(apiToken, 'GET', `/zones?name=${encodeURIComponent(zoneName)}`, undefined, { step: 'reading the domain', need: DNS_EDIT }), isZones, 'a list of Cloudflare zones');
    if (!zones.length) throw new Error(`The token cannot see ${zoneName}: is the domain on this Cloudflare account, and the token allowed on it?`);
    const zone = zones[0];
    const accountId = zone.account.id;

    const records = narrowed(await cf(apiToken, 'GET', `/zones/${zone.id}/dns_records?name=${encodeURIComponent(hostname)}`, undefined, { step: 'reading the DNS records', need: DNS_EDIT }), isList, 'a list of DNS records');
    const tunnelName = `axiboard-${hostname}`;
    const existing = narrowed(await cf(apiToken, 'GET', `/accounts/${accountId}/cfd_tunnel?name=${encodeURIComponent(tunnelName)}&is_deleted=false`, undefined, { step: 'reading the tunnels', need: TUNNEL_EDIT }), isEntries, 'a list of tunnels');
    let tunnelId: string | undefined;
    let token: unknown;
    if (existing.length) {
      tunnelId = existing[0].id;
      token = await cf(apiToken, 'GET', `/accounts/${accountId}/cfd_tunnel/${tunnelId}/token`, undefined, { step: 'reading the tunnel token', need: TUNNEL_EDIT });
    }
    const content = (id: string) => `${id}.cfargotunnel.com`;
    const ours = (record: unknown) => fieldsOf(record).type === 'CNAME' && tunnelId && fieldsOf(record).content === content(tunnelId);
    if (records.length && !records.every(ours)) {
      throw new Error(`${hostname} already has a DNS record: choose another name.`);
    }
    if (!tunnelId) {
      const created = narrowed(await cf(apiToken, 'POST', `/accounts/${accountId}/cfd_tunnel`, { name: tunnelName, config_src: 'cloudflare' }, { step: 'creating the tunnel', need: TUNNEL_EDIT }), isEntry, 'a Cloudflare tunnel');
      tunnelId = created.id;
      token = created.token || await cf(apiToken, 'GET', `/accounts/${accountId}/cfd_tunnel/${tunnelId}/token`, undefined, { step: 'reading the tunnel token', need: TUNNEL_EDIT });
    }
    await cf(apiToken, 'PUT', `/accounts/${accountId}/cfd_tunnel/${tunnelId}/configurations`, {
      config: { ingress: [{ hostname, service: `http://localhost:${port()}`, originRequest: {} }, { service: 'http_status:404' }] },
    }, { step: 'configuring the tunnel', need: TUNNEL_EDIT });
    const record = narrowed(records.length
      ? records[0]
      : await cf(apiToken, 'POST', `/zones/${zone.id}/dns_records`, { type: 'CNAME', name: hostname, content: content(tunnelId), proxied: true }, { step: 'creating the DNS record', need: DNS_EDIT }), isEntry, 'a DNS record');

    save({ cloudflare: { hostname, accountId, zoneId: zone.id, tunnelId, recordId: record.id, port: port(), token: await secrets().seal(narrowed(token, isText, 'a tunnel token')) } });
    log.info(`[tunnel] Cloudflare set up for ${hostname}`);
    cloudflare.reset();
    if (active) cloudflare.restart();
    return status();
  }

  /** Stop and forget the Cloudflare tunnel; with the API token, delete it and its record too. */
  async function removeCloudflare({ apiToken }: { apiToken?: string } = {}) {
    const cfg = config().cloudflare;
    cloudflare.stop();
    if (cfg && apiToken) await deleteTunnel((method, apiPath) => cf(apiToken, method, apiPath), cfg);
    save({ cloudflare: undefined });
    onChange();
    return status();
  }

  /** ngrok with the account's authtoken, on its own free domain unless one is given. */
  async function setupNgrok({ authtoken, domain }: { authtoken?: string; domain?: string }) {
    const token = String(authtoken || '').trim();
    if (!token) throw new Error('Paste your ngrok authtoken.');
    const own = String(domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (own && !DOMAIN_RE.test(own)) throw new Error('Write the domain alone, like name.ngrok-free.app, or leave it empty.');
    save({ ngrok: { domain: own || null, token: await secrets().seal(token) } });
    ngrok.reset();
    if (active) ngrok.restart();
    return status();
  }

  function removeNgrok() {
    ngrok.stop();
    save({ ngrok: undefined });
    onChange();
    return status();
  }

  /** The server moved to another port: ngrok follows; Cloudflare's tunnel says it must be set up again. */
  function portChanged() {
    if (!active) return;
    for (const [name, agent] of Object.entries(agents)) if (config()[name]) agent.restart();
  }

  return { start, stop, routes, status, setupCloudflare, removeCloudflare, setupNgrok, removeNgrok, portChanged };
}

export { createRemoteTunnels, findBinary };
