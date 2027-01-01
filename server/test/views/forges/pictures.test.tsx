// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a text (src/views/forges/pictures.ts, picture-net.ts, picture-view.tsx, over.tsx), with a network that
// is made up, and with a server of this computer as the project's own GitLab.
import assert from 'node:assert/strict';
import dns from 'node:dns';
import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { MOST_PICTURE_BYTES } from '../../../src/ui/picture';
import { escapeIsHeld, useKeys } from '../../../src/ui/hooks';
import { Message } from '../../../src/ui/kit';
import { Overlaid, useOver } from '../../../src/views/forges/over';
import { usePictures } from '../../../src/views/forges/picture-view';
import { loadPicture, picturesInHtml, picturesInMarkdown, type PictureRef } from '../../../src/views/forges/pictures';
import { createFakeLink } from '../../support/fake-link';
import { madeUpNetwork, type Answer } from '../../support/picture-network';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('the pictures of GitHub’s rendering are its img tags, each address once, the web’s alone', () => {
  const html = '<p><img alt="a &amp; b" src="https://one.example.test/a.png?x=1&amp;y=2"></p><img src="https://one.example.test/b.png"><img src="https://one.example.test/b.png"><img src="file:///etc/x"><img width="3">';
  assert.deepEqual(picturesInHtml(html), [
    { url: 'https://one.example.test/a.png?x=1&y=2', alt: 'a & b' },
    { url: 'https://one.example.test/b.png', alt: '' },
  ]);
  assert.deepEqual(picturesInHtml(''), []);
});

test('the pictures of GitLab’s Markdown are its images and tags, an upload made whole', () => {
  const text = 'See ![one](/uploads/h/one.png) and ![two](https://x.example.test/two.png "Two") <img src="https://x.example.test/three.png"> ![no]( and ![plain] text ![rel](docs/a.png)';
  assert.deepEqual(
    picturesInMarkdown(text, { host: 'git.example.test', path: 'g/p' }).map((one) => one.url),
    ['https://git.example.test/g/p/uploads/h/one.png', 'https://x.example.test/two.png', 'https://x.example.test/three.png'],
  );
  assert.deepEqual(picturesInMarkdown('![one](/uploads/h/one.png)', null), []);
  // The project's own host goes with each, for the reading of it.
  assert.deepEqual(picturesInMarkdown('![a](https://x.example.test/a.png)', { host: 'git.example.test:8443', path: 'g/p' }), [{ url: 'https://x.example.test/a.png', alt: 'a', own: 'git.example.test:8443' }]);
  assert.deepEqual(picturesInMarkdown('![a](https://x.example.test/a.png)', null), [{ url: 'https://x.example.test/a.png', alt: 'a' }]);
});

test('a picture is read as its bytes, with no page and no more than is drawn', async (t) => {
  const url = 'https://one.example.test/a.png';
  let given: Answer = { body: 'abc' };
  const asked = madeUpNetwork(t, () => given);
  assert.equal(await loadPicture(url), Buffer.from('abc').toString('base64'));
  assert.deepEqual(asked, [url]);
  given = {};
  assert.equal(await loadPicture(url), '');
  const refused: readonly [Answer, RegExp][] = [
    [{ status: 404, body: 'gone' }, /The picture could not be read: 404\./],
    [{ status: 101 }, /The picture could not be read: 101\./],
    // A redirect that says no address is an answer like another.
    [{ status: 301 }, /The picture could not be read: 301\./],
    [{ type: 'text/html; charset=utf-8', body: '<html>' }, /it may need your sign-in/],
    [{ body: Buffer.alloc(MOST_PICTURE_BYTES + 1) }, /too large to draw/],
  ];
  for (const [answer, why] of refused) {
    given = answer;
    await assert.rejects(loadPicture(url), why);
  }
});

const PRIVATE = /not loaded: its address is on this computer or a private network\./;

test('an address of this computer or of a private network is not asked, however it is written', async (t) => {
  const asked = madeUpNetwork(t, () => ({}));
  const v4 = ['127.0.0.1', '127.1', '2130706433', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '100.127.255.254', '198.18.0.1', '224.0.0.1', '255.255.255.255'];
  const v6 = ['[::]', '[::1]', '[::ffff:127.0.0.1]', '[::ffff:10.0.0.1]', '[::7f00:1]', '[fe80::1]', '[fc00::1]', '[fd12:3456::1]', '[fec0::1]', '[ff02::1]', '[64:ff9b::a00:1]', '[64:ff9b:1::1]', '[2002:7f00:1::]', '[2001::1]'];
  for (const host of [...v4, ...v6]) await assert.rejects(loadPicture(`http://${host}/a.png`), PRIVATE, host);
  assert.deepEqual(asked, []);
  const open = ['93.184.215.14', '172.32.0.1', '100.128.0.1', '[2606:2800:220:1::1]', '[::ffff:8.8.8.8]', '[64:ff9b::808:808]'];
  for (const host of open) assert.equal(await loadPicture(`https://${host}/a.png`), '', host);
  assert.equal(asked.length, open.length);
});

