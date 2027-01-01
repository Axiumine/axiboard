// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is known of Axiboard Server's releases and of how this copy was installed, which the launcher and the Docker image
// say in AXIBOARD_SERVER_INSTALL. The engine's updater (electron/updater.ts) looks for new versions with it, and the
// interface says the command that installs one where this copy cannot.
import path from 'node:path';
import { isRecord } from '@axiboard/shared/is-record';
import { REPOSITORY, REPOSITORY_URL } from '../../../src/common/repository';

export type InstallKind = 'archive' | 'deb' | 'docker';

/** The part of `fetch` that is used; a test gives its own. */
export type Get = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

const ANSWER_MS = 10_000;
const API = `https://api.github.com/repos/${REPOSITORY.owner}/${REPOSITORY.name}/releases`;
const RELEASE = /^(\d+)\.(\d+)\.(\d+)$/;
const REGISTRY = 'https://ghcr.io';
const IMAGE = 'axiumine/axiboard-server';
/** One name for both processors. */
const INDEX_TYPES = 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json';

/** How this copy was installed, or null when it runs from its source. */
export function installKind(env: NodeJS.ProcessEnv): InstallKind | null {
  const kind = env['AXIBOARD_SERVER_INSTALL'];
  return kind === 'archive' || kind === 'deb' || kind === 'docker' ? kind : null;
}

/** The command that installs `version` over a copy installed that way. */
export function updateCommand(kind: InstallKind, version: string, arch: string): string {
  // The container is then made again from it (docs/guide.md, Updating the container).
  if (kind === 'docker') return `docker pull ghcr.io/${IMAGE}:latest`;
  if (kind === 'archive') return `curl -fsSL ${REPOSITORY_URL}/releases/latest/download/install-server.sh | sh`;
  const file = `axiboard-server_${version}_${arch === 'arm64' ? 'arm64' : 'amd64'}.deb`;
  return `curl -fsSLO ${REPOSITORY_URL}/releases/download/v${version}/${file} && sudo apt install ./${file}`;
}

/** Whether `latest` is a release newer than `current`. A test package (1.2.3-test.1) is told of none. */
export function isNewer(latest: string, current: string): boolean {
  const next = RELEASE.exec(latest);
  const mine = RELEASE.exec(current);
  if (!next || !mine) return false;
  const differs = [1, 2, 3].find((part) => next[part] !== mine[part]);
  return differs !== undefined && Number(next[differs]) > Number(mine[differs]);
}

const fieldOf = (body: unknown, name: string): unknown => (isRecord(body) ? body[name] : null);

/** What the API says of a release, or null when it does not say. */
async function release(which: string, get: Get): Promise<unknown> {
  const answer = await get(`${API}/${which}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'axiboard-server' }, signal: AbortSignal.timeout(ANSWER_MS) });
  return answer.ok ? await answer.json() : null;
}

/** The version of the latest release, or null when GitHub does not say: it is asked again later. */
export async function latestVersion(get: Get): Promise<string | null> {
  try {
    const tag = fieldOf(await release('latest', get), 'tag_name');
    // A version names files and folders: nothing else is taken.
    const version = typeof tag === 'string' ? tag.replace(/^v/, '') : '';
    return RELEASE.test(version) ? version : null;
  } catch {
    return null;
  }
}

/** The notes of a release, as its page shows them. */
export async function releaseNotes(version: string, get: Get): Promise<string> {
  const notes = fieldOf(await release(`tags/v${version}`, get), 'body');
  if (typeof notes !== 'string') throw new Error('GitHub did not give the notes of this release.');
  return notes;
}

/**
 * Whether the image of `version` is in the registry: it is made only once the release is published, and takes a while.
 * The token is the one the registry gives anybody for a public image.
 */
export async function imageExists(version: string, get: Get): Promise<boolean> {
  try {
    const signal = AbortSignal.timeout(ANSWER_MS);
    const asked = await get(`${REGISTRY}/token?scope=repository:${IMAGE}:pull`, { headers: { 'User-Agent': 'axiboard-server' }, signal });
    const token = asked.ok ? fieldOf(await asked.json(), 'token') : null;
    if (typeof token !== 'string') return false;
    const manifest = await get(`${REGISTRY}/v2/${IMAGE}/manifests/${version}`, { headers: { Accept: INDEX_TYPES, Authorization: `Bearer ${token}`, 'User-Agent': 'axiboard-server' }, signal });
    return manifest.ok;
  } catch {
    return false;
  }
}

/** The installer of the version in `root` (scripts/pack/folder.mjs puts it there). */
export const installerOf = (root: string): string => path.join(root, 'resources', 'install-server.sh');

/** The command that goes back to the version installed before, run from a shell when the new one does not start. */
export function goBackCommand(root: string, home: string): string {
  const script = installerOf(root);
  // Under the home folder the path is made of the installer's own names: nothing in it to quote.
  if (script.startsWith(`${home}/`)) return `sh ~${script.slice(home.length)} --back`;
  return `sh '${script.replaceAll("'", "'\\''")}' --back`;
}
