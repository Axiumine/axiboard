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
import { fieldsOf, messageOf, present } from '../common/unknown-values';
import { findBinary } from './find-binary';
import { supervise, type Logger, type ParseResult, type Spawn, type Supervisor } from './remote-tunnel-agent';
import { cloudflareApi, deleteTunnel, isText, provisionTunnel, type Fetch } from './remote-tunnel-cloudflare';
import type { SecretBox } from './secret-box';

const RESTART_DELAYS_MS = [1000, 2000, 5000, 10_000, 30_000, 60_000];
/** One label of a DNS name: 1 to 63 letters, digits and dashes, with no dash at either end. */
const isLabel = (text: string): boolean => /^[a-z0-9-]{1,63}$/.test(text) && !text.startsWith('-') && !text.endsWith('-');

/** A domain: one label or more, then a top-level one of letters. */
function isDomain(text: string): boolean {
  const labels = text.split('.');
  const top = present(labels.pop(), 'top-level domain');
  return labels.length > 0 && labels.every(isLabel) && /^[a-z]{2,}$/.test(top);
}

/** What a line of a text does not hold. */
const LINE_END = /[\n\r\u2028\u2029]/;

/** An address without the path written after it; one with a line end there is left as it is, to be refused. */
function withoutPath(address: string): string {
  const slash = address.indexOf('/');
  return slash < 0 || LINE_END.test(address.slice(slash)) ? address : address.slice(0, slash);
}

const asText = (value: unknown): string => String(value);

/** What setting a tunnel up stores. What is read back is not trusted to have this shape: it is read field by field. */
interface CloudflareSettings {
  hostname: string;
  accountId: string;
  zoneId: string;
  tunnelId: string;
  recordId?: string;
  port: number;
  token: string;
}
interface NgrokSettings {
  domain: string | null;
  token: string;
}
interface TunnelSettings {
  cloudflare?: CloudflareSettings;
  ngrok?: NgrokSettings;
}
interface NgrokEntry {
  msg?: string;
  url?: unknown;
  lvl?: string;
  err?: unknown;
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
    const opened = await secrets()
      .open(stored)
      .catch((error: unknown) => {
        throw new Error(`The ${name === 'cloudflare' ? 'Cloudflare' : 'ngrok'} token could not be read (${messageOf(error)}). Allow the keychain when it asks, or set the tunnel up again.`);
      });
    if (opened.reseal) void sealAgain(name, stored, opened.plain);
    return opened.plain;
  };
}

interface TunnelOptions {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  secrets: () => SecretBox;
  spawn: Spawn;
  fetch: Fetch;
  log: Logger;
  port: () => number;
  configDir: string;
  findBinary?: (name: string) => string | null;
  restartDelaysMs?: number[];
  onChange?: () => void;
}

type Patch = { [K in keyof TunnelSettings]?: TunnelSettings[K] | undefined };

/** The tunnels' settings, read and written. */
function createConfig({ getSetting, setSetting }: Pick<TunnelOptions, 'getSetting' | 'setSetting'>) {
  const config = () => fieldsOf(getSetting('remoteTunnels'));
  const save = (patch: Patch) => {
    // a key set to undefined is removed
    const next: Record<string, unknown> = { ...config(), ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined) Reflect.deleteProperty(next, key);
    setSetting('remoteTunnels', next);
  };
  return { config, save };
}

/** What the agents and the setups share. */
interface Tunnels extends TunnelOptions, ReturnType<typeof createConfig> {
  restartDelaysMs: number[];
  onChange: () => void;
  findBinary: (name: string) => string | null;
  isActive: () => boolean;
  tokenOf: (name: keyof TunnelSettings) => Promise<string>;
}

/** Where each program is got from where there is no Homebrew. */
const PAGES = { cloudflared: 'https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/', ngrok: 'https://ngrok.com/download' };

function binaryOf({ findBinary: find }: Tunnels, name: keyof typeof PAGES): string {
  const found = find(name);
  if (found) return found;
  const how = process.platform === 'darwin' ? `Install it with: brew install ${name}` : `Get it from ${PAGES[name]}`;
  throw new Error(`${name} is not installed. ${how}`);
}

/** What a line of cloudflared's says after "ERR", the first one with no line end after it; null without one. */
function errorSaid(line: string): string | null {
  for (const found of line.matchAll(/\sERR(?=\s)/g)) {
    const said = line.slice(found.index + found[0].length).trimStart();
    if (!LINE_END.test(said)) return said.trim();
  }
  return null;
}

