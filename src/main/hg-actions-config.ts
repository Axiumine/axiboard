// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-config.ts — remotes ([paths]) and the user's name ([ui] username), written into an hgrc.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { codeOf } from '../common/unknown-values';
import { CONTROL_RE, remoteArg, urlArg } from './hg-actions-args';
import type { Params } from './hg-actions-args';
import { hgrcValue, removeHgrcKey, renameHgrcKey, setHgrcValue } from './hg-actions-hgrc';
import { hg, remoteNames } from './hg-actions-repo';
import type { HgAction, HgCtx } from './hg-actions-repo';

const repoHgrc = (ctx: HgCtx): string => path.join(ctx.dir, '.hg', 'hgrc');

/** The user's own hgrc: mercurial.ini where Windows has one. */
function userHgrc(): string {
  const ini = path.join(os.homedir(), 'mercurial.ini');
  return process.platform === 'win32' && fs.existsSync(ini) ? ini : path.join(os.homedir(), '.hgrc');
}

async function readHgrc(file: string): Promise<string> {
  try {
    return await fs.promises.readFile(file, 'utf8');
  } catch (err) {
    if (codeOf(err) !== 'ENOENT') throw err;
    return '';
  }
}

const addRemote: HgAction = async (ctx, params) => {
  const name = remoteArg(params.name);
  const url = urlArg(params.url);
  if ((await remoteNames(ctx)).includes(name)) throw new Error(`remote ${name} already exists.`);
  const file = repoHgrc(ctx);
  await fs.promises.writeFile(file, setHgrcValue(await readHgrc(file), 'paths', name, url));
  return { name, url };
};

/** The repository's hgrc, which must be where this remote is set. */
async function hgrcWith(ctx: HgCtx, name: string): Promise<string> {
  const text = await readHgrc(repoHgrc(ctx));
  if (hgrcValue(text, 'paths', name) !== null) return text;
  if (!(await remoteNames(ctx)).includes(name)) throw new Error(`No such remote: '${name}'`);
  throw new Error(`Remote '${name}' is set outside this repository's .hg/hgrc, so it cannot be changed here.`);
}

const editRemote: HgAction = async (ctx, params) => {
  const oldName = remoteArg(params.oldName);
  const name = params.newName ? remoteArg(params.newName) : oldName;
  const url = params.url ? urlArg(params.url) : null;
  let text = await hgrcWith(ctx, oldName);
  if (name !== oldName) {
    if ((await remoteNames(ctx)).includes(name)) throw new Error(`remote ${name} already exists.`);
    text = renameHgrcKey(text, 'paths', oldName, name);
  }
  if (url) text = setHgrcValue(text, 'paths', name, url);
  await fs.promises.writeFile(repoHgrc(ctx), text);
  return { name, url };
};

const deleteRemote: HgAction = async (ctx, params) => {
  const name = remoteArg(params.name);
  await fs.promises.writeFile(repoHgrc(ctx), removeHgrcKey(await hgrcWith(ctx, name), 'paths', name));
  return { name };
};

interface User {
  name: string;
  email: string;
}

/** "Name <email>", either alone, or a bare address. */
function parseUser(text: string): User {
  const both = /^([^<]*)<([^>]*)>/.exec(text);
  if (both) {
    const [, name = '', email = ''] = both;
    return { name: name.trim(), email: email.trim() };
  }
  const bare = text.trim();
  return bare.includes('@') && !bare.includes(' ') ? { name: '', email: bare } : { name: bare, email: '' };
}

const formatUser = ({ name, email }: User): string => [name, email && `<${email}>`].filter(Boolean).join(' ');

/** A field of the dialog: new text, null to remove it, undefined to leave it. */
function fieldOf(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim()) return undefined;
  if (CONTROL_RE.test(value) || /[<>]/.test(value)) throw new Error('A user name or email must be one line, without < or >.');
  return value.trim();
}

/** What applies to a repository without its own username: read from outside it. */
async function inheritedUser(ctx: HgCtx): Promise<User> {
  const outside = { ...ctx, dir: path.parse(ctx.dir).root };
  return parseUser(await hg(outside, ['config', 'ui.username'], { allowExitCodes: [1] }));
}

/**
 * The new `[ui] username`: Mercurial keeps name and email in one value, so the half the dialog did not touch is
 * kept, or taken from what the repository inherits. Null: nothing of its own is left.
 */
async function newUsername(ctx: HgCtx, text: string, params: Params): Promise<string | null> {
  const own = parseUser(hgrcValue(text, 'ui', 'username') ?? '');
  const [name, email] = [fieldOf(params.name), fieldOf(params.email)];
  const keptName = name === undefined ? own.name : name;
  const keptEmail = email === undefined ? own.email : email;
  if (!keptName && !keptEmail) return null;
  const base = params.global === true ? { name: '', email: '' } : await inheritedUser(ctx);
  const next = formatUser({ name: keptName || base.name, email: keptEmail || base.email });
  return next === formatUser(base) ? null : next;
}

const setUserDetails: HgAction = async (ctx, params) => {
  const result: { name?: string | null; email?: string | null } = {};
  const [name, email] = [fieldOf(params.name), fieldOf(params.email)];
  if (name !== undefined) result.name = name;
  if (email !== undefined) result.email = email;
  if (name === undefined && email === undefined) return result;
  const file = params.global === true ? userHgrc() : repoHgrc(ctx);
  const text = await readHgrc(file);
  await fs.promises.writeFile(file, setHgrcValue(text, 'ui', 'username', await newUsername(ctx, text, params)));
  return result;
};

export const CONFIG_ACTIONS: Readonly<Record<string, HgAction>> = { addRemote, editRemote, deleteRemote, setUserDetails };
