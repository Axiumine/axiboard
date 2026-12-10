// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// renderJsonlText: a message's text as the message viewer and the projects' hover preview show it.
// Benign text shows what it showed before it was sanitized (the snapshot was captured from the
// unsanitized output); hostile text in a transcript (agent output, a file it read) runs nothing.
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { marked } from 'marked';
import { renderJsonlText } from './text';

/** What an element holds once `html` is put in it. */
function shown(html: string): string {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el.innerHTML;
}

const BENIGN: Record<string, string> = {
  prose: 'I read the file.\nNext line (breaks: true)\n\n**bold**, _em_, `inline <code>` & "quotes"\n',
  xmlTags: 'The tag <system-reminder>keep this</system-reminder> and <br> and </div> show as text.\n',
  lists: '- one\n- two\n  - nested\n\n1. first\n2. second\n\n- [ ] todo\n- [x] done\n',
  code: '```ts\nconst a = "<b>" && 1 < 2;\n```\n\n```html\n<img src=x onerror=alert(1)>\n```\n',
  table: '| File | Lines |\n|---|---:|\n| `a.ts` | 12 |\n',
  links: '[docs](https://example.com/docs) [file](src/app.ts:12) <https://example.org> ![img](https://example.com/a.png)\n',
  headings: '# Plan\n\n## Step 1\n\n> quoted\n\n---\n',
};

describe('renderJsonlText with marked', () => {
  beforeAll(() => {
    marked.setOptions({ breaks: true, gfm: true });
    (window as unknown as { marked: typeof marked }).marked = marked;
  });
  afterAll(() => { delete (window as unknown as { marked?: typeof marked }).marked; });

  for (const [name, text] of Object.entries(BENIGN)) {
    test(`benign: ${name}`, () => {
      expect(shown(renderJsonlText(text))).toMatchSnapshot();
    });
  }

  const HOSTILE: Array<[string, string]> = [
    ['an HTML comment line passes raw HTML', '<!---->\n<img/src="x"/onerror="alert(1)">'],
    ['a comment then a tag on one line', '<!----><img/src="x"/onerror="alert(1)">'],
    ['a tag with a slash after its name', 'see <img/src=x/onerror=alert(1)> here'],
    ['a script URL in a Markdown link', '[open](javascript:alert(1))'],
    ['a script URL in an autolink-like reference', '[x][r]\n\n[r]: javascript:alert(1)'],
    ['an svg with a slash', '<svg/onload=alert(1)>'],
  ];
  for (const [name, text] of HOSTILE) {
    test(`hostile: ${name}`, () => {
      const el = document.createElement('div');
      el.innerHTML = renderJsonlText(text);
      for (const node of el.querySelectorAll('*')) {
        for (const attr of node.getAttributeNames()) expect(attr.toLowerCase().startsWith('on')).toBe(false);
        for (const attr of ['href', 'src']) expect(node.getAttribute(attr) || '').not.toMatch(/script:/i);
      }
      expect(el.querySelector('script, iframe, object, embed, style')).toBeNull();
    });
  }
});
