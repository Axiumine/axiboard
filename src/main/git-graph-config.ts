// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's Git Graph settings: stored by repository, with the file a repository may share once it is trusted.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fieldsOf, isList, messageOf } from '../common/unknown-values';
import { DEFAULT_REPO_CONFIG } from './git-graph-defaults';
import { graph, store } from './git-graph-state';
import { shown } from './projects-fs';
import type { Dict, GraphRepoConfig, Validator } from './git-graph-types';
import { isBoolean, isBooleanOrNull, isFiniteNumber, isFiniteNumberOrNull, isNonEmptyString, isStringOrNull, isPlainObject, isArrayOfStrings, isEnumOf } from './git-graph-validators';

const EXTERNAL_CONFIG_FILE = '.axiboard-git-graph.json';
const EXTERNAL_CONFIG_MAX_BYTES = 64 * 1024;
const EXTERNAL_CONFIG_FIELDS = ['issueLinking', 'pullRequestProvider', 'customDisplayName'];
const repoConfigKey = (folderPath: string): string => `gitGraph.repo:${folderPath}`;

// --- Repo config ---

function readExternalConfigFile(dir: string): object | null {
  try {
    const file = path.join(dir, EXTERNAL_CONFIG_FILE);
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > EXTERNAL_CONFIG_MAX_BYTES) return null;
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function pickExternalFields(raw: object): Dict {
  const out: Dict = {};
  for (const key of EXTERNAL_CONFIG_FIELDS) if (key in raw) out[key] = Reflect.get(raw, key);
  return out;
}

/** A stable digest of the picked external fields, so a later commit that changes
 * .axiboard-git-graph.json can be told apart from the exact content a user
 * already reviewed and trusted — the trust gate below is keyed on this
 * content, not just on which repo occupies this path — see
 * trustGitGraphRepoConfig/getGitGraphRepoConfig. */
function hashExternalFields(fields: Dict): string {
  return crypto.createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

function byCodeUnit(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** `a` comes from the stored config: what is not a list there holds no hash. */
function sameHashSet(a: unknown, b: string[] | null | undefined): boolean {
  const sortedA = (isList(a) ? a : []).map(String).sort(byCodeUnit).join(',');
  const sortedB = [...(b || [])].sort(byCodeUnit).join(',');
  return sortedA === sortedB;
}

/**
 * The persisted base config, identity-checked but with the
 * external-file merge NOT yet applied. Every writer (setGitGraphRepoConfig,
 * trustGitGraphRepoConfig) must build on *this*, never on
 * getGitGraphRepoConfig's own return value — that one may already have the
 * external file's fields merged in, and persisting that merged view back
 * would bake a trusted file's contents permanently into the stored config,
 * surviving even after trust is later revoked.
 */
async function getStoredRepoConfigBase(dir: string): Promise<GraphRepoConfig> {
  const saved = store().getSetting(repoConfigKey(dir));
  const stored = fieldsOf(saved);
  let rootHashes: string[];
  try {
    rootHashes = await graph.git.rootCommitHashes(dir);
  } catch (err) {
    // A git that gave no answer is not a repository with no commits: what is
    // stored stays as it is, and nothing is written, for the repository that
    // holds this path is not known.
    graph.log.info?.('[git-graph] root commits unreadable', messageOf(err));
    return { ...DEFAULT_REPO_CONFIG, ...stored };
  }

  if (!saved || !sameHashSet(stored.rootCommitHashes, rootHashes)) {
    // No stored config yet, or a different repository now occupies this path
    // — never inherit its settings.
    const fresh = { ...DEFAULT_REPO_CONFIG, rootCommitHashes: rootHashes };
    store().setSetting(repoConfigKey(dir), fresh);
    return fresh;
  }
  return { ...DEFAULT_REPO_CONFIG, ...stored, rootCommitHashes: rootHashes };
}

/** Each repository's reads and writes of its config under way, as the last of them. */
const configTurns = new Map<string, Promise<unknown>>();

/**
 * One read or write of a repository's config at a time, in the order they were
 * asked for. Each waits for git, so two ticks in a row in the Branches dropdown
 * could otherwise be stored the second one first, or without the first one.
 */
function inConfigOrder<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const turn = (configTurns.get(dir) || Promise.resolve()).then(run);
  configTurns.set(
    dir,
    turn.catch(() => {}),
  );
  return turn;
}

/** Read RepoConfig, re-checking repo identity before trusting the cache. */
export function getGitGraphRepoConfig(dir: string) {
  return inConfigOrder(dir, () => readRepoConfig(dir));
}

/** Stores `change` over a repository's config, and answers with the config as it then is. */
function changeRepoConfig(dir: string, change: Dict) {
  return inConfigOrder(dir, async () => {
    const current = await getStoredRepoConfigBase(dir);
    store().setSetting(repoConfigKey(dir), { ...current, ...change });
    return readRepoConfig(dir);
  });
}

async function readRepoConfig(dir: string) {
  const base = await getStoredRepoConfigBase(dir);
  let trusted = base.trustedExternalConfig;
  let config: GraphRepoConfig = base;
  if (trusted) {
    const ext = readExternalConfigFile(dir);
    if (ext) {
      const picked = pickExternalFields(ext);
      if (hashExternalFields(picked) === base.trustedExternalConfigHash) {
        config = { ...base, ...picked };
      } else {
        // The file has changed since the user actually reviewed and trusted
        // it — a further commit could just as easily be a supply-chain
        // compromise as a legitimate edit, so trust does not silently carry
        // over to new content. Revert to untrusted and drop the stale hash,
        // so gitGraphShowTrustRepoConfigDialog runs again on the new content.
        trusted = false;
        config = { ...base, trustedExternalConfig: false, trustedExternalConfigHash: null };
        store().setSetting(repoConfigKey(dir), config);
      }
    }
  }
  return { ok: true, config, trusted };
}

// --- Patch validation — every field the view round-trips through
// setGitGraphRepoConfig/setGitGraphGlobalPreferences is checked against a
// known-field allow-list and a light type check before it's ever persisted,
// so a caller's typo (or a stale/renamed field from an older build) fails
// loudly instead of quietly living on forever in a stored blob nothing reads
// back. This is deliberately shallow (one predicate per field, no schema
// library) — the fields here are plain, already-enumerated in DEFAULT_REPO_
// CONFIG/DEFAULT_GLOBAL_PREFS above, so a full schema would just restate
// that table a second time. ---

const REPO_CONFIG_VALIDATORS: Partial<Record<string, Validator>> = {
  showRemoteBranches: isBoolean,
  showRemoteHeads: isBoolean,
  showStashes: isBoolean,
  showTags: isBoolean,
  showCommitsOnlyReferencedByTags: isBoolean,
  showUncommittedChanges: isBoolean,
  showUntrackedFiles: isBoolean,
  includeCommitsMentionedByReflogs: isBoolean,
  onlyFollowFirstParent: isBoolean,
  muteMergeCommits: isBoolean,
  muteNonAncestors: isBoolean,
  commitsOrder: isEnumOf('date', 'author-date', 'topo'),
  useMailmap: isBoolean,
  signCommits: isBoolean,
  signTags: isBoolean,
  onLoadScrollToHead: isBoolean,
  onLoadShowCheckedOutBranch: isBoolean,
  onLoadShowSpecificBranches: isArrayOfStrings,
  customDisplayName: isStringOrNull,
  perRemoteVisibility: (v) => isPlainObject(v) && Object.values(v).every(isBoolean),
  issueLinking: (v) => v === null || (isPlainObject(v) && (v.regex === undefined || typeof v.regex === 'string') && (v.url === undefined || typeof v.url === 'string') && (v.useGlobally === undefined || isBoolean(v.useGlobally))),
  pullRequestProvider: (v) => v === null || isPlainObject(v),
  branchDropdownSelection: (v) => v === 'all' || isArrayOfStrings(v),
  columnWidths: (v) => isPlainObject(v) && Object.values(v).every(isFiniteNumber),
  commitDetailsPanelHeight: isFiniteNumberOrNull,
  fetchAvatars: isBooleanOrNull,
  fetchAndPrune: isBoolean,
  fetchAndPruneTags: isBoolean,
  showSignatureStatus: isBoolean,
  fileEncoding: isNonEmptyString,
  codeReview: isPlainObject,
};

/** Fields a patch may carry but that are never taken from it directly —
 * validated as "known" but silently stripped, not type-checked or rejected here.
 * avatarsSelfHostedGitLabHost is here for a different reason than the other
 * two: it's meant to require its own one-time confirmation of exactly which
 * host commit-author emails will be sent to (see setGitGraphAvatarsSelfHostedGitLabHost
 * below), so the generic patch channel — reachable from any script running in
 * the renderer — must never be able to set it, confirmed or not. */
const REPO_CONFIG_SERVER_MANAGED_FIELDS = new Set<string>(['rootCommitHashes', 'trustedExternalConfig', 'trustedExternalConfigHash', 'avatarsSelfHostedGitLabHost']);

/** A host name: labels of letters, digits and dashes, none opening or closing with a dash. */
const isHostLabel = (label: string): boolean => /^[a-zA-Z0-9-]+$/.test(label) && !label.startsWith('-') && !label.endsWith('-');
const isHostName = (host: string): boolean => host.split('.').every(isHostLabel);

/**
 * Sets RepoConfig.avatarsSelfHostedGitLabHost directly, bypassing the generic
 * setGitGraphRepoConfig patch path entirely — the only way this field is ever
 * written. Callers (main.js's IPC handler) must only reach this after the
 * user has actually confirmed, in a real dialog naming this exact host, that
 * this repo's commit-author email addresses may be sent to it for avatar
 * lookup; this function itself only validates the host's shape, it does not
 * (and cannot, from here) confirm anything.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function setGitGraphAvatarsSelfHostedGitLabHost(dir: string, host: unknown) {
  if (host !== null && (typeof host !== 'string' || !isHostName(host))) {
    throw new Error(`'${shown(host)}' is not a valid host name`);
  }
  return await changeRepoConfig(dir, { avatarsSelfHostedGitLabHost: host });
}

function validateRepoConfigPatch(patch: Dict | null | undefined): void {
  const source: Dict = patch || {};
  for (const key of Object.keys(source)) {
    if (REPO_CONFIG_SERVER_MANAGED_FIELDS.has(key)) continue;
    if (!(key in DEFAULT_REPO_CONFIG)) throw new Error(`Unknown Git Graph repository setting: '${key}'`);
    const value = source[key];
    const isValid = REPO_CONFIG_VALIDATORS[key];
    if (value !== undefined && isValid && !isValid(value)) throw new Error(`Invalid value for Git Graph repository setting '${key}'`);
  }
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function setGitGraphRepoConfig(dir: string, patch: Dict = {}) {
  validateRepoConfigPatch(patch);
  const safePatch = Object.fromEntries(Object.entries({ ...patch }).filter(([key]) => !REPO_CONFIG_SERVER_MANAGED_FIELDS.has(key)));
  return await changeRepoConfig(dir, safePatch);
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function trustGitGraphRepoConfig(dir: string, trusted: unknown) {
  // Pin trust to the exact content the user is reviewing right now (in
  // gitGraphShowTrustRepoConfigDialog) — not just to this repo's identity —
  // so a later, unreviewed commit to the external file can't silently ride
  // in on an old approval (see the matching check in getGitGraphRepoConfig).
  const ext = trusted ? readExternalConfigFile(dir) : null;
  const trustedExternalConfigHash = trusted && ext ? hashExternalFields(pickExternalFields(ext)) : null;
  return changeRepoConfig(dir, { trustedExternalConfig: !!trusted, trustedExternalConfigHash });
}

/**
 * Writes this repo's shareable Git Graph settings to `.axiboard-git-graph.json`
 * at the repo root — exactly the same EXTERNAL_CONFIG_FIELDS
 * allow-list that readExternalConfigFile()/pickExternalFields() apply on the
 * way back in, so export and the trust-gated import stay symmetric by
 * construction rather than by two lists kept in sync by hand. The write is
 * atomic (write to a sibling temp file, then rename over the target) so a
 * reader — including this same process's next getGitGraphRepoConfig() call —
 * never observes a half-written file.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function exportGitGraphRepoConfig(dir: string) {
  const base = await getStoredRepoConfigBase(dir);
  const payload = pickExternalFields(base);
  const file = path.join(dir, EXTERNAL_CONFIG_FILE);
  const tmpFile = path.join(dir, `${EXTERNAL_CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpFile, file);
  return { ok: true, path: file };
}
