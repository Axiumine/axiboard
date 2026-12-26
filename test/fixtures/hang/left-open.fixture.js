// The tests of test/test-suite-hang.test.js run these files on their own, as a hung suite would.
const { test } = require('node:test');
const net = require('node:net');

test('fails with a server open', () => {
  net.createServer().listen(0, '127.0.0.1');
  setInterval(() => {}, 100);
  throw new Error('failed before it could close');
});
test('comes after it', () => {});
