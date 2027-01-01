// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph actions on branches and tags.

import * as git from './git';
import { present } from '../common/present';
import { messageOf } from '../common/unknown-values';
import { args, execGit, failureOf, gitCtx, shown } from './git-actions-run';
import type { ActionContext, ActionDefinition } from './git-actions-run';
import { assertSafePositionalArg, assertValidNewRefName, currentBranch, fullyQualifyBranch, fullyQualifyRemoteBranch, fullyQualifyTag } from './git-actions-refs';
import { stoppablePush, stoppedPush, stoppedRemoval } from './git-push-stopped';

type Params<P> = P | null | undefined;

const NOT_FULLY_MERGED_RE = /not fully merged/i;
const REMOTE_REF_GONE_RE = /remote ref does not exist/i;

export const branchActions: Record<string, ActionDefinition> = {
  addTag: {
    async run(dir: string, params: Params<{ name: string; message?: string; commit: string; type?: string; pushToRemotes?: string[] }>, ctx?: ActionContext | null) {
      const { name, message, commit, type = 'annotated', pushToRemotes } = args(params);
      await assertValidNewRefName(name, gitCtx(dir, ctx));
      if (await git.tagExists(dir, name)) throw new Error(`Tag '${name}' already exists`);
      assertSafePositionalArg(commit, 'hash');
      if (type === 'annotated' && !shown(message || '').trim()) throw new Error('An annotated tag requires a message');
      // --no-sign: with tag.gpgSign set, a bare `git tag <name>` makes a signed
      // annotated tag instead and asks an editor for its message, which fails
      // without a terminal. A lightweight tag is never signed.
      const argv = type === 'annotated' ? ['tag', '-a', name, '-m', shown(message), commit] : ['tag', '--no-sign', name, commit];
      await execGit(argv, gitCtx(dir, ctx));
      const pushedTo: string[] = [];
      const targets = pushToRemotes || [];
      for (const [at, remote] of targets.entries()) {
        assertSafePositionalArg(remote, 'remote');
        await stoppablePush(['push', remote, fullyQualifyTag(name)], gitCtx(dir, ctx), () => stoppedPush(dir, name, { targets, at, kind: 'tag' }));
        pushedTo.push(remote);
      }
      return { name, pushedTo };
    },
  },
  createBranch: {
    async run(dir: string, params: Params<{ name: string; commit: string; checkOut?: boolean }>, ctx?: ActionContext | null) {
      const { name, commit, checkOut = false } = args(params);
      await assertValidNewRefName(name, gitCtx(dir, ctx));
      if (await git.branchExists(dir, name)) throw new Error(`Branch '${name}' already exists`);
      assertSafePositionalArg(commit, 'hash');
      await execGit(checkOut ? ['checkout', '-b', name, commit] : ['branch', name, commit], gitCtx(dir, ctx));
      return { name };
    },
  },
  checkoutCommit: {
    async run(dir: string, params: Params<{ commit: string }>, ctx?: ActionContext | null) {
      const { commit } = args(params);
      assertSafePositionalArg(commit, 'hash');
      await execGit(['checkout', commit], gitCtx(dir, ctx));
      return { commit };
    },
  },
  // Deliberately `switch --`, not `checkout <fully-qualified-ref>`: verified
  // against a real git 2.50.1 that `checkout refs/heads/<name>` — the
  // fully-qualified form this file otherwise favours for an existing ref —
  // checks out that *commit* and leaves HEAD **detached**, not attached to
  // the branch, because a full ref path doesn't hit checkout's short-name
  // branch-switch heuristic. `switch -- <name>` attaches correctly (confirmed:
  // `git symbolic-ref HEAD` resolves afterward) and, exactly like fully-
  // qualifying, is immune to a leading '-' — `--` is switch's own standard
  // end-of-options marker, so `assertSafePositionalArg`'s baseline check is
  // what's actually load-bearing here, not a fully-qualified path.
  checkoutBranchImmediate: {
    async run(dir: string, params: Params<{ name: string }>, ctx?: ActionContext | null) {
      const { name } = args(params);
      assertSafePositionalArg(name, 'branch');
      if (!(await git.branchExists(dir, name))) throw new Error(`Branch '${name}' does not exist`);
      await execGit(['switch', '--', name], gitCtx(dir, ctx));
      return { name };
    },
  },
  checkoutRemoteBranch: {
    async run(dir: string, params: Params<{ remote: string; shortName: string; name?: string }>, ctx?: ActionContext | null) {
      const { remote, shortName, name } = args(params);
      assertSafePositionalArg(remote, 'remote');
      assertSafePositionalArg(shortName, 'branch');
      const source = fullyQualifyRemoteBranch(remote, shortName);
      const localName = name || shortName;
      if (await git.branchExists(dir, localName)) {
        // Name collision with an existing local branch: check it out (see the
        // `switch --` note above), then fast-forward it from the remote instead
        // of creating a second branch.
        await execGit(['switch', '--', localName], gitCtx(dir, ctx));
        await execGit(['pull', '--ff-only', remote, `refs/heads/${shortName}`], gitCtx(dir, ctx));
        return { name: localName, collision: true };
      }
      await assertValidNewRefName(localName, gitCtx(dir, ctx));
      // Unlike a bare switch, `-b`/`checkout -b` always creates and attaches a
      // *new* branch regardless of how its start point is written, so the
      // fully-qualified `source` here has no detachment concern.
      await execGit(['checkout', '-b', localName, source], gitCtx(dir, ctx));
      return { name: localName, collision: false };
    },
  },
  renameBranch: {
    async run(dir: string, params: Params<{ oldName: string; newName: string }>, ctx?: ActionContext | null) {
      const { oldName, newName } = args(params);
      assertSafePositionalArg(oldName, 'branch');
      if (!(await git.branchExists(dir, oldName))) throw new Error(`Branch '${oldName}' does not exist`);
      await assertValidNewRefName(newName, gitCtx(dir, ctx));
      if (await git.branchExists(dir, newName)) throw new Error(`Branch '${newName}' already exists`);
      await execGit(['branch', '-m', oldName, newName], gitCtx(dir, ctx));
      return { oldName, newName };
    },
  },
  deleteBranch: {
    async run(dir: string, params: Params<{ name: string; forceDelete?: boolean; deleteOnRemotes?: string[] }>, ctx?: ActionContext | null) {
      const { name, forceDelete = false, deleteOnRemotes } = args(params);
      assertSafePositionalArg(name, 'branch');
      if ((await currentBranch(dir, ctx)) === name) throw new Error(`Cannot delete '${name}': it is the current branch`);
      if (!(await git.branchExists(dir, name))) throw new Error(`Branch '${name}' does not exist`);
      try {
        await execGit(['branch', forceDelete ? '-D' : '-d', name], gitCtx(dir, ctx));
      } catch (err) {
        const failure = failureOf(err);
        failure.notFullyMerged = NOT_FULLY_MERGED_RE.test(String(failure.message));
        throw err;
      }
      const deletedOnRemotes: string[] = [];
      const targets = deleteOnRemotes || [];
      for (const [at, remote] of targets.entries()) {
        assertSafePositionalArg(remote, 'remote');
        // Fully-qualified, exactly like deleteTag's own remote-delete call below:
        // a bare short name is ambiguous when the remote also has a tag with the
        // same name ("dst refspec ... matches more than one"), which is a
        // realistic collision for a release branch/tag pair.
        await stoppablePush(['push', remote, '--delete', fullyQualifyBranch(name)], gitCtx(dir, ctx), () => stoppedRemoval({ targets, at }));
        deletedOnRemotes.push(remote);
      }
      return { name, deletedOnRemotes };
    },
  },
  // Missing from an earlier pass: the remote-branch menu's own "Delete Remote
  // Branch…" has no local branch to delete at all, so it cannot go through
  // deleteBranch above.
  deleteRemoteBranch: {
    async run(dir: string, params: Params<{ remote: string; shortName: string }>, ctx?: ActionContext | null) {
      const { remote, shortName } = args(params);
      assertSafePositionalArg(remote, 'remote');
      assertSafePositionalArg(shortName, 'branch');
      try {
        // Deliberately the bare short name, not a fully-qualified refs/heads/...
        // path: verified against a real git 2.50.1 that deleting an *already
        // absent* ref by its fully-qualified form exits 0 (just a "deleting a
        // non-existent ref" warning), while the short form still fails with
        // "remote ref does not exist" — and the stale-tracking-ref recovery
        // below depends on getting that real failure to know it needs to run.
        await stoppablePush(['push', remote, '--delete', shortName], gitCtx(dir, ctx), () => stoppedRemoval({ targets: [remote], at: 0 }));
        return { remote, shortName, staleTrackingRefRemoved: false };
      } catch (err) {
        if (!REMOTE_REF_GONE_RE.test(messageOf(err))) throw err;
        // The ref is already gone on the remote — only our own stale tracking ref is left.
        await execGit(['branch', '-d', '-r', `${remote}/${shortName}`], gitCtx(dir, ctx));
        return { remote, shortName, staleTrackingRefRemoved: true };
      }
    },
  },
  // Not one of the network actions (no progress line), though its push can be
  // stopped like theirs (git-push-stopped.ts). There is no per-branch
  // resolution tier to mirror (git has none for tags): it defaults to 'origin'
  // when the caller doesn't pick a remote, full stop.
  pushTag: {
    async run(dir: string, params: Params<{ tagName: string; remotes?: string[] }>, ctx?: ActionContext | null) {
      const { tagName, remotes } = args(params);
      assertSafePositionalArg(tagName, 'tag');
      let targets = Array.isArray(remotes) && remotes.length ? remotes : null;
      if (!targets) {
        const allRemotes = await git.remoteList(dir);
        if (!allRemotes.length) throw new Error('This repository has no remote to push the tag to');
        const origin = allRemotes.find((r) => r.name === 'origin');
        targets = [origin ? origin.name : present(allRemotes[0], 'remote').name];
      }
      const pushed: string[] = [];
      for (const [at, remote] of targets.entries()) {
        assertSafePositionalArg(remote, 'remote');
        await stoppablePush(['push', remote, fullyQualifyTag(tagName)], gitCtx(dir, ctx), () => stoppedPush(dir, tagName, { targets, at, kind: 'tag' }));
        pushed.push(remote);
      }
      return { tagName, pushed };
    },
  },
  deleteTag: {
    async run(dir: string, params: Params<{ name: string; deleteOnRemotes?: string[] }>, ctx?: ActionContext | null) {
      const { name, deleteOnRemotes } = args(params);
      assertSafePositionalArg(name, 'tag');
      if (!(await git.tagExists(dir, name))) throw new Error(`Tag '${name}' does not exist`);
      await execGit(['tag', '-d', name], gitCtx(dir, ctx));
      const deletedOnRemotes: string[] = [];
      const targets = deleteOnRemotes || [];
      for (const [at, remote] of targets.entries()) {
        assertSafePositionalArg(remote, 'remote');
        await stoppablePush(['push', remote, '--delete', fullyQualifyTag(name)], gitCtx(dir, ctx), () => stoppedRemoval({ targets, at }));
        deletedOnRemotes.push(remote);
      }
      return { name, deletedOnRemotes };
    },
  },
};
