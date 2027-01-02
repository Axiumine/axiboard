// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's search (search.ts): the cases of marking text and HTML its golden and mark tests do not reach.
import '../../../../testing/pull-requests-page-setup';
import { describe, expect, test } from 'vitest';
import { prGroupedPrompt, prMarkPieces, prParseSearch, prRepoRef } from './search';
import { prMarkInHtml } from './search-mark-html';

const mark = (html: string, query = 'a'): string => prMarkInHtml(html, prParseSearch(query));

describe('marked pieces of a text', () => {
  test('a whole text is marked when a pattern found it, but an empty one has no piece', () => {
    const search = prParseSearch('x');
    expect(prMarkPieces('file.txt', search, { whole: true })).toEqual([{ text: 'file.txt', hit: true }]);
    expect(prMarkPieces('', search, { whole: true })).toEqual([]);
    expect(prMarkPieces(null, search, { whole: true })).toEqual([]);
    expect(prMarkPieces('an x here', search)).toEqual([
      { text: 'an ', hit: false },
      { text: 'x', hit: true },
      { text: ' here', hit: false },
    ]);
  });
});

describe('entities in marked HTML', () => {
  test('a number in decimal or hex, in either case of the x, is the character it stands for', () => {
    expect(mark('&#97;', 'a')).toContain('<mark class="pr-hit">');
    expect(mark('&#x61;', 'a')).toContain('<mark class="pr-hit">');
    expect(mark('&#X61;', 'a')).toContain('<mark class="pr-hit">');
  });

  test('a number that is not a character, a surrogate, or beyond Unicode, stands for nothing that can match', () => {
    for (const entity of ['&#0;', '&#xD800;', '&#xDFFF;', '&#x110000;', '&#99999999;']) {
      expect(mark(`${entity}a`, 'a').replace(entity, '')).toContain('<mark class="pr-hit">a</mark>');
      expect(mark(entity, 'a')).toBe(entity);
    }
  });

  test('a named entity, in any case, or one it does not know', () => {
    expect(mark('&amp;', '&')).toContain('<mark class="pr-hit">&amp;</mark>');
    expect(mark('&AMP;', '&')).toContain('<mark class="pr-hit">&AMP;</mark>');
    expect(mark('&nosuchentity;', 'a')).toBe('&nosuchentity;');
  });
});

describe('content that is not markup', () => {
  test('a textarea, a script or a style is copied as it is up to its closing tag', () => {
    expect(mark('<textarea>a</textarea>a')).toBe('<textarea>a</textarea><mark class="pr-hit">a</mark>');
    expect(mark('<script>a()</script> a')).toBe('<script>a()</script> <mark class="pr-hit">a</mark>');
    expect(mark('<style>.a{}</STYLE >a')).toBe('<style>.a{}</STYLE ><mark class="pr-hit">a</mark>');
  });

  test('one that is never closed is copied to the end', () => {
    expect(mark('a<textarea>a a')).toBe('<mark class="pr-hit">a</mark><textarea>a a');
    expect(mark('a<script>a')).toBe('<mark class="pr-hit">a</mark><script>a');
  });
});

describe('the repository in a prompt', () => {
  test('github.com repositories are the bare name, others carry their host', () => {
    expect(prRepoRef({ nameWithOwner: 'acme/widgets', url: 'https://github.com/acme/widgets' })).toBe('acme/widgets');
    expect(prRepoRef({ nameWithOwner: 'team/app', url: 'https://git.example.com/team/app' })).toBe('git.example.com/team/app');
  });

  test('a repository with no address, a bad one, or one with no host is a github.com one', () => {
    expect(prRepoRef({ nameWithOwner: 'acme/widgets' })).toBe('acme/widgets');
    expect(prRepoRef({ nameWithOwner: 'acme/widgets', url: 'not a url' })).toBe('acme/widgets');
    expect(prRepoRef({ nameWithOwner: 'acme/widgets', url: 'file:///acme/widgets' })).toBe('acme/widgets');
    expect(prRepoRef(null)).toBe('');
    expect(prRepoRef(undefined)).toBe('');
  });
});

// The terminal asks about the requests of several repositories at once; the search it shares is measured here.
describe('the prompt of several repositories', () => {
  test('names each repository with its requests, and leaves out one with none', () => {
    const text = prGroupedPrompt('numbers', [
      { repo: { nameWithOwner: 'o/a' }, prs: [{ number: 1 }] },
      { repo: undefined, prs: [] },
      { repo: { nameWithOwner: 'o/b' }, prs: [{ number: 2 }] },
    ]);
    expect(text).toMatch(/this pull request in o\/a on GitHub: #1\./);
    expect(text).toMatch(/in o\/b on GitHub: #2\./);
  });
});
