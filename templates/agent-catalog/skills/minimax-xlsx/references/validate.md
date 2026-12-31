# Formula Validation & Recalculation Guide

Ensure every formula in an xlsx file is provably correct before delivery. A file that opens without visible errors is not a passing file — only a file that has cleared both validation tiers is a passing file.

---

## Foundational Rules

- **Never declare PASS without running `formula_check.py` first.** Visual inspection of a spreadsheet is not validation.
- **Tier 1 (static) is mandatory in every scenario.** Tier 2 (dynamic) is mandatory when LibreOffice is available. If it is unavailable, you must state this explicitly in the report — you may not silently skip it.
- **Never use openpyxl with `data_only=True` to check formula values.** Opening and saving a workbook in `data_only=True` mode permanently replaces all formulas with their last cached values. Formulas cannot be recovered afterward.
- **Auto-fix only deterministic errors.** Any fix that requires understanding business logic must be flagged for human review.
- A pass means no error values and no missing sheets. It does not show that the numbers answer the question: check a few results by hand.

---

## Two Tiers

- **Tier 1, static** (`formula_check.py`, no other program): error values already cached in
  the file, references to sheets that do not exist, unknown names.
- **Tier 2, dynamic** (LibreOffice headless): computes the formulas, so that runtime errors
  (`#DIV/0!`, `#N/A`, ...) appear; then run Tier 1 again on the recalculated copy.

A freshly generated file has empty `<v>` caches, so Tier 1 alone cannot see runtime errors.

---

## Tier 1 — Static Validation

Static validation requires no external tools. It works directly on the ZIP/XML structure of the xlsx file.

### Step 1: Run formula_check.py

```bash
python3 scripts/formula_check.py file.xlsx                  # readable
python3 scripts/formula_check.py file.xlsx --json           # for processing
python3 scripts/formula_check.py file.xlsx --sheet Summary  # one sheet
python3 scripts/formula_check.py file.xlsx --summary        # counts only
```

Exit codes: `0` no hard errors (warnings are possible), `1` hard errors, or the file cannot
be opened.

Hard errors: `error_value` (a cell with `t="e"`), `broken_sheet_ref` (a formula names a
sheet that is not in `workbook.xml`), `malformed_error_cell`, `file_error`. Soft warning:
`unknown_name_ref`, a name that is not in `<definedNames>`; it is a heuristic, so check it
by hand. It is counted in `error_count` but alone does not fail the run.

### Step 2: Manual XML inspection

Unpack (`python3 scripts/xlsx_unpack.py file.xlsx WORK/`), map the sheet name to its XML
file through `xl/workbook.xml` and `xl/_rels/workbook.xml.rels`, and read the reported
`<c r="...">`: the formula's syntax, whether the cells it names exist, whether a
denominator can be empty.

A shared formula is checked on its first cell only (`<f t="shared" ref="D2:D100" ...>`):
an error there holds for the whole range, and fixing that cell fixes the range.

---

## Tier 2 — Dynamic Validation (LibreOffice Headless)

```bash
python3 scripts/libreoffice_recalc.py --check
python3 scripts/libreoffice_recalc.py input.xlsx WORK/recalculated.xlsx --timeout 120
python3 scripts/formula_check.py WORK/recalculated.xlsx
```

Exit codes of the recalculation: `0` done, `2` LibreOffice not found, `1` it failed
(timeout, crash, bad file). With `2`, write "Tier 2: SKIPPED — LibreOffice not available"
in the report; install it only if the user agrees. With a timeout, report it and do not
retry in a loop: look for circular references or very large ranges.

LibreOffice computes the formulas that have no cached value; for a file saved by Excel it
may keep the cached values. The recalculated copy is for checking: apply fixes to the
source XML and deliver that, because conversion can change some formulas (arrays, dynamic
functions) and drops the macros of an `.xlsm`.

---

## All 7 Error Types — Causes and Fix Strategies

| Error | Usual causes in generated files | Fix |
|-------|---------------------------------|-----|
| `#REF!` | Off-by-one row (row 0), wrong column letter, sheet renamed or never created | Correct the reference |
| `#DIV/0!` | Zero or empty denominator | `IF(B7=0,0,B8/B7)`, or `IFERROR(...)` |
| `#VALUE!` | A number written as text (`t="s"`, `inlineStr`), a unit label used as a number | Fix the cell type |
| `#NAME?` | Misspelled function (`SUMM`), undefined name, newer function without `_xlfn.` | Fix the name |
| `#N/A` | Lookup key missing, or text "2024" against number 2024 | Fix the data or the key type |
| `#NULL!` | A space between two ranges: `SUM(A1:A5 C1:C5)` | Use a comma |
| `#NUM!` | IRR with no solution, `SQRT` or `LOG` of a negative, overflow | Guard the input, then flag |

