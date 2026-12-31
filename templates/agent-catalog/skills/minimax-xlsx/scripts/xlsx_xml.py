#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Write an edited XML part back without losing its namespace declarations.

ElementTree renames prefixes it does not know and drops declarations used only
inside attribute values (mc:Ignorable="x14ac xr"); Excel then calls the file
corrupted. Imported by the helper scripts, not run by itself.
"""
import re
import xml.etree.ElementTree as ET


def write_tree(tree: ET.ElementTree, path: str) -> None:
    """Write `tree` over the existing file `path`, keeping its namespaces."""
    declared = []
    for _, pair in ET.iterparse(path, events=("start-ns",)):
        if pair not in declared:
            declared.append(pair)
    for prefix, uri in reversed(declared):  # the outermost declaration wins
        try:
            ET.register_namespace(prefix, uri)
        except ValueError:
            pass  # reserved prefix such as ns0
    tree.write(path, encoding="UTF-8", xml_declaration=True)
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    root_tag = re.search(r"<[A-Za-z_][^>]*>", text)
    missing = "".join(
        f' xmlns:{prefix}="{uri}"'
        for prefix, uri in dict(reversed(declared)).items()
        if prefix and f"xmlns:{prefix}=" not in root_tag.group(0)
    )
    if missing:
        cut = root_tag.end() - (2 if root_tag.group(0).endswith("/>") else 1)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text[:cut] + missing + text[cut:])
