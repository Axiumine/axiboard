# Promotion: dev -> staging -> main

Only the maintainers promote, and only when the owner says "promote to staging" or "promote to main". A promotion is a merge commit, never a squash or a rebase.

## Promote to staging

1. Look at `dev`: its last push must have `integration` and CodeQL green (`gh run list --branch dev --limit 5`).
2. Open the pull request:
   `gh pr create --base staging --head dev --title "Promote dev to staging" --body "Promotion of dev."`
3. The pull request shows the checks that ran on the push to `dev` (`integration`, CodeQL) and `branch-origin`. `fast` does not run on it. Watch them: `gh pr checks <number> --watch`.
4. Merge with a merge commit: `gh pr merge <number> --merge`. Never `--squash` or `--rebase`.
5. The push to `staging` runs `candidate` and CodeQL. Wait for both: `gh run list --branch staging --limit 5`.

## Promote to main

1. `staging` must have `candidate` and CodeQL green on its last push.
2. `gh pr create --base main --head staging --title "Promote staging to main" --body "Promotion of staging."`
3. The checks shown are `candidate`, CodeQL and `branch-origin`. Watch them, then `gh pr merge <number> --merge`.
4. The push to `main` runs CodeQL.
5. A release: bump the version in `package.json` and `package-lock.json` on `dev` first and promote it, then tag the tip of `main` `vX.Y.Z` (`release.yml` stops a tag that is not on `main`, or that does not match the version).

## Verify afterwards

- `git fetch origin && git log --oneline --graph -5 origin/<branch>` shows the merge commit of the promotion.
- `git diff origin/dev origin/<branch>` is empty right after a promotion of everything.
- The checks of the push to the target branch passed.

## If a check does not show on a promotion

GitHub judges required checks on the head commit of the pull request, so the check must have run for the push to the source branch. If one shows as missing, add a `pull_request` trigger for that base branch to the workflow of that stage. Do not run the fast suite on a promotion.
