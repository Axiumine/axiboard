// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-avatars.js — SSRF-safe avatar fetch for the Git Graph tab.
//
// The lookup target is derived from the repository's remote-origin URL, which
// is fully attacker-controlled (a hostile `origin`, set via addRemote/
// editRemote or simply by cloning a hostile repo, can try to point this
// main-process fetch at an internal host — this runs with none of a browser
// tab's CORS/sandbox restrictions). Defenses, checked before every request:
//
//   1. Fixed host allow-list: only 'api.github.com' and 'gravatar.com' are
//      ever contacted automatically. The repository's remote-origin host is
//      never templated into a request URL — it only ever *selects* which of
//      these fixed providers to use (github.com origin -> github provider,
//      gitlab.com origin -> gitlab provider), it never becomes the request
//      host itself. A self-hosted GitLab host is the one exception, and it
//      requires the user to have explicitly confirmed it once (stored in
//      RepoConfig.avatarsSelfHostedGitLabHost) — never auto-derived.
//   2. https only; any other scheme is rejected outright.
//   3. The hostname is resolved via DNS first, and the request is refused if
//      every resolved address is private/loopback/link-local/multicast (a
//      small hand-rolled RFC 1918/4193/link-local range check). The request
//      is then pinned to that already-checked address (so a second DNS
//      answer at connect time can't swap in a different address — TOCTOU /
//      DNS-rebinding).
//   4. A redirect is only followed when its target host matches the
//      already-validated host (or a small per-provider asset-host allow-
//      list, e.g. GitHub's own avatar CDN) — never cross-host, never to an
//      unvalidated host.
//
// On-disk cache is keyed by sha256(lowercased trimmed email), served to the
// (contextIsolated) renderer through preview-assets.js's existing
// axiboard-preview:// mechanism, exactly like any other cached asset.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns';
import https from 'https';
import { fieldsIn, messageOf, textOr } from '../common/unknown-values';
import { present } from '../common/present';
import { maybe } from '../common/maybe';
import { createPreviewAssetUrl } from './preview-assets';

/** The part of the repository's config this module reads. */
export interface AvatarRepoConfig {
  avatarsSelfHostedGitLabHost?: string | null;
}

export interface AvatarLogger {
  info?: (...args: unknown[]) => void;
}

type ResponseHeaders = Record<string, string | string[] | undefined>;

/** What a request returns, real or test-doubled. */
export interface AvatarHttpResponse {
  statusCode?: number | undefined;
  headers: ResponseHeaders;
  body: Buffer;
}

export type HttpsGetOverride = (hostname: string, requestPath: string, headers: Record<string, string>, address: string) => AvatarHttpResponse | Promise<AvatarHttpResponse>;

export type ResolveOverride = (hostname: string) => string | string[] | Promise<string | string[]>;

export interface AvatarInitContext {
  dataDir?: string | null;
  log?: AvatarLogger | null;
  httpsGet?: HttpsGetOverride | null;
  resolve?: ResolveOverride | null;
}

export interface AvatarProvider {
  provider: 'github' | 'gitlab' | 'gravatar';
  requestHost: string;
}

export interface FetchSafelyOptions {
  headers?: Record<string, string>;
  isAssetHost?: boolean;
}

export interface GetAvatarUrlOptions {
  originUrl?: string | null;
  repoConfig?: AvatarRepoConfig | null;
}

interface LookedUpAvatar {
  buffer: Buffer;
  contentType: string | string[] | undefined;
}

// api.github.com and gravatar.com are the plan's own fixed allow-list;
// gitlab.com (the public SaaS host, distinct from any self-hosted instance)
// is included on the same footing since it is just as fixed/well-known —
// only a *self-hosted* GitLab host needs the separate one-time user
// confirmation (point 2 below), never the public one.
const ALLOWED_PROVIDER_HOSTS = new Set(['api.github.com', 'gravatar.com', 'gitlab.com']);
const ALLOWED_ASSET_HOST_SUFFIXES = ['.githubusercontent.com'];
const ALLOWED_ASSET_HOSTS = new Set(['gravatar.com', 'secure.gravatar.com']);

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