function cloudflaredLine(tunnels: Tunnels, line: string): ParseResult | null {
  if (/Registered tunnel connection/.test(line)) return { url: `wss://${String(fieldsOf(tunnels.config().cloudflare).hostname)}`, error: null };
  const error = errorSaid(line);
  if (error === null) return null;
  return { error, refused: /Unauthorized|token is not valid|Invalid tunnel secret/i.test(line) };
}

function cloudflaredAgent(tunnels: Tunnels): Supervisor {
  const { spawn, log, onChange, restartDelaysMs, port } = tunnels;
  return supervise({
    name: 'cloudflared',
    spawn,
    log,
    onChange,
    restartDelaysMs,
    command: async () => {
      const cf = fieldsOf(tunnels.config().cloudflare);
      if (cf.port !== port()) throw new Error(`The tunnel points to port ${String(cf.port)}: set Cloudflare up again for port ${port()}.`);
      return { bin: binaryOf(tunnels, 'cloudflared'), args: ['tunnel', '--no-autoupdate', 'run'], env: { TUNNEL_TOKEN: await tunnels.tokenOf('cloudflare') } };
    },
    parse: (line: string) => cloudflaredLine(tunnels, line),
  });
}

/** ngrok wants a config file; this one only turns off its web page and update check. */
function ngrokConfig(configDir: string): string {
  const file = path.join(configDir, 'ngrok.yml');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(file, 'version: "3"\nagent:\n  web_addr: false\n  update_check: false\n');
  }
  return file;
}

/** What a complaint of ngrok's says, and whether it turned the authtoken down. */
function ngrokError(err: unknown): ParseResult {
  const text = String(err)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  // A complaint of blank lines says nothing, and is no reason to stop reading the agent.
  const first = text[0] ?? '';
  const code = text.find((l) => /^ERR_NGROK_\d+$/.test(l));
  // ERR_NGROK_10x: the authtoken itself; trying again with it is pointless.
  const refused = /^authentication failed/i.test(first) || /^ERR_NGROK_10\d$/.test(code || '');
  return { error: code && first !== code ? `${first} (${code})` : first || null, refused };
}

function ngrokLine(line: string): ParseResult | null {
  let entry: NgrokEntry;
  try {
    entry = JSON.parse(line) as NgrokEntry;
  } catch {
    return null;
  }
  if (entry.msg === 'started tunnel' && typeof entry.url === 'string') return { url: entry.url.replace(/^https?:/, 'wss:'), error: null };
  if (entry.lvl === 'eror' && entry.err && entry.err !== '<nil>') return ngrokError(entry.err);
  return null;
}

function ngrokAgent(tunnels: Tunnels): Supervisor {
  const { spawn, log, onChange, restartDelaysMs, port, configDir } = tunnels;
  return supervise({
    name: 'ngrok',
    spawn,
    log,
    onChange,
    restartDelaysMs,
    command: async () => {
      const ng = fieldsOf(tunnels.config().ngrok);
      const bin = binaryOf(tunnels, 'ngrok');
      const args = ['http', String(port()), '--log', 'stdout', '--log-format', 'json', '--config', ngrokConfig(configDir)];
      const domain = String(ng.domain);
      if (ng.domain) args.push('--url', `https://${domain}`);
      return { bin, args, env: { NGROK_AUTHTOKEN: await tunnels.tokenOf('ngrok') } };
    },
    parse: ngrokLine,
  });
}

/** What a window asks a setup with: what was typed in its fields, or anything else. */
interface CloudflareParams {
  apiToken?: string;
  domain?: unknown;
  name?: unknown;
}

interface NgrokParams {
  authtoken?: unknown;
  domain?: unknown;
}

