// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// system-note.ts — the body of a system note as markdown. GitLab used to write "changed title from **a** to **b**";
// GitLab 19 sends the same note as HTML (`<p>changed title from <code class="idiff"><span …>a</span></code> to …</p>`),
// with the changed letters marked. The views read the markdown, so the HTML is turned back into it.

/** The text of some HTML: every tag taken out, with a loop and not a pattern, so that no input can make it slow. */
function stripTags(html: string): string {
  let out = '';
  let at = 0;
  for (;;) {
    const open = html.indexOf('<', at);
    const close = open < 0 ? -1 : html.indexOf('>', open);
    if (close < 0) return out + html.slice(at);
    out += html.slice(at, open);
    at = close + 1;
  }
}

/** Each `<code>…</code>` as `**…**`: GitLab's old markup for the two titles of a rename. */
function boldCode(html: string): string {
  let out = '';
  let rest = html;
  for (;;) {
    const open = rest.indexOf('<code');
    const tagEnd = open < 0 ? -1 : rest.indexOf('>', open);
    const close = tagEnd < 0 ? -1 : rest.indexOf('</code>', tagEnd);
    if (close < 0) return out + rest;
    out += `${rest.slice(0, open)}**${stripTags(rest.slice(tagEnd + 1, close))}**`;
    rest = rest.slice(close + '</code>'.length);
  }
}

/** The entities GitLab writes; `&amp;` last, so that "&amp;lt;" stays "&lt;". */
const decode = (text: string): string => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&#x27;', "'").replaceAll('&amp;', '&');

/** The note's words as markdown: a note that is not HTML is returned as it is. */
export function markdownOf(body: string): string {
  if (!/<\/?[a-z][^>]*>/i.test(body)) return body;
  return decode(stripTags(boldCode(body))).trim();
}
