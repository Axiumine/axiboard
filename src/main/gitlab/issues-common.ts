// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issues-common.ts — what the GitLab Issues modules share: the project a folder is, the shapes GitLab's REST answers
// are read into (people, labels, milestones), and the plain failures. GitLab's field names are left here: the view
// is given the shapes of its own.

import { trustedHosts, whyNoProject } from './hosts';
import type { TrustedHosts } from './hosts';
import { resolveProject } from './remote';
import type { ProjectTarget } from './remote';
import { isList, isObject } from '../../common/unknown-values';

/** A failure in words the view can show as they are. */
export interface Failure {
  error: string;
  code: string;
}

export interface Person {
  id: string;
  login: string;
  name: string;
  avatar: string | null;
}
export interface Label {
  id: string;
  name: string;
  color: string;
  textColor: string;
  description: string;
  scoped: boolean;
}
export interface Milestone {
  id: string;
  number: number;
  title: string;
  dueOn: string | null;
  state: string;
}

export const NOT_FOUND: Failure = { error: 'GitLab does not know this issue, or your account cannot see it.', code: 'not-found' };

export const badRequest = (error: string): Failure => ({ error, code: 'bad-request' });

/** How long the hosts glab is signed in to are trusted without asking glab again. */
const HOSTS_TTL_MS = 60_000;

let trusted: { at: number; word: TrustedHosts } | null = null;

/** Forget the hosts read so far (tests). */
export function forgetHosts(): void {
  trusted = null;
}

async function hostsNow(): Promise<TrustedHosts> {
  if (trusted && Date.now() - trusted.at < HOSTS_TTL_MS) return trusted.word;
  const word = await trustedHosts();
  trusted = { at: Date.now(), word };
  return word;
}

/** The GitLab project of a folder, for the remote asked for (null: the default one), or why there is none. */
export async function targetFor(dir: string, remote: string | null): Promise<{ target: ProjectTarget; failure?: undefined } | { failure: Failure; target?: undefined }> {
  const { hosts, failure } = await hostsNow();
  const resolved = await resolveProject(dir, { remoteName: remote, trusted: hosts });
  if (!resolved.failure) return { target: resolved.target };
  // A host the user has just signed in to is known the next time it is asked for. A glab that fails is left alone.
  if (!failure) forgetHosts();
  return { failure: whyNoProject(resolved.failure, failure) };
}

/** What every answer says of the project it is about: the remote used, the ones there are, its name. */
export function summary(target: ProjectTarget) {
  return { remote: target.remote, remotes: target.remotes.map(({ name, slug }) => ({ name, slug })), host: target.host, nameWithOwner: target.path };
}

export type Json = Record<string, unknown>;

export const rec = (value: unknown): Json | null => (isObject(value) && !isList(value) ? value : null);
/** An object, or an empty one for what is none: GitLab's lists are read item by item without a check of each. */
export const obj = (value: unknown): Json => rec(value) ?? {};
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const str = (value: unknown): string => (typeof value === 'string' ? value : '');
export const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
export const flag = (value: unknown): boolean => value === true;
export const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** An address from GitLab made whole: `/uploads/…` is on the host. Only http and https stay. */
export function absolute(host: string, url: unknown): string | null {
  const given = text(url);
  if (!given) return null;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a fixed, anchored prefix
  const whole = given.startsWith('/') && !given.startsWith('//') ? `https://${host}${given}` : given;
  return /^https?:\/\//i.test(whole) ? whole : null;
}

export function personOf(host: string, value: unknown): Person {
  const user = rec(value) ?? {};
  return { id: String(num(user.id)), login: str(user.username) || 'ghost', name: str(user.name), avatar: absolute(host, user.avatar_url) };
}

/** A label from a list with details (an object) or from a plain one (its name); the colour comes without its `#`. */
export function labelOf(value: unknown): Label {
  const label = rec(value);
  const name = label ? str(label.name) : str(value);
  const color = label ? str(label.color).replace(/^#/, '') : '';
  const textColor = label ? str(label.text_color).replace(/^#/, '') : '';
  return { id: name, name, color, textColor, description: label ? str(label.description) : '', scoped: name.includes('::') };
}

export function milestoneOf(value: unknown): Milestone | null {
  const milestone = rec(value);
  const title = milestone ? str(milestone.title) : '';
  if (!milestone || !title) return null;
  return { id: String(num(milestone.id)), number: num(milestone.iid), title, dueOn: text(milestone.due_date), state: str(milestone.state) || 'active' };
}

/** A whole number from a caller, 1 or more. */
export function validNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_000_000_000 ? value : null;
}
