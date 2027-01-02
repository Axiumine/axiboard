// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading an Office file (a zip of XML parts) for the check of losses: its parts, and the elements of one.
import { unzipSync } from 'fflate';
import { SaxesParser } from 'saxes';

export interface XmlElement {
  /** `{namespace}local`. */
  name: string;
  local: string;
  /** Sorted `name=value`, without the declarations of namespaces. */
  attributes: string[];
  /** The text of an element with no element inside. */
  text: string;
}

export const partsOf = (bytes: Uint8Array): ReadonlyMap<string, Uint8Array> => new Map(Object.entries(unzipSync(bytes)).filter(([name]) => !name.endsWith('/')));

export const isXmlPart = (name: string): boolean => /\.(?:xml|rels)$/i.test(name);

const XMLNS = 'http://www.w3.org/2000/xmlns/';

/** The elements of a part, in the order they open. Throws on XML that is not well formed. */
export function elementsOf(bytes: Uint8Array): XmlElement[] {
  const parser = new SaxesParser({ xmlns: true });
  const elements: XmlElement[] = [];
  const open: { element: XmlElement; text: string; leaf: boolean }[] = [];
  parser.on('opentag', (tag) => {
    const parent = open.at(-1);
    if (parent) parent.leaf = false;
    const attributes = Object.values(tag.attributes)
      .filter((attribute) => attribute.uri !== XMLNS)
      .map((attribute) => `{${attribute.uri}}${attribute.local}=${attribute.value}`);
    const element = { name: `{${tag.uri}}${tag.local}`, local: tag.local, attributes: attributes.toSorted((a, b) => a.localeCompare(b)), text: '' };
    elements.push(element);
    open.push({ element, text: '', leaf: true });
  });
  const addText = (text: string): void => {
    const current = open.at(-1);
    if (current) current.text += text;
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('closetag', () => {
    const closed = open.pop();
    if (closed?.leaf) closed.element.text = closed.text;
  });
  parser.write(new TextDecoder().decode(bytes)).close();
  return elements;
}
