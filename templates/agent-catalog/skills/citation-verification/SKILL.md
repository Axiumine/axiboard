---
name: citation-verification
description: "Verify that every reference in a manuscript or list really exists and matches its metadata, catching hallucinated, corrupted, mismatched or retracted citations. Use when checking a .bib file or reference list, after an AI assistant drafted citations, when a DOI may point to the wrong paper, when a paper may have been retracted, when a dataset or software DOI (Zenodo, DataCite) will not resolve, when adding missing DOIs, or checking whether one DOI, PubMed ID or arXiv ID is real. Queries Crossref, DataCite, OpenAlex, PubMed and arXiv, flags retraction notices and writes a pass/fail gate file; Python standard library only, needs network. Not for formatting a .bib or for finding new papers."
---

# Citation Verification

Language models (and tired humans) produce references that look right but are
not: plausible titles that were never published, real DOIs attached to the wrong
paper, wrong years, invented co-authors. Citing a paper that does not exist can
lead to desk rejection, a correction, or a misconduct inquiry. This skill makes
verification systematic.

## Non-negotiable rules

1. **Never write a reference from memory.** Every entry must come from a
   retrievable record (Crossref, OpenAlex, arXiv, PubMed, publisher page).
2. **A reference is verified only when its identifier resolves to a record whose
   title, first author and year all match.** A resolving DOI alone proves nothing.
3. **If you cannot verify a reference, say so.** Tell the user, mark it `% UNVERIFIED` in a
   copy of the `.bib` (or in the file, if they agree), and never quietly keep it.
4. Verify the claim too: open the abstract or the cited section and confirm the
   paper actually supports the sentence citing it.

## Workflow

Needs Python 3.9+ (standard library only) and network access to api.crossref.org, api.datacite.org,
api.openalex.org, eutils.ncbi.nlm.nih.gov and export.arxiv.org. The script sends those services the DOIs, IDs,
titles and first-author names of the entries it checks: if the reference list is confidential, ask the user before
running it. `scripts/` is in the folder of this SKILL.md: call the script by its full path and keep the `.bib`
and the reports in the user's project.

```bash
python3 scripts/verify_citations.py references.bib --json citation-report.json
python3 scripts/verify_citations.py --doi 10.1038/nature14539 10.1126/science.aaa8415
python3 scripts/verify_citations.py references.bib --keys smith2020,li2023   # re-check a subset
python3 scripts/verify_citations.py references.bib --annotate                # add `% UNVERIFIED` comments in place
```

Crossref serves requests that carry a contact address from a faster "polite pool". The script sends the
`CROSSREF_MAILTO` environment variable to Crossref when it is set: set it only if the user asks for it and
gives the address. With many arXiv entries, add `--delay 3` (arXiv asks for one request every three seconds).

With `--doi`, `--pmid` or `--arxiv`, or for a `.bib` entry without a title, there is nothing to compare the title
with: `verified` then means only that the identifier resolves and no notice was found. The script prints the
record it found (`record:`): compare it yourself with what the text cites.

DOIs are resolved in Crossref, then DataCite (datasets, software, Zenodo, figshare), then OpenAlex.
A retraction is read from Crossref `updated-by` notices (Retraction Watch data) and cross-checked
against OpenAlex `is_retracted`. `--annotate` is opt-in because it rewrites the `.bib`: it inserts a
`% UNVERIFIED (<status>): <reason>` comment above each entry that needs attention, never edits an
entry body, and is idempotent (re-running replaces or removes stale markers). Use it only when the user wants the file
marked, or on a copy.

Each entry gets a status:

| Status | Meaning | Action |
|---|---|---|
| `verified` | Identifier resolves; title/author/year agree | None |
| `found-add-doi` | No DOI in the entry, but an unambiguous match exists | Add the suggested `doi` field |
| `mismatch` | DOI resolves to a *different* work, or year/author disagree | Fix from the record, or find the intended paper |
| `doi-not-found` | DOI does not resolve anywhere | Typo or fabricated: search by title |
| `uncertain` | Title matches but year/author disagree, only a weak title match, an expression of concern, or no match while a source was rate-limited or down | Check manually (reprints, errata, homonymous papers), or re-run if the message names an unavailable source |
| `not-found` | No plausible match in Crossref, OpenAlex or arXiv | Not proof of fabrication (books, grey literature, theses, reports and old or non-English work are often absent). Keep it unverified and do not cite it until the source itself has been found |
| `retracted` | The record carries a retraction, withdrawal or removal notice | Do not cite as support. Replace it, or cite it explicitly as a retracted work |
| `unverifiable` | The entry has neither a DOI nor a title | Complete the entry, then re-run |
| `error` | The lookup failed (network, rate limit) | Re-run later; this is never evidence of a bad reference |

Exit code `0` means everything is verified or only missing DOIs; `1` means something needs a human; `2` is bad input.

## PMIDs and arXiv IDs