let dataDir: string | null = null;
let log: AvatarLogger = console;
let httpsGetOverride: HttpsGetOverride | null = null;
let resolveOverride: ResolveOverride | null = null;

export function init(ctx: AvatarInitContext = {}): void {
  dataDir = ctx.dataDir || null;
  log = ctx.log || console;
  httpsGetOverride = ctx.httpsGet || null;
  resolveOverride = ctx.resolve || null;
  if (dataDir) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
    } catch {
      // Made again where it is used; a folder that cannot be made fails that read or write, with the reason.
    }
  }
}

function ensureDataDir(): string {
  if (!dataDir) throw new Error('git-graph-avatars: not initialised with a dataDir');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch {
    // The read or the write that follows fails, with the reason.
  }
  return dataDir;
}

// --- Private/reserved IP range checks (hand-rolled; no such check existed
// anywhere in this codebase before) ---

function ipv4ToInt(parts: number[]): number {
  return parts.reduce((value, part) => ((value << 8) | part) >>> 0, 0);
}

/** The IPv4 ranges nothing is fetched from: a base address and the bits of its mask. */
const PRIVATE_IPV4_RANGES: ReadonlyArray<readonly [number[], number]> = [
  [[10, 0, 0, 0], 8], // RFC1918
  [[172, 16, 0, 0], 12], // RFC1918
  [[192, 168, 0, 0], 16], // RFC1918
  [[127, 0, 0, 0], 8], // loopback
  [[169, 254, 0, 0], 16], // link-local
  [[0, 0, 0, 0], 8], // "this" network
  [[100, 64, 0, 0], 10], // shared address space (CGNAT)
  [[224, 0, 0, 0], 4], // multicast
  [[192, 0, 0, 0], 24], // IETF protocol assignments
  [[192, 0, 2, 0], 24], // documentation (TEST-NET-1)
  [[198, 18, 0, 0], 15], // benchmarking
  [[198, 51, 100, 0], 24], // documentation (TEST-NET-2)
  [[203, 0, 113, 0], 24], // documentation (TEST-NET-3)
];

function isPrivateIPv4(address: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return false;
  const value = ipv4ToInt(parts);
  return PRIVATE_IPV4_RANGES.some(([base, maskBits]) => {
    const mask = (~0 << (32 - maskBits)) >>> 0;
    return (value & mask) === (ipv4ToInt(base) & mask);
  });
}

function isPrivateIPv6(address: string): boolean {
  const a = address.toLowerCase();
  if (a === '::1') return true; // loopback
  if (a === '::') return true; // unspecified
  if (a.startsWith('fe8') || a.startsWith('fe9') || a.startsWith('fea') || a.startsWith('feb')) return true; // fe80::/10 link-local
  if (/^f[cd][0-9a-f]{2}:/.test(a)) return true; // fc00::/7 unique local (RFC4193)
  if (a.startsWith('ff')) return true; // multicast
  // IPv4-mapped (::ffff:a.b.c.d) — check the embedded v4 address too.
  const mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(a);
  if (mapped) return isPrivateIPv4(present(mapped[1], 'mapped address'));
  return false;
}

export function isPrivateOrReservedIp(address: string): boolean {
  if (address.includes(':')) return isPrivateIPv6(address);
  return isPrivateIPv4(address);
}

/** Resolve a hostname and reject if it (or any resolved address) is private/reserved. */
/**
 * Raw DNS resolution only — no safety decision here. `resolveOverride` (test
 * seam) stands in for `dns.lookup` alone, returning one address or an array;
 * the private/reserved-range check below always runs on its result too, so
 * a test can fake *which addresses DNS returns* without ever bypassing the
 * actual safety check — the two are deliberately not the same override.
 */
