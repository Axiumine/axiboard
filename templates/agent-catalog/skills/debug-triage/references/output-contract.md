# Output Contract

Report evidence, actionable findings, and verification limits without repeating the same summary in several formats. The user's requested format and location take precedence.

## When to report

Write a report only when the user asks for a triage or post-incident summary. For up to three focused findings, use concise inline prose with priority, location and suggested action. Say directly when there are no findings.

## Priorities

Use the same scale inline and in saved reports.

- P0 Must fix: broken functionality, security, or build.
- P1 Should fix: significant correctness or design bug.
- P2 Improvement: lower urgency.
- P3 Backlog: track for later.
- info Informational: no action required.

Separate observed defects from recommendations. Include enough evidence to reproduce a finding and state uncertainty. Do not infer a passing check from an unrun command or hide incomplete coverage.

## Saved reports

Save the report to a file only when the user asks, at the place they name. Inside a git repository, check with `git check-ignore -q <path>` whether it would be committed, and tell the user if so.

Start with the target, date, scope, and verification state. Group findings under priority headings, omit empty groups, and number findings across the whole report. Each finding contains:

- [ ] **#1 Finding title**
  - **Location:** file and line, resource, or other precise target.
  - **Evidence:** observed behavior, impact, and reproduction or source.
  - **Suggested action:** concrete next step and how to verify it.
  - **Fix applied:** _to be filled by implementer_

Finish with fixed/open totals and material limitations. A repeated findings table is unnecessary.

## Applying findings

A request for triage authorizes reporting, not changes. A recommendation is not a completed fix.
