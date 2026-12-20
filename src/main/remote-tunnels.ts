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
interface CloudflareSettings {
  hostname: string; accountId: string; zoneId: string; tunnelId: string; recordId?: string; port: number; token: string;
}
interface NgrokSettings { domain: string | null; token: string }
interface TunnelSettings { cloudflare?: CloudflareSettings; ngrok?: NgrokSettings }
interface CloudflareApiError { code?: number; message?: string; error_chain?: { code?: number }[] }
interface CloudflareResponse { success?: boolean; result?: unknown; errors?: CloudflareApiError[] }
interface CloudflareWhy { step: string; need: string }
interface DnsRecord { id: string; type: string; content: string }
interface NgrokEntry { msg?: string; url?: unknown; lvl?: string; err?: unknown }

/** Calls `onLine` with each whole line an agent prints, however its chunks cut them. */
function lineReader(onLine: (line: string) => void): (chunk: Buffer | string) => void {
  let rest = '';
  return (chunk) => {
    const lines = (rest + chunk.toString()).split('\n');
    rest = lines.pop() as string;
    for (const line of lines) if (line.trim()) onLine(line);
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
  let spec: CommandSpec | Error;
  try {
    spec = await command();
  } catch (err) {
    spec = err as Error;
  }
  if (stale()) return null;
  if (spec instanceof Error) return { proc: null, error: spec.message };
  try {
    return { proc: runAgent(spawn, spec, events) };
  } catch (err) {
    events.onEnd(null, { error: (err as Error).message }, 'could not be started');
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
  let timer: ReturnType<typeof setTimeout> | null = null;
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
    timer = null;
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
      clearTimeout(timer as ReturnType<typeof setTimeout>);
      timer = null;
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

/** Cloudflare's answer to a failed call (`step`, which needs `need`), in words the user can act on. */
function cloudflareError(status: number, error: CloudflareApiError | undefined, { step, need }: CloudflareWhy): string {
  const codes = [error?.code, ...(error?.error_chain || []).map((e) => e.code)];
  if (codes.some((code) => code === 6003 || code === 6111 || code === 9106)) {
    return 'The Cloudflare token is not valid: copy it again from the Cloudflare dashboard (My Profile, API Tokens).';
  }
  if (status === 401 || status === 403 || error?.code === 10000 || error?.code === 9109) {
    return `Cloudflare refused ${step}: the token needs the permission ${need}.`;
  }
  return `Cloudflare: ${error?.message || `HTTP ${status}`}`;
}

/** The tunnels' settings as `createTokens` needs them. */
interface TokenDeps {
  secrets: () => SecretBox;
  config: () => TunnelSettings;
  save: (patch: Partial<TunnelSettings>) => void;
  /** Whether remote access is on. */
  active: () => boolean;
  log: Logger;
}

/**
 * The token of a tunnel, opened in the mode that sealed it. A token that was sealed in another mode (an earlier version's
 * safeStorage, a build made on this computer) is sealed again in this build's mode once it has been read; a read that fails
 * leaves it as it was, and the error says so where the tunnel's status shows it.
 */
function createTokens({ secrets, config, save, active, log }: TokenDeps): (name: keyof TunnelSettings) => Promise<string> {
  /** Puts the token back sealed in this build's mode, unless it changed meanwhile or access went off (best effort). */
  async function sealAgain(name: keyof TunnelSettings, old: string, plain: string) {
    try {
      const fresh = await secrets().seal(plain);
      const now = config()[name];
      if (active() && now?.token === old) save({ [name]: { ...now, token: fresh } });
    } catch (err) {
      log.warn(`[tunnel] the ${name} token could not be sealed again: ${(err as Error).message}`);
    }
  }
  return async (name) => {
    const stored = (config()[name] as CloudflareSettings | NgrokSettings).token;
    const opened = await secrets().open(stored).catch((error: unknown) => {
      throw new Error(`The ${name === 'cloudflare' ? 'Cloudflare' : 'ngrok'} token could not be read (${(error as Error).message}). Allow the keychain when it asks, or set the tunnel up again.`);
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
  const config = (): TunnelSettings => (getSetting('remoteTunnels') as TunnelSettings | null | undefined) || {};
  const save = (patch: Partial<TunnelSettings>) => {
    const next = { ...config(), ...patch };
    for (const key of Object.keys(next) as (keyof TunnelSettings)[]) if (next[key] === undefined) delete next[key];
    setSetting('remoteTunnels', next);
  };
  const tokenOf = createTokens({ secrets, config, save, active: () => active, log });
  const binary = (name: string) => {
    const found = find(name);
    if (!found) throw new Error(`${name} is not installed. Install it with: brew install ${name}`);
    return found;
  };

  const cloudflare = supervise({
    name: 'cloudflared', spawn, log, onChange, restartDelaysMs,
    command: async () => {
      const cf = config().cloudflare as CloudflareSettings;
      if (cf.port !== port()) throw new Error(`The tunnel points to port ${cf.port}: set Cloudflare up again for port ${port()}.`);
      return { bin: binary('cloudflared'), args: ['tunnel', '--no-autoupdate', 'run'], env: { TUNNEL_TOKEN: await tokenOf('cloudflare') } };
    },
    parse: (line: string) => {
      if (/Registered tunnel connection/.test(line)) return { url: `wss://${config().cloudflare?.hostname}`, error: null };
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
      const ng = config().ngrok as NgrokSettings;
      const bin = binary('ngrok');
      const args = ['http', String(port()), '--log', 'stdout', '--log-format', 'json', '--config', ngrokConfig()];
      if (ng.domain) args.push('--url', `https://${ng.domain}`);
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
    for (const [name, agent] of Object.entries(agents) as [keyof TunnelSettings, Supervisor][]) if (config()[name]) agent.start();
  }

  function stop() {
    active = false;
    for (const agent of Object.values(agents)) agent.stop();
  }

  /** The address each running tunnel publishes, as the phone dials it. */
  function routes() {
    const out: Record<string, string> = {};
    for (const [name, agent] of Object.entries(agents)) if (agent.state().url) out[name] = agent.state().url as string;
    return out;
  }

  function status() {
    const cfg = config();
    return {
      cloudflare: { configured: !!cfg.cloudflare, hostname: cfg.cloudflare?.hostname || null, ...cloudflare.state() },
      ngrok: { configured: !!cfg.ngrok, domain: cfg.ngrok?.domain || null, ...ngrok.state() },
    };
  }

  async function cf<T = unknown>(token: string, method: string, apiPath: string, body?: unknown, why: CloudflareWhy = { step: 'this', need: `${TUNNEL_EDIT} and ${DNS_EDIT}` }): Promise<T> {
    const res = await fetch(CF_API + apiPath, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => null) as CloudflareResponse | null;
    if (!data?.success) throw new Error(cloudflareError(res.status, data?.errors?.[0], why));
    return data.result as T;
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
    const zones = await cf<{ id: string; account: { id: string } }[]>(apiToken, 'GET', `/zones?name=${encodeURIComponent(zoneName)}`, undefined, { step: 'reading the domain', need: DNS_EDIT });
    if (!zones.length) throw new Error(`The token cannot see ${zoneName}: is the domain on this Cloudflare account, and the token allowed on it?`);
    const zone = zones[0];
    const accountId = zone.account.id;

    const records = await cf<DnsRecord[]>(apiToken, 'GET', `/zones/${zone.id}/dns_records?name=${encodeURIComponent(hostname)}`, undefined, { step: 'reading the DNS records', need: DNS_EDIT });
    const tunnelName = `axiboard-${hostname}`;
    const existing = await cf<{ id: string }[]>(apiToken, 'GET', `/accounts/${accountId}/cfd_tunnel?name=${encodeURIComponent(tunnelName)}&is_deleted=false`, undefined, { step: 'reading the tunnels', need: TUNNEL_EDIT });
    let tunnelId: string | undefined;
    let token: string | undefined;
    if (existing.length) {
      tunnelId = existing[0].id;
      token = await cf<string>(apiToken, 'GET', `/accounts/${accountId}/cfd_tunnel/${tunnelId}/token`, undefined, { step: 'reading the tunnel token', need: TUNNEL_EDIT });
    }
    const content = (id: string) => `${id}.cfargotunnel.com`;
    const ours = (record: DnsRecord) => record.type === 'CNAME' && tunnelId && record.content === content(tunnelId);
    if (records.length && !records.every(ours)) {
      throw new Error(`${hostname} already has a DNS record: choose another name.`);
    }
    if (!tunnelId) {
      const created = await cf<{ id: string; token?: string }>(apiToken, 'POST', `/accounts/${accountId}/cfd_tunnel`, { name: tunnelName, config_src: 'cloudflare' }, { step: 'creating the tunnel', need: TUNNEL_EDIT });
      tunnelId = created.id;
      token = created.token || await cf<string>(apiToken, 'GET', `/accounts/${accountId}/cfd_tunnel/${tunnelId}/token`, undefined, { step: 'reading the tunnel token', need: TUNNEL_EDIT });
    }
    await cf(apiToken, 'PUT', `/accounts/${accountId}/cfd_tunnel/${tunnelId}/configurations`, {
      config: { ingress: [{ hostname, service: `http://localhost:${port()}`, originRequest: {} }, { service: 'http_status:404' }] },
    }, { step: 'configuring the tunnel', need: TUNNEL_EDIT });
    const record = records.length
      ? records[0]
      : await cf<DnsRecord>(apiToken, 'POST', `/zones/${zone.id}/dns_records`, { type: 'CNAME', name: hostname, content: content(tunnelId), proxied: true }, { step: 'creating the DNS record', need: DNS_EDIT });

    save({ cloudflare: { hostname, accountId, zoneId: zone.id, tunnelId, recordId: record.id, port: port(), token: await secrets().seal(token as string) } });
    log.info(`[tunnel] Cloudflare set up for ${hostname}`);
    cloudflare.reset();
    if (active) cloudflare.restart();
    return status();
  }

  /** Stop and forget the Cloudflare tunnel; with the API token, delete it and its record too. */
  async function removeCloudflare({ apiToken }: { apiToken?: string } = {}) {
    const cfg = config().cloudflare;
    cloudflare.stop();
    if (cfg && apiToken) {
      // A tunnel with connections cannot be deleted: drop them first.
      await cf(apiToken, 'DELETE', `/accounts/${cfg.accountId}/cfd_tunnel/${cfg.tunnelId}/connections`).catch(() => {});
      await cf(apiToken, 'DELETE', `/accounts/${cfg.accountId}/cfd_tunnel/${cfg.tunnelId}`);
      if (cfg.recordId) await cf(apiToken, 'DELETE', `/zones/${cfg.zoneId}/dns_records/${cfg.recordId}`);
    }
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
    for (const [name, agent] of Object.entries(agents) as [keyof TunnelSettings, Supervisor][]) if (config()[name]) agent.restart();
  }

  return { start, stop, routes, status, setupCloudflare, removeCloudflare, setupNgrok, removeNgrok, portChanged };
}

export { createRemoteTunnels, findBinary };