```bash
python3 scripts/verify_citations.py --pmid 23193287 --arxiv 1706.03762
```

A `.bib` entry with no `doi` but a `pmid` field, or an `eprint`/`arxiv` field holding an arXiv ID
(`archiveprefix` absent or `arXiv`), is resolved by identifier, then title, first author and year are compared
as for DOIs. PubMed (NCBI esummary) marks retractions with the publication type `Retracted Publication`. An
identifier that does not resolve gives `id-not-found`; never "correct" it by guessing a neighbouring number.
A PMID whose record carries a DOI that your entry lacks gives `found-add-doi`.

## Gate contract for callers

Before declaring a reference list final, run:

```bash
python3 scripts/verify_citations.py references.bib --gate citation-gate.json
```

`citation-gate.json` has this shape; the process exit code is 0 only when `gate` is `pass`:

```json
{"schema_version": 1, "gate": "pass", "checked": 42, "counts": {"verified": 40, "found-add-doi": 2},
 "blocking": [{"key": "smith2020", "status": "mismatch", "problems": ["..."]}]}
```

Rules: `gate: pass` requires every entry `verified` or `found-add-doi`. An `error` status (network,
rate limit) blocks the gate: rerun, then report the reference as `[UNVERIFIED: lookup failed]`, never as verified.
Max 2 fix-and-rerun loops, then list the blocking keys to the user. Include the counts in the final report and
list references you did not run as "Not checked".

## Retraction signals (shape checked 2026-12-22)

Crossref returns `updated-by` on the *original* record as a list of objects with `DOI` (the notice), `type`
(`retraction`), `label`, `source` (`retraction-watch` or `publisher`) and `updated`; the notice record carries the
mirror `update-to`. Publishers also prefix the title with `RETRACTED:`, which the script uses as a fallback.
See `references/facts.yaml`. Missing `updated-by` does not prove a paper is sound: the script also asks OpenAlex
(`is_retracted`) and, for PMID entries, PubMed. If all sources are silent, the status stays `verified`, but say in the report which
sources were consulted.

## Handling the hard cases

- **Conference papers without DOIs** (NeurIPS, ICML, ICLR, many CS venues): the script
  falls back to arXiv. Cite the proceedings version with a `url` to the official
  proceedings page, and optionally keep `eprint` for the arXiv ID.
- **Preprint vs published**: if both exist, cite the peer-reviewed version unless
  the venue asks otherwise. OpenAlex links versions of the same work.
- **Books and chapters**: check ISBN via the publisher or Open Library. Crossref covers many but not all.
- **Datasets and software**: DataCite DOIs (Zenodo, figshare, many repositories) are resolved
  automatically. Software Heritage identifiers (`swh:1:...`) are not covered; check them at the archive.
- **Retractions**: the script reports them as `retracted` (Crossref `updated-by` notices from
  Retraction Watch plus OpenAlex `is_retracted`). Never cite a retracted paper as support. An
  `expression_of_concern` notice yields `uncertain` with the notice DOI. A DOI-less entry that
  matches by title gets the same check on the DOI the script suggests.
- **Non-English or old literature**: absence from these indexes is common. Confirm via
  library catalogs and document the source.

## Reporting to the user

Summarize as a table: key, status, problem, and the fix you applied or propose.
Apply only mechanical fixes on your own (adding a DOI for a `found-add-doi`
match), on a copy of the file, and list them. Anything `mismatch`, `uncertain` or `not-found` requires the user's
confirmation because only they know which paper they meant to cite.

## Stop and escalate

| Situation | Action |
|---|---|
| Any `not-found`, `id-not-found` or `mismatch` | Do not fix by guessing; ask the user which paper they meant |
| `retracted` and the user wants it cited anyway | Cite it only as a retracted work, with the notice DOI |
| All sources `error` (offline or rate-limited) | Report the gate as not run; do not claim verification |
| More than 20% of entries unresolved | Stop and tell the user; ask where the list came from and rebuild the doubtful entries from retrieved records |

## Output contract

Report a table: key | status | identifier checked | source | problem | action, followed by the gate JSON path and
a "Not checked" list (entries skipped, sources that errored, claim-support not confirmed).

## Known traps

- A syntactically valid PMID can be unassigned: PubMed answers `"error": "cannot get document summary"` rather than a 404 (observed 2026-12-22); the script maps it to `id-not-found`.
- If OpenAlex refuses or rate-limits a request (its access terms have changed over time: check them), the script
  prints a note that the second retraction check was skipped; report it under "Not checked".
- arXiv answers an unknown ID with HTTP 200 and an empty feed (`totalResults` 0), not an error (observed 2026-12-22); the script also treats an entry titled `Error` as unknown.
- Crossref `updated-by` lists the same notice twice, once per `source`; count it once.
- A resolving DOI proves nothing about the title, which is why title, author and year are compared whenever the entry gives them.
