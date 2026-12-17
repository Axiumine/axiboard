// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A "program status" record (OSC 7501), as OpenCode and Claude Code send it to a terminal that says it reads them:
//
//   ESC ] 7501 ; state=blocked:app=claude-code:kind=question:msg=<base64> ESC \
//
// The text fields (title, msg) are base64 UTF-8. What a state means is each harness's business.

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** The fields of one record (what follows "7501;"); none for the CLI's own question whether the terminal reads them ('?'). */
function statusFields(payload: unknown): Record<string, string | undefined> {
  const fields: Record<string, string | undefined> = {};
  for (const pair of (typeof payload === 'string' ? payload : '').split(':')) {
    const eq = pair.indexOf('=');
    if (eq > 0) fields[pair.slice(0, eq)] = pair.slice(eq + 1);
  }
  return fields;
}

/** A text field, or null when it is not whole (a long record can be cut). */
function decodeField(value: string | undefined): string | null {
  if (!value || value.length % 4 !== 0 || !BASE64_RE.test(value)) return null;
  const text = Buffer.from(value, 'base64').toString('utf8');
  return text && !text.includes('\uFFFD') ? text : null;
}

export { statusFields, decodeField };
