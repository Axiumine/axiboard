// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph actions on remotes, the network ones included, and on the user's details.

import { args, execGit, gitCtx, gitSpawnCtx, shown, spawnGit } from './git-actions-run';
import type { ActionContext, ActionDefinition } from './git-actions-run';
import { assertSafePositionalArg, assertValidNewRefName, currentBranch, fullyQualifyBranch, REMOTE_URL_RE, resolveDefaultPushRemote } from './git-actions-refs';
import { stoppablePush, stoppedPush } from './git-push-stopped';

type Params<P> = P | null | undefined;
type ForceMode = 'none' | 'lease' | 'force';

/** Sets one config key, or unsets it for null; answers what it is now, undefined when nothing was asked. */
async function setDetail(dir: string, scope: string[], detail: { key: string; value: unknown }, ctx?: ActionContext | null): Promise<string | null | undefined> {
  const { key, value } = detail;
  if (value === null) {
    try {
      await execGit(['config', ...scope, '--unset', key], gitCtx(dir, ctx));
    } catch {
      /* was already unset */
    }
    return null;
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  await execGit(['config', ...scope, key, value], gitCtx(dir, ctx));
  return value;
}

export const remoteActions: Record<string, ActionDefinition> = {
  // One of the six network actions run via spawn with streamed progress —
  // per-remote, sequentially, under the one timeout/signal the service hands
  // this whole call.
  pushBranch: {
    async run(dir: string, params: Params<{ branch: string; remotes?: string[]; setUpstream?: boolean; force?: ForceMode }>, ctx?: ActionContext | null) {
      const { branch, remotes, setUpstream = true, force = 'none' } = args(params);
      assertSafePositionalArg(branch, 'branch');
      const targets = Array.isArray(remotes) && remotes.length ? remotes : [await resolveDefaultPushRemote(dir, branch, ctx)];
      const pushed: string[] = [];
      for (const [at, remote] of targets.entries()) {
        assertSafePositionalArg(remote, 'remote');
        const argv = ['push'];
        if (setUpstream) argv.push('--set-upstream');
        if (force === 'lease') argv.push('--force-with-lease');
        else if (force === 'force') argv.push('--force');
        argv.push(remote, fullyQualifyBranch(branch));
        await stoppablePush(argv, gitSpawnCtx(dir, ctx), () => stoppedPush(dir, branch, { targets, at }));
        pushed.push(remote);
      }
      return { branch, pushed };
    },
  },
  fetchRemote: {
    async run(dir: string, params: Params<{ remote: string; prune?: boolean; pruneTags?: boolean }>, ctx?: ActionContext | null) {
      const { remote, prune = false, pruneTags = false } = args(params);
      assertSafePositionalArg(remote, 'remote');
      const argv = ['fetch', remote, '--progress'];
      if (prune) argv.push('--prune');
      if (pruneTags) argv.push('--prune-tags');
      await spawnGit(argv, gitSpawnCtx(dir, ctx));
      return { remote };
    },
  },
  fetchAllRemotes: {
    async run(dir: string, params: Params<{ prune?: boolean; pruneTags?: boolean }>, ctx?: ActionContext | null) {
      const { prune = false, pruneTags = false } = args(params);
      const argv = ['fetch', '--all', '--progress'];
      if (prune) argv.push('--prune');
      if (pruneTags) argv.push('--prune-tags');
      await spawnGit(argv, gitSpawnCtx(dir, ctx));
      return {};
    },
  },
  fetchIntoLocalBranch: {
    async run(dir: string, params: Params<{ remote: string; shortName: string; localName: string; forceFetch?: boolean }>, ctx?: ActionContext | null) {
      const { remote, shortName, localName, forceFetch = false } = args(params);
      assertSafePositionalArg(remote, 'remote');
      assertSafePositionalArg(shortName, 'branch');
      await assertValidNewRefName(localName, gitCtx(dir, ctx));
      const refspec = `${shortName}:${localName}`;
      const argv = forceFetch ? ['fetch', '--force', remote, refspec, '--progress'] : ['fetch', remote, refspec, '--progress'];
      await spawnGit(argv, gitSpawnCtx(dir, ctx));
      return { remote, shortName, localName };
    },
  },
  pullBranch: {
    async run(dir: string, params: Params<{ remote: string; shortName: string; noFastForward?: boolean; squash?: boolean }>, ctx?: ActionContext | null) {
      const { remote, shortName, noFastForward = false, squash = false } = args(params);
      assertSafePositionalArg(remote, 'remote');
      assertSafePositionalArg(shortName, 'branch');
      await spawnGit(['fetch', remote, shortName, '--progress'], gitSpawnCtx(dir, ctx));
      const argv = ['merge'];
      if (noFastForward && !squash) argv.push('--no-ff'); // see the same note in `merge` above
      if (squash) argv.push('--squash');
      argv.push('FETCH_HEAD');
      await execGit(argv, gitCtx(dir, ctx));
      return { remote, shortName };
    },
  },
  // `git pull` of the checked-out branch from its upstream, as in a terminal:
  // the user's own pull.rebase / pull.ff settings decide how the two meet.
  // `expectedBranch` is the branch the History showed: a checkout made
  // meanwhile (agents work in these folders too) stops the pull.
  pullCurrentBranch: {
    async run(dir: string, params: Params<{ expectedBranch?: unknown }>, ctx?: ActionContext | null) {
      const { expectedBranch } = args(params);
      const now = await currentBranch(dir, ctx);
      if (!now || now === 'HEAD') throw new Error('Nothing was pulled: HEAD is detached. Check out a branch to pull it.');
      if (typeof expectedBranch === 'string' && expectedBranch && now !== expectedBranch) {
        throw new Error(`Nothing was pulled: the checked-out branch is now '${now}'. Check the branch above and pull again.`);
      }
      let upstream: string;
      try {
        upstream = (await execGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], gitCtx(dir, ctx))).trim();
      } catch {
        throw new Error(`Nothing was pulled: '${now}' has no upstream branch.`);
      }
      await spawnGit(['pull', '--progress'], gitSpawnCtx(dir, ctx));
      return { branch: now, upstream };
    },
  },
  addRemote: {
    async run(dir: string, params: Params<{ name: string; url?: unknown }>, ctx?: ActionContext | null) {
      const { name, url } = args(params);
      assertSafePositionalArg(name, 'remote');
      if (typeof url !== 'string' || !url || !REMOTE_URL_RE.test(url)) throw new Error(`'${shown(url)}' is not a recognized remote URL`);
      await execGit(['remote', 'add', name, url], gitCtx(dir, ctx));
      return { name, url };
    },
  },
  editRemote: {
    async run(dir: string, params: Params<{ oldName: string; newName?: string; url?: string }>, ctx?: ActionContext | null) {
      const { oldName, newName, url } = args(params);
      assertSafePositionalArg(oldName, 'remote');
      let finalName = oldName;
      if (newName && newName !== oldName) {
        assertSafePositionalArg(newName, 'remote');
        await execGit(['remote', 'rename', oldName, newName], gitCtx(dir, ctx));
        finalName = newName;
      }
      if (url) {
        if (!REMOTE_URL_RE.test(url)) throw new Error(`'${url}' is not a recognized remote URL`);
        await execGit(['remote', 'set-url', finalName, url], gitCtx(dir, ctx));
      }
      return { name: finalName, url: url || null };
    },
  },
  deleteRemote: {
    async run(dir: string, params: Params<{ name: string }>, ctx?: ActionContext | null) {
      const { name } = args(params);
      assertSafePositionalArg(name, 'remote');
      await execGit(['remote', 'remove', name], gitCtx(dir, ctx));
      return { name };
    },
  },
  setUserDetails: {
    async run(dir: string, params: Params<{ global?: boolean; name?: string | null; email?: string | null }>, ctx?: ActionContext | null) {
      const { global = false, name, email } = args(params);
      const scope = global ? ['--global'] : [];
      const result: { name?: string | null; email?: string | null } = {};
      const newName = await setDetail(dir, scope, { key: 'user.name', value: name }, ctx);
      if (newName !== undefined) result.name = newName;
      const newEmail = await setDetail(dir, scope, { key: 'user.email', value: email }, ctx);
      if (newEmail !== undefined) result.email = newEmail;
      return result;
    },
  },
};
