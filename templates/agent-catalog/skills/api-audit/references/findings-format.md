# The finding records

One record per candidate, written before the report. The records are what happened; the prose is rendered from them and **never changes a verdict, severity, blocker, or demonstrated impact** that they don't already say. Write them as a JSON array in `findings.json` when the user wants a machine-readable result; otherwise a table or list in the conversation with the same fields is enough.

## Workflow

1. Drop the candidates the fixed exclusion rules catch (test code, fixtures, generated, vendored, docs; see "Two stages" in `verification.md`). They get no record. Close every remaining candidate with one verdict (see below) and write the record.
2. Sort by `fingerprint`, with no duplicates.
3. Render the report from the records. Confirmed findings go in the findings table. Needs-validation items go in their own section with their blockers and plan. Rejected records go in "Rejected (do not re-raise)". Hardening notes are not records at all (see below).

On a re-run, load the previous records first and match candidates by fingerprint. A candidate that matches a `rejected` record stays rejected unless the code at `ruled_out_by.location` changed. A candidate that matches a `Fixed` record is re-checked against the fix: if the fix still rules it out, the record stays `Fixed` and isn't re-raised; if not, it's a regression and the record reopens.

## Verdicts

Every record has exactly one `verdict`. Each verdict has its own shape, and unknown fields are errors.

| Verdict | Meaning | Extra required fields | Severity? |
|---|---|---|---|
| `confirmed` | Complete entrypoint → sink trace with impact, or a working PoC | `severity`, `conditions[]`. Optional: `disposition`, `reproduced` | Yes |
| `needs_validation` | The code supports the claim, but one decisive fact lives outside it (proxy, IdP, deploy config, feature flag) | `blockers[]` (non-empty), `validation_plan` | **No** |
| `rejected` | A named control at a named location runs on every attacker-reachable path before the sink, or the claim is ruled out by reachability or a known-inert value | `ruled_out_by {control, location}` | **No** |

`needs_validation` is not a parking spot for a hunch. If you can't name the blocker and a check the owner can run to settle it, the candidate is either rejected or not ready to record. The old "Potential" label is retired.

A **false positive** is recorded as `rejected`. It is not a disposition.

## Fields

Common to all three shapes:

| Field | Type | Notes |
|---|---|---|
| `fingerprint` | string | Stable root-cause id: 3–200 chars of `A-Z a-z 0-9 . _ : / @ + -`. **Never** a line number, severity or verdict. So no `:<digits>` segments |
| `verdict` | enum | `confirmed` \| `needs_validation` \| `rejected` |
| `skill` | string | `api-audit` |
| `title` | string | One line, specific |
| `cwe` | string, optional | `CWE-639` |
| `owasp_category` | string, optional | `API1:2023`, `A05:2025` |
| `location` | `{file, line}` | Primary location. `file` is repo-relative, `line` ≥ 1 |
| `trace[]` | `{kind, file, line, description}` | `kind` ∈ `entrypoint` \| `propagation` \| `sink`. A non-empty trace starts with `entrypoint`, ends with `sink`, and has neither in the middle. `confirmed` needs ≥ 2 steps; the others may be `[]` |
| `evidence[]` | `{file, line, description}` | `confirmed` needs ≥ 1 |
| `counterevidence` | string | What the verifier tried in order to refute it, and what it found. Required on every verdict |
| `confidence` | enum | `high` \| `medium` \| `low`. On `confirmed`, `high` requires `"reproduced": true`: a static-only trace caps at `medium` |

`confirmed` only:

| Field | Type | Notes |
|---|---|---|
| `severity` | `{likelihood{score, reason}, impact{score, reason}, overall}` | Scores and `overall` ∈ `critical` \| `high` \| `medium` \| `low`. **`overall` ≤ `impact.score`.** See `severity-calibration.md` |
| `conditions[]` | `{kind, description}` | Preconditions for exploitation. `kind` ∈ `authentication_level`, `authorization_role`, `user_interaction`, `system_configuration`, `network_routing`, `environmental_dependency`, `data_state`, `timing_dependency`, `third_party_dependency`. May be `[]` |
| `reproduced` | boolean, optional | `true` only when demonstrated dynamically (PoC, test, request/response pair) |
| `disposition` | enum, optional | `Fixed` \| `Deferred` \| `Accepted Risk` \| `Mitigated (platform/config)` \| `Requires major migration`. |

`needs_validation` only: `blockers[]` (non-empty strings, one per decisive fact) and `validation_plan` (a concrete check the owner can run locally and/or against the deployment).

`rejected` only: `ruled_out_by.control` (what the control does) and `ruled_out_by.location` (`{file, line}` where it runs). When nothing runs because the code is never reached, the value is a published example, or the guard is inside a dependency, `control` states that fact and `location` points at its evidence: the only call site, the declaring manifest line, the line holding the value, or the lockfile pin. `verification.md` has the table.

A hard-coded fallback or other unsafe shipped default is `confirmed`, not `needs_validation`; the deployment fact caps confidence instead. See "Unsafe shipped defaults" in `verification.md`.

### Rules for every record