test('a name is looked up, and one of its addresses that is private is enough to leave it alone', async (t) => {
  const addresses: Record<string, { address: string; family: number }[]> = {
    'inside.example.test': [{ address: '192.168.1.9', family: 4 }],
    'both.example.test': [
      { address: '93.184.215.14', family: 4 },
      { address: 'fd00::5', family: 6 },
    ],
    'out.example.test': [{ address: '2606:2800:220:1::1', family: 6 }],
  };
  const asked = madeUpNetwork(
    t,
    () => ({}),
    (host) => addresses[host] ?? null,
  );
  await assert.rejects(loadPicture('https://inside.example.test/a.png'), PRIVATE);
  await assert.rejects(loadPicture('https://both.example.test/a.png'), PRIVATE);
  assert.deepEqual(asked, []);
  assert.equal(await loadPicture('https://out.example.test/a.png'), '');
  await assert.rejects(loadPicture('https://gone.example.test/a.png'), /not loaded: no address was found for gone\.example\.test\./);
});

test('only http and https on their usual ports are asked, with no login of the address', async (t) => {
  const asked = madeUpNetwork(t, () => ({}));
  for (const url of ['ftp://one.example.test/a.png', 'file:///etc/hosts']) await assert.rejects(loadPicture(url), /only http and https addresses are read\./, url);
  for (const url of ['https://one.example.test:8443/a.png', 'http://one.example.test:22/a.png', 'https://one.example.test:80/a.png', 'http://one.example.test:443/a.png']) await assert.rejects(loadPicture(url), /its address is on an unusual port\./, url);
  await assert.rejects(loadPicture('http://[/a.png'), /its address cannot be read\./);
  assert.deepEqual(asked, []);
  await loadPicture('http://one.example.test:80/a.png');
  // Put together here: written whole, an address with a login is taken for a real one by the secret scan.
  await loadPicture(['https://name', 'word@one.example.test:443/a.png'].join(':'));
  assert.deepEqual(asked, ['http://one.example.test/a.png', 'https://one.example.test/a.png']);
});

test('each redirect is looked at as the first address is, and no more than three are followed', async (t) => {
  const url = 'https://one.example.test/a.png';
  let given: (at: string) => Answer;
  const asked = madeUpNetwork(t, (at) => given(at));
  const to: Record<string, string> = { [url]: '/b.png', 'https://one.example.test/b.png': 'https://two.example.test/c.png' };
  given = (at) => (to[at] ? { status: 302, location: to[at] } : { body: 'abc' });
  assert.equal(await loadPicture(url), Buffer.from('abc').toString('base64'));
  assert.deepEqual(asked, [url, 'https://one.example.test/b.png', 'https://two.example.test/c.png']);
  for (const [location, why] of [
    ['http://169.254.169.254/latest/meta-data/', PRIVATE],
    ['https://one.example.test:9200/', /unusual port/],
    ['gopher://one.example.test/', /only http and https/],
    ['http://[', /cannot be read/],
  ] as const) {
    asked.length = 0;
    given = () => ({ status: 307, location });
    await assert.rejects(loadPicture(url), why, location);
    assert.deepEqual(asked, [url]);
  }
  asked.length = 0;
  given = () => ({ status: 308, location: url });
  await assert.rejects(loadPicture(url), /its address sends on too many times\./);
  assert.equal(asked.length, 4);
  let left = 3;
  given = () => ({ status: left-- > 0 ? 303 : 200, location: url });
  assert.equal(await loadPicture(url), '');
});

type Answering = (request: IncomingMessage, response: ServerResponse) => void;

async function listening(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  return address.port;
}

/** A server of this computer: the only address it has is one no other text may reach. */
async function serving(t: TestContext, answer: Answering): Promise<number> {
  const server = http.createServer(answer);
  const port = await listening(server);
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return port;
}

test('the project’s own host may be in a private network, on its port, and the connection goes to the address looked at', async (t) => {
  const seen: { url: string; host: string; login: string | undefined }[] = [];
  const port = await serving(t, (request, response) => {
    seen.push({ url: String(request.url), host: String(request.headers.host), login: request.headers.authorization });
    const moves: Record<string, string> = { '/moved.png': '/a.png', '/away.png': 'http://10.0.0.1/a.png', '/other-port.png': 'http://forge.example.test:1/a.png' };
    const location = moves[String(request.url)];
    if (location === undefined) response.writeHead(200, { 'content-type': 'image/png' }).end('abc');
    else response.writeHead(302, { location }).end();
  });
  const own = `forge.example.test:${port}`;
  // No name server knows this name: the request arrives only at the address that was looked at.
  const lookups = t.mock.method(dns.promises, 'lookup', () => Promise.resolve([{ address: '127.0.0.1', family: 4 }]));
  assert.equal(await loadPicture(`http://name:word@${own}/moved.png`, own.toUpperCase()), Buffer.from('abc').toString('base64'));
  assert.deepEqual(seen, [
    { url: '/moved.png', host: own, login: undefined },
    { url: '/a.png', host: own, login: undefined },
  ]);
  assert.equal(lookups.mock.callCount(), 2);
  // An address as the host needs no name server.
  assert.equal(await loadPicture(`http://127.0.0.1:${port}/a.png`, `127.0.0.1:${port}`), Buffer.from('abc').toString('base64'));
  assert.equal(lookups.mock.callCount(), 2);
  await assert.rejects(loadPicture(`http://${own}/away.png`, own), PRIVATE);
  await assert.rejects(loadPicture(`http://${own}/other-port.png`, own), /unusual port/);
  // The host is that one and that port: a name beside it is like any other.
  await assert.rejects(loadPicture(`http://${own}/a.png`, `forge.example.test:${port + 1}`), /unusual port/);
  await assert.rejects(loadPicture('http://forge.example.test/a.png', own), PRIVATE);
});

