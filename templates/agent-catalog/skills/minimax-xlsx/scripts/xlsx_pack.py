#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""
xlsx_pack.py — Pack a working directory back into a valid xlsx file.

Usage:
    python3 xlsx_pack.py <source_dir> <output.xlsx>

Requirements:
    - source_dir must contain [Content_Types].xml at its root
    - All XML files are re-validated for well-formedness before packing

The resulting xlsx is a valid ZIP archive with correct OOXML structure.
"""

import sys
import os
import re
import zipfile
import xml.etree.ElementTree as ET


# Written when the folder has none (the minimal template ships without it)
ROOT_RELS = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
    'relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>\n'
)


def _for_excel(arcname: str, data: bytes) -> bytes:
    """Fix what an edit leaves stale, in the archive only (the folder is untouched).

    The calculation chain lists the formula cells by address: after rows move or a
    formula goes, Excel reports a damaged file. Excel rebuilds it when absent.
    Cached results may be stale too, so ask for a full recalculation on opening.
    """
    if arcname == "[Content_Types].xml":
        return re.sub(rb'<Override\b[^>]*calcChain\.xml[^>]*/>', b"", data)
    if arcname == "xl/_rels/workbook.xml.rels":
        return re.sub(rb'<Relationship\b[^>]*calcChain\.xml[^>]*/>', b"", data)
    if arcname == "xl/workbook.xml":
        def full_load(m):
            attrs = re.sub(rb'\s+fullCalcOnLoad="[^"]*"', b"", m.group(2))
            return m.group(1) + b' fullCalcOnLoad="1"' + attrs + m.group(3)
        return re.sub(rb'(<(?:\w+:)?calcPr)\b([^>]*?)(/?>)', full_load, data, count=1)
    return data


def validate_xml_files(source_dir: str) -> list[str]:
    """Return list of XML files that fail to parse."""
    bad = []
    for dirpath, _, filenames in os.walk(source_dir):
        for fname in filenames:
            if fname.endswith(".xml") or fname.endswith(".rels"):
                fpath = os.path.join(dirpath, fname)
                try:
                    ET.parse(fpath)
                except ET.ParseError as e:
                    rel = os.path.relpath(fpath, source_dir)
                    bad.append(f"{rel}: {e}")
    return bad


def pack(source_dir: str, xlsx_path: str) -> None:
    if not os.path.isdir(source_dir):
        print(f"ERROR: Directory not found: {source_dir}", file=sys.stderr)
        sys.exit(1)

    content_types = os.path.join(source_dir, "[Content_Types].xml")
    if not os.path.isfile(content_types):
        print(
            f"ERROR: Missing [Content_Types].xml in {source_dir}\n"
            "  This file is required at the root of every valid xlsx package.",
            file=sys.stderr,
        )
        sys.exit(1)

    # Validate XML well-formedness before packing
    print("Validating XML files...")
    bad_files = validate_xml_files(source_dir)
    if bad_files:
        print("ERROR: The following files have XML parse errors:", file=sys.stderr)
        for b in bad_files:
            print(f"  {b}", file=sys.stderr)
        print(
            "\nFix all XML errors before packing. "
            "A malformed xlsx cannot be opened by Excel or LibreOffice.",
            file=sys.stderr,
        )
        sys.exit(1)

    print("✓ All XML files are well-formed")

    # Count files to pack
    file_count = sum(len(files) for _, _, files in os.walk(source_dir))

    with zipfile.ZipFile(xlsx_path, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for dirpath, _, filenames in os.walk(source_dir):
            for fname in filenames:
                fpath = os.path.join(dirpath, fname)
                arcname = os.path.relpath(fpath, source_dir).replace(os.sep, "/")
                if arcname == "xl/calcChain.xml":
                    file_count -= 1
                    continue
                with open(fpath, "rb") as fh:
                    z.writestr(arcname, _for_excel(arcname, fh.read()))
        if not os.path.isfile(os.path.join(source_dir, "_rels", ".rels")):
            z.writestr("_rels/.rels", ROOT_RELS)
            file_count += 1

    size = os.path.getsize(xlsx_path)
    print(f"Packed {file_count} files → '{xlsx_path}' ({size:,} bytes)")
    print("\nNext step: run formula_check.py to validate formulas:")
    print(f"  python3 scripts/formula_check.py {xlsx_path}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print("Usage: xlsx_pack.py <source_dir> <output.xlsx>")
        sys.exit(1)
    pack(sys.argv[1], sys.argv[2])
