// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph-info.ts — the History's small reads of a Mercurial repository: who commits, its paths, one tag.

import fs from 'fs';
import path from 'path';
import { readHg } from './hg-exec';
import { rootOf, splitUser } from './hg-graph-rev';
import { readHgTags } from './hg-graph-refs';
import type { GraphRemote } from './git-graph-service';

interface ConfigItem {
  value: string;
  source: string;
}
interface Identity {
  name: string | null;
  email: string | null;
}

/** `ui.username` as hg has it in `cwd`, with the file it comes from. */
async function configUser(cwd: string): Promise<ConfigItem | undefined> {
  const output = await readHg(['config', '--template=json', 'ui.username'], cwd, { allowExitCodes: [1], raw: true });
  return (JSON.parse(output) as ConfigItem[]).at(0);
}

function identityOf(item: ConfigItem | undefined): Identity {
  const { name, email } = splitUser(item?.value ?? '');
  return { name: name || null, email: email || null };
}

/** The user of this repository (its .hg/hgrc) and of this computer, read apart: outside every repository. */
async function getGitGraphUserDetails(dir: string): Promise<{ ok: true; details: { local: Identity; global: Identity } }> {
  const root = await fs.promises.realpath(rootOf(dir));
  const [here, anywhere] = await Promise.all([configUser(root), configUser(path.parse(root).root)]);
  const own = here?.source.startsWith(path.join(root, '.hg') + path.sep) ? here : undefined;
  return { ok: true, details: { local: identityOf(own), global: identityOf(anywhere) } };
}

/** The `[paths]` of the repository, as git's remotes. */
async function getGitGraphRemotes(dir: string): Promise<{ ok: true; remotes: GraphRemote[] }> {
  const output = await readHg(['paths', '--template=json'], rootOf(dir), { raw: true });
  const paths = JSON.parse(output) as { name: string; url: string; pushurl?: string }[];
  return { ok: true, remotes: paths.map(({ name, url, pushurl }) => ({ name, url, pushUrl: pushurl ?? url })) };
}

/** A tag of hg is a name and a commit: it has no tagger, date or message of its own. */
async function getGitGraphTagDetails(dir: string, tagName: unknown) {
  const found = (await readHgTags(rootOf(dir))).find((tag) => tag.name === tagName);
  if (!found) throw new Error(`Tag not found: ${String(tagName)}`);
  const { name, hash } = found;
  return { ok: true, tag: { name, tagger: null, email: null, date: null, message: '', objectHash: hash, commitHash: hash } };
}

export { getGitGraphUserDetails, getGitGraphRemotes, getGitGraphTagDetails };