function rawDnsLookup(hostname: string): Promise<string[]> {
  if (resolveOverride) {
    return Promise.resolve(resolveOverride(hostname)).then((result): string[] => {
      const list = Array.isArray(result) ? result : [result];
      if (!list.length || !list[0]) throw new Error(`No DNS records for ${hostname}`);
      return list;
    });
  }
  return new Promise<string[]>((resolve, reject) => {
    dns.lookup(hostname, { all: true, order: 'verbatim' }, (err, addresses) => {
      if (err) {
        reject(err);
        return;
      }
      if (!maybe(addresses)?.length) {
        reject(new Error(`No DNS records for ${hostname}`));
        return;
      }
      resolve(addresses.map((a) => a.address));
    });
  });
}

export async function resolvePinnedAddress(hostname: string): Promise<string> {
  const addresses = await rawDnsLookup(hostname);
  const unsafe = addresses.find((address) => isPrivateOrReservedIp(address));
  if (unsafe) throw new Error(`Refusing to contact ${hostname}: resolves to a private/reserved address (${unsafe})`);
  return present(addresses[0], 'address');
}

// --- Provider selection — never templates the raw origin host directly ---

export function parseOriginHost(originUrl: unknown): string | null {
  if (!originUrl || typeof originUrl !== 'string') return null;
  // https://host/owner/repo(.git) or http://... or ssh://git@host/owner/repo
  // eslint-disable-next-line security/detect-unsafe-regex -- linear as written: anchored, the scheme ends at its ":" and the optional user at its "@"
  let m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]+@)?([^/:]+)/i.exec(originUrl);
  if (m) return present(m[1], 'host').toLowerCase();
  // git@host:owner/repo.git (scp-like syntax)
  m = /^[^@\s]+@([^:\s]+):/.exec(originUrl);
  if (m) return present(m[1], 'host').toLowerCase();
  return null;
}

/** A confirmed host as a URL's host is compared with it. It is a stored value: its type is not taken on trust. */
function hostNameOf(confirmed: unknown): string {
  return String(confirmed).toLowerCase();
}

export function pickProvider(originUrl: unknown, repoConfig?: AvatarRepoConfig | null): AvatarProvider {
  const host = parseOriginHost(originUrl);
  if (host === 'github.com') return { provider: 'github', requestHost: 'api.github.com' };
  if (host === 'gitlab.com') return { provider: 'gitlab', requestHost: 'gitlab.com' };
  const confirmedHost = repoConfig && repoConfig.avatarsSelfHostedGitLabHost;
  if (confirmedHost && host === hostNameOf(confirmedHost)) {
    return { provider: 'gitlab', requestHost: confirmedHost };
  }
  return { provider: 'gravatar', requestHost: 'gravatar.com' };
}

// Independent of pickProvider's own logic (defense in depth): true only for
// the two fixed hosts, or a self-hosted GitLab host the user has explicitly
// confirmed for this exact repo (never any other string, however derived).
export function isAllowedRequestHost(host: string, repoConfig?: AvatarRepoConfig | null): boolean {
  if (ALLOWED_PROVIDER_HOSTS.has(host)) return true;
  const confirmedHost = repoConfig && repoConfig.avatarsSelfHostedGitLabHost;
  return !!confirmedHost && host === hostNameOf(confirmedHost);
}