/** The domain and the host name a setup asks for, as Cloudflare takes them. */
function hostOf({ apiToken, domain, name }: CloudflareParams): { apiToken: string; zoneName: string; hostname: string } {
  const zoneName = asText(domain || '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  const label = asText(name || '')
    .trim()
    .toLowerCase();
  if (!apiToken) throw new Error('Paste a Cloudflare API token.');
  if (!isDomain(zoneName)) throw new Error('Write the domain, like example.com.');
  // One label, as Cloudflare's free certificate covers *.domain but not deeper.
  if (!isLabel(label)) throw new Error('The name must be one word of letters, digits and dashes, like axiboard (no dots).');
  return { apiToken, zoneName, hostname: `${label}.${zoneName}` };
}

/**
 * Make (or reuse) a tunnel named for `name.domain`, point it at this
 * server's port and give it a DNS record. The API token is not kept.
 */
async function setUpCloudflare(tunnels: Tunnels, agent: Supervisor, params: CloudflareParams): Promise<void> {
  const { fetch, save, secrets, port, log } = tunnels;
  const { apiToken, zoneName, hostname } = hostOf(params);
  const { token, ...made } = await provisionTunnel(cloudflareApi(fetch, apiToken), { zoneName, hostname, port });
  save({ cloudflare: { hostname, ...made, port: port(), token: await secrets().seal(narrowed(token, isText, 'a tunnel token')) } });
  log.info(`[tunnel] Cloudflare set up for ${hostname}`);
  agent.reset();
  if (tunnels.isActive()) agent.restart();
}

/** ngrok with the account's authtoken, on its own free domain unless one is given. */
async function setUpNgrok(tunnels: Tunnels, agent: Supervisor, { authtoken, domain }: NgrokParams): Promise<void> {
  const { save, secrets } = tunnels;
  const token = asText(authtoken || '').trim();
  if (!token) throw new Error('Paste your ngrok authtoken.');
  const written = asText(domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '');
  const own = withoutPath(written);
  if (own && !isDomain(own)) throw new Error('Write the domain alone, like name.ngrok-free.app, or leave it empty.');
  save({ ngrok: { domain: own || null, token: await secrets().seal(token) } });
  agent.reset();
  if (tunnels.isActive()) agent.restart();
}

/** What a tunnel's settings and its agent say of it. */
function statusOf(tunnels: Tunnels, agents: Record<keyof TunnelSettings, Supervisor>) {
  const cfg = tunnels.config();
  return {
    cloudflare: { configured: !!cfg.cloudflare, hostname: fieldsOf(cfg.cloudflare).hostname || null, ...agents.cloudflare.state() },
    ngrok: { configured: !!cfg.ngrok, domain: fieldsOf(cfg.ngrok).domain || null, ...agents.ngrok.state() },
  };
}

/** The setups and the removals, each answering the status after it. */
function settingUp(tunnels: Tunnels, agents: Record<keyof TunnelSettings, Supervisor>) {
  const { save, onChange, fetch } = tunnels;
  const status = () => statusOf(tunnels, agents);
  return {
    status,
    async setupCloudflare(params: CloudflareParams) {
      await setUpCloudflare(tunnels, agents.cloudflare, params);
      return status();
    },
    /** Stop and forget the Cloudflare tunnel; with the API token, delete it and its record too. */
    async removeCloudflare({ apiToken }: { apiToken?: string } = {}) {
      const cfg = tunnels.config().cloudflare;
      agents.cloudflare.stop();
      if (cfg && apiToken) await deleteTunnel(cloudflareApi(fetch, apiToken), cfg);
      save({ cloudflare: undefined });
      onChange();
      return status();
    },
    async setupNgrok(params: NgrokParams) {
      await setUpNgrok(tunnels, agents.ngrok, params);
      return status();
    },
    removeNgrok() {
      agents.ngrok.stop();
      save({ ngrok: undefined });
      onChange();
      return status();
    },
  };
}

function createRemoteTunnels({ findBinary: find = findBinary, restartDelaysMs = RESTART_DELAYS_MS, onChange = () => {}, ...options }: TunnelOptions) {
  let active = false;
  const { config, save } = createConfig(options);
  const tokenOf = createTokens({
    secrets: options.secrets,
    config,
    active: () => active,
    log: options.log,
    keep: (name, token) => {
      save({ [name]: { ...fieldsOf(config()[name]), token } });
    },
  });
  const tunnels: Tunnels = { ...options, config, save, restartDelaysMs, onChange, findBinary: find, isActive: () => active, tokenOf };
  const agents: Record<keyof TunnelSettings, Supervisor> = { cloudflare: cloudflaredAgent(tunnels), ngrok: ngrokAgent(tunnels) };

  /** Run the agents that are set up, while remote access is on. */
  function start() {
    active = true;
    for (const [name, agent] of Object.entries(agents)) if (config()[name]) agent.start();
  }

  function stop() {
    active = false;
    for (const agent of Object.values(agents)) agent.stop();
  }

  /** The server moved to another port: ngrok follows; Cloudflare's tunnel says it must be set up again. */
  function portChanged() {
    if (!active) return;
    for (const [name, agent] of Object.entries(agents)) if (config()[name]) agent.restart();
  }

  return { start, stop, routes: () => routesOf(agents), portChanged, ...settingUp(tunnels, agents) };
}

export { createRemoteTunnels, findBinary };
