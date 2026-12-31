// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prMarkInHtml marks the HTML before it is put in the page the way prMarkIn marks the page: the same DOM.
import '../../../../testing/pull-requests-page-setup';
import { expect, test } from 'vitest';
import { prParseSearch } from './search';
import { prMarkInHtml } from './search-mark-html';
import { prMarkIn } from '../../../../testing/pull-requests-mark-dom';
import { setInnerHtml } from '../../../../testing/test-dom';

const MARKUP = [
  '<p>Login and <b>logout</b> &amp; LOGIN</p>',
  '<p>Already <mark class="pr-hit">login</mark> marked, login again</p>',
  '<textarea>login</textarea><input value="login"><script>login()</script><style>.login{}</style><p>login</p>',
  '<pre><code>function login() {}</code></pre><p>nothing here</p>',
  '<p>a&nbsp;login&nbsp;b &lt;login&gt; <a href="https://x.test/?a=1&amp;b=login>2" title="login">login&#39;s</a></p><!-- login -->',
  '<ul><li>login<ul><li><mark>login</mark> <mark class="pr-hit">x <b>login</b></mark> login</li></ul></li></ul>',
  '<p>&copy; login &copy;login&copy; LOGIN &zzunknown; login&zzunknown;login &#169; &#xA9;login &#0; &#99999999; login</p>',
  '<p>wait&hellip; login&hellip;and&nbsp;login&mdash;login &amp;login&amp; &lt;login&gt;</p>',
  '',
];

for (const query of ['login', 'log login', '*.sql', '', '<b>', 'amp']) {
  MARKUP.forEach((html, i) => {
    test(`marks ${JSON.stringify(query)} in markup ${i} as prMarkIn does`, () => {
      const search = prParseSearch(query);
      const viaDom = document.createElement('div');
      setInnerHtml(viaDom, html);
      prMarkIn(viaDom, search);
      const viaString = document.createElement('div');
      setInnerHtml(viaString, prMarkInHtml(html, search));
      expect(viaString.innerHTML).toBe(viaDom.innerHTML);
    });
  });
}

test('an entity named as a member of every object is one that is not known', () => {
  const marked = '<mark class="pr-hit">login</mark>';
  expect(prMarkInHtml('&constructor;login &toString; login', prParseSearch('login'))).toBe(`&constructor;${marked} &toString; ${marked}`);
  expect(prMarkInHtml('&constructor;', prParseSearch('function'))).toBe('&constructor;');
});

test('a "<" that opens no tag, and a tag or a comment that never ends, are text', () => {
  const search = prParseSearch('login');
  const marked = '<mark class="pr-hit">login</mark>';
  expect(prMarkInHtml('a < login', search)).toBe(`a < ${marked}`);
  expect(prMarkInHtml('<b login', search)).toBe(`<b ${marked}`);
  expect(prMarkInHtml('<!-- login', search)).toBe(`<!-- ${marked}`);
});
