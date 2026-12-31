// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Markdown preview's HTML (viewer-panel.ts and viewer-toolbar.tsx): marked's output for
// the file, as the preview's DOM holds it. Benign Markdown shows what it showed before it was
// sanitized (the snapshot was captured from marked's output put in the page unsanitized);
// hostile Markdown runs nothing.
import { describe, expect, test } from 'vitest';
import { marked } from 'marked';
import { setInnerHtml } from '../../../testing/test-dom';
import { sanitizeMarkdownHtml } from './markdown-html';

marked.setOptions({ breaks: true, gfm: true });

/** What the preview's element holds once `html` is put in it. */
function shown(html: string): string {
  return setInnerHtml(document.createElement('div'), html).innerHTML;
}

/** The preview's HTML for `md`. */
const preview = (md: string): string => sanitizeMarkdownHtml(marked.parse(md, { async: false }));

const BENIGN: Record<string, string> = {
  headings: '# Title\n\n## Second *level*\n\n### Third `code`\n\n###### Sixth\n\nSetext\n===\n',
  paragraphs: 'One line\nwith a break (breaks: true)\n\n**bold**, _em_, ~~gone~~, `inline <code>` & "quotes" \'single\'\n',
  lists: '- one\n- two\n  - nested\n    1. deep\n    2. deeper\n- three\n\n1. first\n2. second\n\n5. starts at five\n',
  taskList: '- [ ] todo\n- [x] done\n  - [ ] nested todo\n',
  table: '| Left | Center | Right |\n|:-----|:------:|------:|\n| a | **b** | `c` |\n| d \\| pipe | e | f |\n',
  fencedCode: '```js\nconst a = "<b>" && 1 < 2;\nconsole.log(a);\n```\n\n```\nplain block\n```\n\n    indented code\n',
  links: '[web](https://example.com "Title") [relative](docs/guide.md) [line](src/app.ts:12) [anchor](#title) [mail](mailto:a@example.com) <https://example.org/auto> [file](file:///tmp/notes.md)\n',
  images: '![alt](https://example.com/a.png "Img") ![rel](images/b.png) ![file](file:///tmp/c.png) ![data](data:image/png;base64,iVBORw0KGgo=)\n',
  blockquote: '> quoted\n> > nested\n\n---\n\n***\n',
  details: '<details>\n<summary>More</summary>\n\nHidden **text**\n\n</details>\n',
  rawSafeHtml:
    'Press <kbd>Ctrl</kbd>+<kbd>C</kbd><br>x<sup>2</sup> H<sub>2</sub>O <mark>hi</mark> <abbr title="Hyper">HTML</abbr>\n\n<div align="center"><img src="logo.png" width="64" height="64" alt="logo"></div>\n\n<a name="top"></a><span id="here" class="note" style="color: red">styled</span>\n\n<p align="right">right</p>\n\n<table><tr><th colspan="2">h</th></tr><tr><td>1</td><td>2</td></tr></table>\n',
  entities: 'Tom &amp; Jerry &copy; &lt;tag&gt; 5 > 3 < 4\n',
  footnoteLike: 'Text[^1]\n\n[^1]: Note\n',
  emptyAndSpaces: '\n\n   \n',
};

describe('benign Markdown: the preview shows what it showed before', () => {
  for (const [name, md] of Object.entries(BENIGN)) {
    test(name, () => {
      expect(shown(preview(md))).toMatchSnapshot();
    });
  }
});

/** The hostile inputs, each with what must not be left of it. */
const HOSTILE: Array<[string, string, RegExp]> = [
  ['img onerror', '<img src=x onerror=alert(1)>', /onerror/i],
  ['script tag', 'a <script>alert(1)</script> b', /<script/i],
  ['script in Markdown link', '[x](javascript:alert(1))', /javascript:/i],
  ['javascript: href', '<a href="javascript:alert(1)">x</a>', /javascript:/i],
  ['obfuscated javascript: href', '<a href="java\tscript:alert(1)">x</a> <a href=" JaVaScRiPt:alert(1)">y</a>', /script:/i],
  ['vbscript: href', '<a href="vbscript:msgbox(1)">x</a>', /vbscript/i],
  ['data: href', '<a href="data:text/html,<script>alert(1)</script>">x</a>', /data:/i],
  ['iframe', '<iframe src="https://example.com"></iframe>', /<iframe/i],
  ['iframe srcdoc', '<iframe srcdoc="<script>alert(1)</script>"></iframe>', /iframe|srcdoc/i],
  ['object and embed', '<object data="x.swf"></object><embed src="x.swf">', /<object|<embed/i],
  ['svg onload', '<svg onload=alert(1)><circle r="1"/></svg>', /onload/i],
  ['svg script', '<svg><script>alert(1)</script></svg>', /<script/i],
  ['svg animate href', '<svg><a><animate attributeName="href" values="javascript:alert(1)"/><text y="9">x</text></a></svg>', /javascript:/i],
  ['style @import', '<style>@import url("https://example.com/x.css"); body{display:none}</style>', /<style|@import/i],
  ['event handler on details', '<details open ontoggle=alert(1)><summary>s</summary></details>', /ontoggle/i],
  ['form', '<form action="https://example.com"><button>go</button></form>', /<form|action=/i],
  ['meta refresh', '<meta http-equiv="refresh" content="0;url=https://example.com">', /<meta/i],
  ['base', '<base href="https://example.com/">', /<base/i],
  ['link stylesheet', '<link rel="stylesheet" href="https://example.com/x.css">', /<link/i],
  ['math mXSS', '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>', /onerror/i],
  ['noscript mXSS', '<noscript><p title="</noscript><img src=x onerror=alert(1)>">', /onerror/i],
];

describe('hostile Markdown: nothing of it runs', () => {
  for (const [name, md, left] of HOSTILE) {
    test(name, () => {
      const html = preview(md);
      expect(html).not.toMatch(left);
      const el = setInnerHtml(document.createElement('div'), html);
      for (const node of el.querySelectorAll('*')) {
        for (const attr of node.getAttributeNames()) expect(attr.toLowerCase().startsWith('on')).toBe(false);
      }
      expect(el.querySelector('script, iframe, object, embed, style, form, meta, base, link')).toBeNull();
    });
  }

  test('the text around a dropped tag stays', () => {
    expect(shown(preview('Before <img src=x onerror=alert(1)> after'))).toBe('<p>Before <img src="x"> after</p>\n');
  });
});
