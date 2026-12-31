#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""
xlsx_shift_rows.py — Make room for new rows in one sheet of an unpacked xlsx.

Usage:
    # Insert 2 rows at row 5 of the sheet "Budget" (rows 5+ shift down by 2)
    python3 scripts/xlsx_shift_rows.py <work_dir> insert 5 2 --sheet Budget

Without --sheet the first sheet of the workbook is used.

What it updates:
  - in that sheet: row and cell addresses, dimension, merged cells,
    conditional formatting, data validation, autofilter, hyperlinks
  - formulas that point to that sheet (in it without a sheet name, elsewhere
    with its name), defined names and chart series
  - that sheet's tables and pivot table positions, and the pivot cache sources
    that read from it
Shared formulas that the insertion touches are written out cell by cell.

Not updated, check by hand: structured references (Table[@Column]), whole-row
ranges (5:10), 3D references (Jan:Dec!B5), comments, drawing anchors, rules kept in
extension lists (x14 data validation, conditional formats, sparklines) and
external links.

There is no delete: clear the cells instead, or ask the user.
Run on the UNPACKED directory, then repack with scripts/xlsx_pack.py and check
with scripts/formula_check.py.
"""

import sys
import os
import re
import argparse
import html
import xml.etree.ElementTree as ET

sys.dont_write_bytecode = True  # the skill folder stays untouched
from xlsx_xml import write_tree as _write_tree

NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

# A text in quotes, a cell or range with its optional sheet, or a sheet name alone
_REFERENCE = re.compile(
    r'"(?:[^"]|"")*"'
    r"|(?<![\w.$'!\]])"
    r"(?:(?P<sheet>'(?:[^']|'')*'|[^\W\d][\w.]*)!)?"
    r"(?P<a>\$?[A-Z]{1,3}\$?\d+)(?::(?P<b>\$?[A-Z]{1,3}\$?\d+))?"
    r"(?![\w(!'])"
    r"|'(?:[^']|'')*'"
)


def _tag(local: str) -> str:
    return f"{{{NS_MAIN}}}{local}"


def shift_formula(text: str, at: int, delta: int, target: str, own: bool) -> str:
    """
    Shift by `delta` the rows >= `at` of the references that point to sheet
    `target`. `own` says whether the text belongs to that sheet, where a
    reference with no sheet name points to it.
    """
    def cell(ref: str) -> str:
        m = re.fullmatch(r"(\$?[A-Z]+\$?)(\d+)", ref)
        row = int(m.group(2))
        return f"{m.group(1)}{row + delta if row >= at else row}"

    def replacer(m: re.Match) -> str:
        if not m.group("a"):
            return m.group(0)
        sheet = m.group("sheet")
        if sheet is None:
            applies = own
        else:
            name = sheet[1:-1].replace("''", "'") if sheet[0] == "'" else sheet
            applies = name.lower() == target.lower()
        if not applies:
            return m.group(0)
        prefix = f"{sheet}!" if sheet else ""
        end = f":{cell(m.group('b'))}" if m.group("b") else ""
        return f"{prefix}{cell(m.group('a'))}{end}"

    return _REFERENCE.sub(replacer, text)


_CELL = re.compile(r"(\$?)([A-Z]{1,3})(\$?)(\d+)")
_WHOLE_RANGE = re.compile(
    r"(?<![\w$])\$?[A-Z]{1,3}:\$?[A-Z]{1,3}(?![\w$(!])|(?<![\w$.:])\$?\d+:\$?\d+")


def _cell_position(ref: str) -> tuple[int, int]:
    m = _CELL.fullmatch(ref)
    col = 0
    for c in m.group(2):
        col = col * 26 + ord(c) - 64
    return int(m.group(4)), col


def _copy_formula(text: str, down: int, right: int) -> str:
    """The formula as it reads `down` rows and `right` columns from its cell."""
    def move(ref: str) -> str:
        col_fixed, _, row_fixed, row = _CELL.fullmatch(ref).groups()
        r, col = _cell_position(ref)
        col += 0 if col_fixed else right
        letters = ""
        while col > 0:
            col, rest = divmod(col - 1, 26)
            letters = chr(65 + rest) + letters
        return f"{col_fixed}{letters}{row_fixed}{r if row_fixed else int(row) + down}"

    def replacer(m: re.Match) -> str:
        if not m.group("a"):
            return m.group(0)
        prefix = f"{m.group('sheet')}!" if m.group("sheet") else ""
        end = f":{move(m.group('b'))}" if m.group("b") else ""
        return f"{prefix}{move(m.group('a'))}{end}"

    return _REFERENCE.sub(replacer, text)


def expand_shared(root, at: int, delta: int, target: str, own: bool) -> int:
    """
    Write out in full the shared formulas the insertion touches. Their other
    cells hold no text, so shifting only the first one would leave them wrong.
    """
    groups: dict[str, list] = {}
    for cell in root.iter(_tag("c")):
        f = cell.find(_tag("f"))
        if f is not None and f.get("t") == "shared" and cell.get("r"):
            groups.setdefault(f.get("si"), []).append((cell.get("r"), f))
    changes = 0
    for members in groups.values():
        master = next(((r, f) for r, f in members if f.text), None)
        if master is None:
            continue
        text = master[1].text
        row0, col0 = _cell_position(master[0])
        full = []
        for ref, f in members:
            row, col = _cell_position(ref)
            full.append((f, _copy_formula(text, row - row0, col - col0)))
        if all(shift_formula(t, at, delta, target, own) == t for _, t in full) and not (
                own and any(_cell_position(r)[0] >= at for r, _ in members)):
            continue
        if _WHOLE_RANGE.search(re.sub(r'"(?:[^"]|"")*"', '""', text)):
            print(f"  WARNING: check by hand the shared formula at {master[0]}: {text}")
            continue
        for f, formula in full:
            f.text = formula
            for name in ("t", "si", "ref"):
                f.attrib.pop(name, None)
            changes += 1
    return changes


def process_worksheet(path: str, at: int, delta: int, target: str, own: bool) -> int:
    """Update references in a worksheet XML. Returns change count."""
    tree = ET.parse(path)
    root = tree.getroot()
    changes = expand_shared(root, at, delta, target, own)

    def shift_attr(el, name):
        nonlocal changes
        old = el.get(name)
        if old:
            new = " ".join(shift_formula(p, at, delta, target, own) for p in old.split())
            if new != old:
                el.set(name, new)
                changes += 1

    for el in root.iter():
        if el.tag in (_tag("f"), _tag("formula"), _tag("formula1"), _tag("formula2")) and el.text:
            new = shift_formula(el.text, at, delta, target, own)
            if new != el.text:
                el.text = new
                changes += 1
        if not own:
            continue
        if el.tag == _tag("row") and int(el.get("r", "0")) >= at:
            el.set("r", str(int(el.get("r")) + delta))
            changes += 1
        elif el.tag == _tag("c"):
            shift_attr(el, "r")
        elif el.tag in (_tag("dimension"), _tag("mergeCell"), _tag("autoFilter"),
                        _tag("hyperlink"), _tag("f")):
            shift_attr(el, "ref")
        elif el.tag in (_tag("conditionalFormatting"), _tag("dataValidation")):
            shift_attr(el, "sqref")

    if changes:
        _write_tree(tree, path)
    return changes


def process_chart(path: str, at: int, delta: int, target: str) -> int:
    """Update the data ranges of a chart that reads from the target sheet."""
    with open(path, "r", encoding="utf-8") as fh:
        content = fh.read()

    def replace_f(m: re.Match) -> str:
        old = html.unescape(m.group(2))
        new = shift_formula(old, at, delta, target, False)
        if new == old:
            return m.group(0)
        return f"{m.group(1)}{html.escape(new, quote=False)}{m.group(3)}"

    new_content = re.sub(r"(<(?:[^:>]+:)?f>)([^<]+)(</(?:[^:>]+:)?f>)", replace_f, content)
    if new_content == content:
        return 0
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new_content)
    return 1


def process_refs(path: str, at: int, delta: int, target: str, wanted) -> int:
    """Shift the `ref` of the elements of a table or pivot cache that `wanted` picks."""
    tree = ET.parse(path)
    changes = 0
    for el in tree.getroot().iter():
        old = el.get("ref")
        if old and wanted(el):
            new = shift_formula(old, at, delta, target, True)
            if new != old:
                el.set("ref", new)
                changes += 1
    if changes:
        _write_tree(tree, path)
    return changes


def process_defined_names(path: str, at: int, delta: int, target: str) -> int:
    tree = ET.parse(path)
    changes = 0
    for el in tree.getroot().iter(_tag("definedName")):
        if el.text:
            new = shift_formula(el.text, at, delta, target, False)
            if new != el.text:
                el.text = new
                changes += 1
    if changes:
        _write_tree(tree, path)
    return changes


def sheet_files(work_dir: str) -> dict[str, str]:
    """Return {sheet name: worksheet path}, in workbook order."""
    rels = ET.parse(os.path.join(work_dir, "xl", "_rels", "workbook.xml.rels")).getroot()
    targets = {r.get("Id"): r.get("Target", "").lstrip("/").removeprefix("xl/") for r in rels}
    workbook = ET.parse(os.path.join(work_dir, "xl", "workbook.xml")).getroot()
    return {
        s.get("name"): os.path.join(work_dir, "xl", targets[s.get(f"{{{NS_REL}}}id")])
        for s in workbook.iter(_tag("sheet"))
    }


def table_files(ws_path: str, kind: str = "tables") -> list[str]:
    """Parts of one kind (tables, pivotTables) that belong to a worksheet."""
    folder, name = os.path.split(ws_path)
    rels = os.path.join(folder, "_rels", name + ".rels")
    if not os.path.isfile(rels):
        return []
    found = []
    for rel in ET.parse(rels).getroot():
        target = rel.get("Target", "")
        if f"{kind}/" in target:
            found.append(os.path.join(os.path.dirname(folder), kind, os.path.basename(target)))
    return found


def main() -> None:
    parser = argparse.ArgumentParser(description="Insert empty rows in one sheet")
    parser.add_argument("work_dir", help="Unpacked xlsx working directory")
    parser.add_argument("operation", choices=["insert"])
    parser.add_argument("at", type=int, help="First row that moves down")
    parser.add_argument("count", type=int, help="Number of rows")
    parser.add_argument("--sheet", default=None, help="Sheet name (default: first)")
    args = parser.parse_args()
    if args.at < 1 or args.count < 1:
        parser.error("row and count must be 1 or more")
    if not os.path.isdir(args.work_dir):
        print(f"ERROR: Directory not found: {args.work_dir}")
        sys.exit(1)

    sheets = sheet_files(args.work_dir)
    target = args.sheet or next(iter(sheets))
    if target not in sheets:
        print(f"ERROR: Sheet not found: {target}")
        sys.exit(1)
    at, delta = args.at, args.count
    print(f"Inserting {delta} row(s) at row {at} of sheet '{target}'")

    total = 0

    def report(changes: int, path: str) -> None:
        nonlocal total
        if changes:
            print(f"  Updated {changes:3d} references in {os.path.relpath(path, args.work_dir)}")
            total += changes

    for name, path in sheets.items():
        if os.path.isfile(path):
            report(process_worksheet(path, at, delta, target, name == target), path)

    workbook = os.path.join(args.work_dir, "xl", "workbook.xml")
    report(process_defined_names(workbook, at, delta, target), workbook)

    charts = os.path.join(args.work_dir, "xl", "charts")
    if os.path.isdir(charts):
        for fname in sorted(os.listdir(charts)):
            if fname.endswith(".xml"):
                path = os.path.join(charts, fname)
                report(process_chart(path, at, delta, target), path)

    for path in table_files(sheets[target]):
        report(process_refs(path, at, delta, target, lambda el: True), path)

    for path in table_files(sheets[target], "pivotTables"):
        report(process_refs(path, at, delta, target,
                            lambda el: el.tag == _tag("location")), path)

    caches = os.path.join(args.work_dir, "xl", "pivotCache")
    if os.path.isdir(caches):
        for fname in sorted(os.listdir(caches)):
            if "Definition" in fname and fname.endswith(".xml"):
                path = os.path.join(caches, fname)
                report(process_refs(path, at, delta, target,
                                    lambda el: el.get("sheet") == target), path)

    print(f"Total changes: {total}")
    print(f"Next: python3 scripts/xlsx_pack.py {args.work_dir} output.xlsx")


if __name__ == "__main__":
    main()