After correcting a formula, remove `t="e"` and empty `<v>`.

---

## Auto-Fix vs. Human Review Decision Matrix

| Error Type | Auto-Fix Safe? | Condition | Action |
|------------|---------------|-----------|--------|
| `#DIV/0!` | Conditional | If the fallback (0, blank, "-") is agreed: a silent 0 can mislead | Guard the denominator |
| `#NULL!` | Yes | When the intent was a union | Replace space operator with comma |
| `#REF!` | Yes | Only if correct target is unambiguous from context | Correct reference; otherwise flag |
| `#NAME?` | Yes | Only if typo has exactly one plausible correction | Fix name; otherwise flag |
| `#N/A` | Conditional | If a zero/blank default is business-acceptable | Add IFERROR wrapper; document assumption |
| `#VALUE!` | Conditional | Only if source cell type is clearly wrong | Fix type; otherwise flag |
| `#NUM!` | No | Always | Add IFERROR to suppress display, then flag |
| Broken sheet ref | Yes | Only if renamed sheet can be identified from workbook.xml | Correct name |
| Business logic errors | Never | Any case | Human review only |

**What counts as a business logic error (never auto-fix):**
- A formula that produces a wrong number but no Excel error (e.g., `=SUM(B2:B8)` when the intent was `=SUM(B2:B9)`)
- A formula where the IFERROR default value is meaningful (e.g., whether to use 0, blank, or a prior-period value)
- Any formula where fixing the error requires knowing what the formula was supposed to calculate

---

## Delivery Standard — Validation Report

Every validation task must produce a structured report. This report is the deliverable, regardless of whether errors were found.

### Required report format

```markdown
## Formula Validation Report

**File**: /path/to/filename.xlsx
**Date**: YYYY-MM-DD
**Sheets checked**: Sheet1, Sheet2, Sheet3
**Total formulas scanned**: N

---

### Tier 1 — Static Validation

**Status**: PASS / FAIL
**Tool**: formula_check.py (direct XML scan)

| Sheet | Cell | Error Type | Detail | Fix Applied |
|-------|------|-----------|--------|-------------|
| Summary | C12 | #REF! | Formula: Q1!A0 | Corrected to Q1!A1 |
| Summary | D15 | broken_sheet_ref | References missing sheet 'Q5' | Renamed to Q4 |

_(If no errors: "No errors detected.")_

---

### Tier 2 — Dynamic Validation

**Status**: PASS / FAIL / SKIPPED
**Tool**: LibreOffice headless (version X.Y.Z) / Not available

_(If SKIPPED: state the reason — LibreOffice not installed, timeout, etc.)_

| Sheet | Cell | Error Type | Detail | Fix Applied |
|-------|------|-----------|--------|-------------|
| Q1 | F8 | #DIV/0! | Formula: C8/C7 | Wrapped with IFERROR |

_(If no errors: "No runtime errors detected after recalculation.")_

---

### Summary

- **Total errors found**: N
- **Auto-fixed**: N (list types)
- **Flagged for human review**: N (list cells and reason)
- **Final status**: PASS (ready for delivery) / FAIL (blocked)

### Human Review Required

| Cell | Error | Reason Auto-Fix Not Applied |
|------|-------|----------------------------|
| Q2!B15 | #NUM! | IRR formula — business must confirm cash flow inputs |
```

### Minimum required fields

The report is invalid (and delivery is blocked) if any of these are missing:
- File path and date
- Which sheets were checked
- Total formula count
- Tier 1 status with explicit PASS/FAIL
- Tier 2 status with explicit PASS/FAIL/SKIPPED and reason if SKIPPED
- For every error: sheet, cell, error type, and disposition (fixed or flagged)
- Final delivery status

---

## Critical Pitfalls

**Pitfall 1: openpyxl `data_only=True` destroys formulas.**
Opening a workbook with `data_only=True` reads cached values instead of formulas. If you then save the workbook, all `<f>` elements are permanently removed and replaced with their last-cached values. Never use this mode for validation workflows.

**Pitfall 2: Empty `<v>` is not the same as a passing formula.**
A freshly generated file has empty `<v>` elements for all formula cells. formula_check.py will not report these as errors — they are not yet errors. They become errors only after recalculation if the calculated value is an error type. This is why Tier 2 is mandatory.

**Pitfall 3: Sheet names.** Excel does not distinguish case, but `formula_check.py` does: write each name as `workbook.xml` has it.