- Shape per verdict, with no extra fields. `severity` and `disposition` appear only on `confirmed`.
- Paths are repo-relative with forward slashes: no leading `/`, drive letter, `~`, URL, backslash or `..` segment. Every `line` is an integer of 1 or more.
- Trace order: entrypoint first, sink last. `overall` is never above impact. `high` confidence on `confirmed` needs `reproduced: true`.
- `needs_validation` has non-empty `blockers` and `validation_plan`. `rejected` has `ruled_out_by`.

### Findings about deployed resources

Not every finding lives in a source file. An IdP setting, a gateway rule or a live host's headers still needs a `location`. With the user's agreement, save the read-only output that shows the problem into the audit's output directory, then point `location` and `evidence[]` at that file and line. Redact before saving: never write a secret value, a session token or customer data into an evidence file.

## Fingerprints

A fingerprint names the root cause, so the same bug keeps the same id after code moves, severity changes, or the verdict flips. A good pattern:

```
<skill>/<cwe-or-class>/<repo-relative file>/<function, route, or resource>
api-audit/CWE-639/src/routes/orders.ts/refundOrder
api-audit/CWE-918/src/routes/preview.ts/GET-preview
```

If a file is renamed, keep the old fingerprint when it's obviously the same root cause. Don't put the line number, the date or the severity in it.

## Example

```json
[
  {
    "fingerprint": "api-audit/CWE-639/src/routes/orders.ts/refundOrder",
    "verdict": "confirmed",
    "skill": "api-audit",
    "title": "Refund endpoint lets any user refund another user's order (IDOR)",
    "cwe": "CWE-639",
    "owasp_category": "API1:2023",
    "location": { "file": "src/routes/orders.ts", "line": 88 },
    "trace": [
      { "kind": "entrypoint", "file": "src/routes/orders.ts", "line": 84, "description": "POST /api/orders/:id/refund reads :id" },
      { "kind": "propagation", "file": "src/services/orders.ts", "line": 41, "description": "findOrder(id) has no owner filter" },
      { "kind": "sink", "file": "src/services/payments.ts", "line": 17, "description": "refund issued" }
    ],
    "evidence": [{ "file": "src/services/orders.ts", "line": 41, "description": "WHERE id = $1, no user_id predicate" }],
    "counterevidence": "requireAuth only authenticates; no policy on this route. Sibling GET /orders/:id does check ownership.",
    "confidence": "high",
    "reproduced": true,
    "severity": {
      "likelihood": { "score": "high", "reason": "Open signup; sequential ids" },
      "impact": { "score": "high", "reason": "Refunds another customer's payment" },
      "overall": "high"
    },
    "conditions": [{ "kind": "authentication_level", "description": "Any user account" }]
  },
  {
    "fingerprint": "api-audit/CWE-89/src/db/search.ts/searchProducts",
    "verdict": "rejected",
    "skill": "api-audit",
    "title": "String-built SQL in product search",
    "location": { "file": "src/db/search.ts", "line": 30 },
    "trace": [],
    "evidence": [{ "file": "src/db/search.ts", "line": 30, "description": "ORDER BY column interpolated" }],
    "counterevidence": "Column comes from a fixed map; user input never reaches the template literal.",
    "confidence": "high",
    "ruled_out_by": { "control": "SORT_COLUMNS allow-list; unknown keys throw before the query is built", "location": { "file": "src/db/search.ts", "line": 22 } }
  },
  {
    "fingerprint": "api-audit/CWE-918/src/lib/fetch-preview.ts/fetchPreview",
    "verdict": "needs_validation",
    "skill": "api-audit",
    "title": "Link-preview fetcher may reach the cloud metadata endpoint (SSRF)",
    "location": { "file": "src/lib/fetch-preview.ts", "line": 12 },
    "trace": [
      { "kind": "entrypoint", "file": "src/routes/preview.ts", "line": 5, "description": "GET /preview?url=" },
      { "kind": "sink", "file": "src/lib/fetch-preview.ts", "line": 12, "description": "fetch(url), no allow-list" }
    ],
    "evidence": [],
    "counterevidence": "No allow-list in code. Egress filtering, if any, is in the platform, not the repo.",
    "confidence": "medium",
    "blockers": ["Does the production egress proxy block 169.254.169.254 and RFC 1918 ranges?"],
    "validation_plan": "From staging, request /preview?url=http://169.254.169.254/latest/meta-data/ and confirm it is blocked."
  }
]
```

## Hardening notes are not records

A gap with no traced impact (defense-in-depth, a missing header with no exploit path, a cookie flag that changes nothing reachable) is a **hardening note**. It gets no record and no severity, and goes in the report's "Hardening notes (not findings)" section.

## Attribution

The three verdict-shaped records, the root-cause fingerprint, the trace/evidence split, the condition kinds, the coverage ledger and the "JSON drives the prose" rule are adapted from [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill) (`report-schema.json`, `validate-findings.cjs`, `VALIDATION-AND-REPORTING.md`), MIT License, Copyright (c) Cloudflare, Inc. This guide is paraphrased, not copied.