export function isAllowedAssetHost(host: string): boolean {
  if (ALLOWED_ASSET_HOSTS.has(host)) return true;
  return ALLOWED_ASSET_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

// --- SSRF-safe HTTPS GET, pinned to a pre-validated address ---

async function httpsGetPinned(hostname: string, requestPath: string, headers: Record<string, string> = {}): Promise<AvatarHttpResponse> {
  // The DNS-pin + private-range check always runs first, for every request,
  // real or test-doubled — httpsGetOverride (test seam) stands in only for
  // "make the socket request", never for "decide whether this address is
  // safe to contact".
  const address = await resolvePinnedAddress(hostname);
  if (httpsGetOverride) return httpsGetOverride(hostname, requestPath, headers, address);
  return new Promise<AvatarHttpResponse>((resolve, reject) => {
    const req = https.request(
      {
        host: address,
        servername: hostname, // TLS SNI + cert validation still checks the real hostname
        path: requestPath,
        method: 'GET',
        headers: { Host: hostname, 'User-Agent': 'Axiboard-GitGraph', ...headers },
        timeout: REQUEST_TIMEOUT_MS,
        rejectUnauthorized: true,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_RESPONSE_BYTES) {
            req.destroy(new Error('Avatar response too large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({ statusCode: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('Avatar request timed out')));
    req.on('error', reject);
    req.end();
  });
}

/** Where a redirect from `host` and `reqPath` leads: https only, on the same host or an asset host. */
function redirectTarget(location: string | string[], host: string, reqPath: string): { host: string; reqPath: string } {
  const url = new URL(String(location), `https://${host}${reqPath}`);
  if (url.protocol !== 'https:') throw new Error('Refusing a non-https redirect');
  const nextHost = url.hostname.toLowerCase();
  if (nextHost !== host && !isAllowedAssetHost(nextHost)) {
    throw new Error(`Refusing a cross-host redirect to ${nextHost}`);
  }
  return { host: nextHost, reqPath: url.pathname + (url.search || '') };
}

/**
 * GET https://hostname/requestPath, following only same-host (or asset-
 * allow-listed) redirects. Callers must have already checked the initial
 * hostname via isAllowedRequestHost/isAllowedAssetHost — this function's own
 * job is the DNS-pin + redirect-host discipline, not the initial allow-list.
 */
export async function fetchSafely(hostname: string, requestPath: string, { headers }: FetchSafelyOptions = {}): Promise<AvatarHttpResponse> {
  let host = hostname;
  let reqPath = requestPath;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const res = await httpsGetPinned(host, reqPath, headers);
    const statusCode = res.statusCode ?? 0;
    if (statusCode >= 300 && statusCode < 400 && res.headers.location) {
      ({ host, reqPath } = redirectTarget(res.headers.location, host, reqPath));
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects');
}

// --- Cache ---

export function cacheKeyFor(email: unknown): string {
  return crypto.createHash('sha256').update(textOr(email).trim().toLowerCase()).digest('hex');
}

function extFromContentType(contentType: unknown): string {
  const type = present(textOr(contentType).split(';')[0], 'content type').trim().toLowerCase();
  if (type === 'image/png') return '.png';
  if (type === 'image/jpeg' || type === 'image/jpg') return '.jpg';
  if (type === 'image/gif') return '.gif';
  if (type === 'image/webp') return '.webp';
  return '.img';
}

function findCachedFile(key: string): string | null {
  const dir = ensureDataDir();
  const entries = fs.readdirSync(dir);
  const match = entries.find((name) => name.startsWith(key + '.'));
  return match ? path.join(dir, match) : null;
}

/** The kinds of picture a paired device draws. */
const PICTURE_TYPES: ReadonlyMap<string, string> = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
]);

/**
 * The picture kept here of an address, whole, for a paired device: it cannot open the addresses of toPreviewUrl, which
 * are of this computer. Null when there is none, or it is of a kind a device does not draw.
 */
export function cachedPicture(email: string): string | null {
  const file = findCachedFile(cacheKeyFor(email));
  const type = file && PICTURE_TYPES.get(path.extname(file));
  return type ? `data:${type};base64,${fs.readFileSync(file).toString('base64')}` : null;
}

function saveToCache(key: string, buffer: Buffer, contentType: unknown): string {
  const dir = ensureDataDir();
  const file = path.join(dir, key + extFromContentType(contentType));
  fs.writeFileSync(file, buffer);
  return file;
}

export function clearCache(): { ok: true } {
  const dir = ensureDataDir();
  for (const name of fs.readdirSync(dir)) {
    try {
      fs.unlinkSync(path.join(dir, name));
    } catch {
      // A file that cannot be removed stays; the rest still goes.
    }
  }
  return { ok: true };
}

function toPreviewUrl(filePath: string): string {
  return createPreviewAssetUrl(filePath, ensureDataDir());
}

// --- Provider lookups (email -> image bytes), each host-gated ---

/** What a provider answered, read; null when it is not JSON. */
function jsonOf(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return null;
  }
}

/** `email` as the window sent it: nothing proves it a text. */
async function lookupGravatar(email: unknown): Promise<LookedUpAvatar | null> {
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_md5 -- Gravatar identifies an address by its MD5: the protocol, not a security use
  const hash = crypto.createHash('md5').update(String(email).trim().toLowerCase()).digest('hex'); // eslint-disable-line sonarjs/hashing -- Gravatar identifies an address by its MD5: the protocol, not a security use
  const res = await fetchSafely('gravatar.com', `/avatar/${hash}?s=80&d=404`);
  if (res.statusCode !== 200) return null;
  return { buffer: res.body, contentType: res.headers['content-type'] };
}

async function lookupGitLab(host: string, email: string): Promise<LookedUpAvatar | null> {
  const res = await fetchSafely(host, `/api/v4/avatar?email=${encodeURIComponent(email)}`);
  if (res.statusCode !== 200) return null;
  const avatarUrl = fieldsIn(jsonOf(res.body)).avatar_url;
  if (!avatarUrl) return null;
  const url = new URL(textOr(avatarUrl));
  if (url.protocol !== 'https:') return null;
  const assetHost = url.hostname.toLowerCase();
  if (assetHost !== host && !isAllowedAssetHost(assetHost)) return null;
  const imgRes = await fetchSafely(assetHost, url.pathname + (url.search || ''), { isAssetHost: true });
  if (imgRes.statusCode !== 200) return null;
  return { buffer: imgRes.body, contentType: imgRes.headers['content-type'] };
}

async function lookupGitHub(email: string): Promise<LookedUpAvatar | null> {
  const res = await fetchSafely('api.github.com', `/search/users?q=${encodeURIComponent(email)}+in:email`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (res.statusCode !== 200) return null;
  const firstUser = fieldsIn(fieldsIn(jsonOf(res.body)).items)['0'];
  const avatarUrl = fieldsIn(firstUser).avatar_url;
  if (!avatarUrl) return null;
  const url = new URL(textOr(avatarUrl));
  if (url.protocol !== 'https:') return null;
  const assetHost = url.hostname.toLowerCase();
  if (!isAllowedAssetHost(assetHost)) return null;
  const imgRes = await fetchSafely(assetHost, url.pathname + (url.search || ''), { isAssetHost: true });
  if (imgRes.statusCode !== 200) return null;
  return { buffer: imgRes.body, contentType: imgRes.headers['content-type'] };
}

/** An address's picture from the provider of its repository; null when it has none. */
function lookUp({ provider, requestHost }: AvatarProvider, email: string): Promise<LookedUpAvatar | null> {
  if (provider === 'gravatar') return lookupGravatar(email);
  if (provider === 'gitlab') return lookupGitLab(requestHost, email);
  return lookupGitHub(email);
}

/**
 * Resolve a viewer-safe avatar URL for an email, given the repo's remote
 * origin URL (used only to *select* a fixed provider, never templated
 * directly into a request). Returns null on any failure — avatars are a
 * nice-to-have, never a hard error for the caller.
 */
export async function getAvatarUrl(email: string | null | undefined, { originUrl, repoConfig }: GetAvatarUrlOptions = {}): Promise<string | null> {
  if (!email) return null;
  const key = cacheKeyFor(email);
  const cached = findCachedFile(key);
  if (cached) return toPreviewUrl(cached);

  const provider = pickProvider(originUrl, repoConfig);
  if (!isAllowedRequestHost(provider.requestHost, repoConfig)) return null;

  // The DNS-resolve-then-pin check runs inside httpsGetPinned/fetchSafely
  // for every request this makes, including the self-hosted-GitLab case —
  // a confirmed host string is still re-validated against private ranges
  // every time, not just at confirmation time.
  let looked: LookedUpAvatar | null;
  try {
    looked = await lookUp(provider, email);
  } catch (err) {
    log.info?.('[git-graph-avatars] lookup failed', messageOf(err));
    return null;
  }
  if (!looked) return null;

  const file = saveToCache(key, looked.buffer, looked.contentType);
  return toPreviewUrl(file);
}
