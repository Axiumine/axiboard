---
name: ids-validation
description: "Validates IFC models against buildingSMART IDS (Information Delivery Specification, .ids) files with IfcTester and produces a console summary, JSON, HTML, BCF and an issues JSON. Use when the user has an .ids file or information requirements to check, asks whether a model meets the EIR/AIR/LOIN, wants an IDS compliance report, or needs to check that an .ids file itself is valid. Not for writing IDS files."
---

# IDS validation

IDS 1.0 is the buildingSMART standard for machine-checkable information
requirements: *which* elements (applicability) must have *what* information
(requirements). This skill runs the check; it does not cover writing an IDS.

## Run it

The script is `scripts/ids_validate.py` in the folder of this SKILL.md: call it by its full path and write
reports in the user's project. It needs Python 3.10+ with `ifcopenshell` and `ifctester` (0.8.4 to below 0.9).
If they are missing, say so and ask before installing them (with `uv`, `uv run scripts/ids_validate.py`
downloads them by itself: ask before that too).

```bash
# 1. Check the IDS file itself against the official XSD (exit 1 if invalid)
python3 scripts/ids_validate.py requirements.ids --check-ids

# 2. Validate a model; summary on stdout, exit 1 if any specification fails
python3 scripts/ids_validate.py requirements.ids model.ifc

# 3. Everything a QA submission needs
python3 scripts/ids_validate.py requirements.ids model.ifc \
    --html ids-report.html --json ids-report.json --issues ids-issues.json --bcf ids-issues.bcf
```

| Option | Output |
|---|---|
| `--html` | IfcTester's HTML report, good for sharing with the author |
| `--json` | full IfcTester JSON (every applicable, passed and failed entity) |
| `--issues` | one issue (schema `bim-skills/issues@1`) per failing element with a stable `data.key` (specification + GlobalId), for reports and issue tracking |
| `--bcf` | IfcTester's BCF **2.1** with random topic GUIDs: fine for a one-off review in any BCF viewer (Solibri, BIMcollab, Bonsai), but the next round creates new topics. For tracked rounds match on the `data.key` of `--issues` |
| `--filter-version` | skip specifications whose `ifcVersion` does not match the model |

Exit codes: 0 all specifications pass (or the IDS is valid), 1 a specification fails, no
specification applies to the model (nothing checked), or `--check-ids` finds the IDS invalid,
2 missing file, unreadable input or an invalid IDS in a validation run. The script pins
`ifcopenshell`/`ifctester` `>=0.8.4,<0.9`, the versions its authors test on; with 0.9 releases the `--html`
and `--bcf` reporters have crashed when the model was garbage-collected, so hold the model yourself when you
call IfcTester reporters from your own code.

Try it on your own model with `assets/sample-requirements.ids`, a small example (walls, columns, spaces; IFC4).

## Reading results

- **Specification fails** when at least one applicable element fails a requirement,
  or when it is `required` (minOccurs 1) and nothing in the model is applicable.
- `optional` specifications only check elements that match the applicability. One that
  matches nothing still counts as passed in IfcTester's totals: the `NOT CHECKED` line says
  how many did, and `--issues` lists them in `skipped_checks`. Report them as not checked, and look for a wrong class or schema.
- `prohibited` specifications fail when anything applies.
- The failure reason says what was wrong: missing property set, missing property,
  wrong data type, value outside the restriction.

## Workflow

1. Run `--check-ids` first. An invalid IDS gives misleading results. `--check-ids` is
   only the XSD plus the spelling of boolean values: an IDS can be schema-valid and still name a property set that does not
   exist for the entity, or a data type that does not match the standard property.
   Before a contractual check, audit the IDS semantically with the buildingSMART IDS
   Audit Tool.
2. Confirm the IFC schema matches the specifications' `ifcVersion` (`IFC2X3`, `IFC4`,
   `IFC4X3_ADD2`). An IFC4X3 model checked against specifications declared only for
   `IFC4` fails them; with `--filter-version` they are skipped instead (`[SKIP]` in the
   summary), which reads as "nothing to check", not as a pass. Ask for an IDS that lists
   the delivered schema.
3. Run the validation and report per specification: pass rate and the first failing
   elements with GlobalIds.
4. Translate failures into authoring-tool actions. Example: "Pset_WallCommon.FireRating
   missing" means a Revit IFC export with *Export IFC common property sets* off, or the
   `FireRating` parameter left empty on the wall type.
5. For a deliverable, write `--issues` and build the report from it.

## Pitfalls

- Data types are IFC types in capitals (`IFCLABEL`, `IFCBOOLEAN`, `IFCLENGTHMEASURE`).
  A Revit text parameter exported as `IfcText` fails an `IFCLABEL` requirement.
- IDS measure values are SI (200 mm is `0.2`) and the checker converts the model's values
  before comparing. Never rewrite the IDS in mm: if 0.2 m fails on a mm model, check the
  property's unit. Source: [IDS user manual, units](https://github.com/buildingSMART/IDS/blob/development/Documentation/UserManual/units.md).
- Booleans in an IDS are lower case `true`/`false`, or `1`/`0`; `TRUE`/`FALSE` are invalid
  ([IDS 1.0 data types](https://github.com/buildingSMART/IDS/blob/v1.0.0/Documentation/DataTypes.md)
  and its test cases, last verified: 2026-12-19). The XSD does not catch them, and IfcTester
  0.8.5 reads `FALSE` as true, which turns the check around: the script rejects such a file.
  For an attribute facet, which has no data type, it only warns.
- Property facets match values on the element *and* inherited from its type, so a value
  on the type passes every occurrence.
- `--bcf` gives random topic GUIDs, so every round creates new topics. For tracked rounds
  write `--issues` and match on `data.key`.
- IfcTester loads the full model into memory; allow several times the file size
  (an estimate of 5-10x, not measured).
- The same IDS runs in other checkers (ifcnext, IFClite); use one to cross-check an
  unexpected IfcTester result.

## Limits

* IDS 1.0 checks one element at a time against its own attributes, properties,
  classification, material and `partOf` relations. It cannot check geometry, clearances,
  counts across elements, a comparison between two properties, or that a quantity
  matches the shape: use a clash or model checker, or a script, for those.
* A pass means "the information is present and well-formed", not "the information is
  right": a FireRating of `REI 60` on a wall that needs 120 passes a pattern facet.
* IfcTester follows the IDS test cases of buildingSMART; other certified checkers can
  differ on edge cases (case of booleans, inherited type properties). When the contract
  names a checker, the contract's checker decides.
* `--bcf` topics are not stable across rounds (see the options table).