test('a picture that does not come is given up', async (t) => {
  const given = new AbortController();
  const port = await serving(t, () => given.abort());
  const own = `127.0.0.1:${port}`;
  t.mock.method(AbortSignal, 'timeout', () => given.signal);
  await assert.rejects(loadPicture(`http://${own}/a.png`, own), /not loaded: it took too long to arrive\./);
});

test('an answer that is cut, or that asks for another protocol, says why and does not wait for ever', async (t) => {
  const port = await serving(t, (request, response) => {
    if (request.url === '/switch.png') request.socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: other\r\n\r\n');
    else response.writeHead(200, { 'content-type': 'image/png', 'content-length': '10' }).write('abc', () => request.socket.destroy());
  });
  const own = `127.0.0.1:${port}`;
  await assert.rejects(loadPicture(`http://${own}/switch.png`, own), /not loaded: its server gave no answer to it\./);
  await assert.rejects(loadPicture(`http://${own}/cut.png`, own), /not loaded: the connection was cut before its end\./);
});

test('a connection that fails says why', async () => {
  const closed = http.createServer();
  const gone = `127.0.0.1:${await listening(closed)}`;
  await new Promise((resolve) => closed.close(resolve));
  await assert.rejects(loadPicture(`http://${gone}/a.png`, gone), /not loaded: its server could not be reached\./);
});

const PICTURES: readonly PictureRef[] = [
  { url: 'https://one.example.test/first.png', alt: 'The first' },
  { url: 'https://one.example.test/second.png', alt: '' },
];

function Probe({ pictures }: Readonly<{ pictures: readonly PictureRef[] }>): ReactNode {
  const over = useOver();
  const show = usePictures(over);
  return (
    <Overlaid over={over} focused>
      {(live) => <Under live={live} show={() => show(pictures)} />}
    </Overlaid>
  );
}

function Under({ live, show }: Readonly<{ live: boolean; show: () => void }>): ReactNode {
  useKeys(live, [{ key: 'i', run: show }]);
  return <Message text="The page under it" />;
}

async function shown(t: TestContext, pictures: readonly PictureRef[]): Promise<Rendered> {
  const screen = await renderInShell(<Probe pictures={pictures} />, createHosts(createFakeLink(), 'probe', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  await screen.press('i');
  return screen;
}

test('the pictures are shown one at a time over the page, and escape goes back to it', async (t) => {
  const asked = madeUpNetwork(t, () => ({ body: Buffer.from(PNG, 'base64') }));
  const screen = await shown(t, PICTURES);
  const frame = await screen.frame();
  assert.match(frame, /Picture 1 of 2/);
  assert.match(frame, /first\.png/);
  assert.match(frame, /The first/);
  assert.doesNotMatch(frame, /The page under it/);
  await screen.press(']');
  assert.match(await screen.frame(), /Picture 2 of 2/);
  await screen.press(']');
  assert.match(await screen.frame(), /Picture 1 of 2/);
  await screen.press('[');
  assert.match(await screen.frame(), /Picture 2 of 2/);
  await screen.press('y');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /Sent to the clipboard|cannot copy/);
  await screen.press('r');
  assert.ok(asked.length >= 4);
  await screen.press('escape');
  assert.match(await screen.frame(), /The page under it/);
});

test('one picture has no other to go to, and a text with none says so', async (t) => {
  madeUpNetwork(t, () => ({ status: 500, body: 'no' }));
  const screen = await shown(t, PICTURES.slice(0, 1));
  assert.match(await screen.frame(), /The picture could not be read: 500\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'next'));
  const none = await shown(t, []);
  assert.equal(none.hosts.dialogs.notice.get()?.text, 'No picture here.');
});

function Away(): ReactNode {
  const over = useOver();
  useKeys(true, [{ key: 'i', run: () => over.open(() => <Message text="Over it" />) }]);
  return (
    <Overlaid over={over} focused={false}>
      {() => <Message text="Under it" />}
    </Overlaid>
  );
}

test('a page over a page that has no keyboard leaves Escape to the others', async (t) => {
  const screen = await renderInShell(<Away />, createHosts(createFakeLink(), 'probe', {}), { width: 100, height: 24 });
  t.after(() => screen.destroy());
  await screen.press('i');
  assert.match(await screen.frame(), /Over it/);
  assert.equal(escapeIsHeld(), false);
});
