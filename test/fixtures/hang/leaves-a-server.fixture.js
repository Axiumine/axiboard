// The tests of test/test-suite-hang.test.js run these files on their own, as a hung suite would.
const { test } = require('node:test');
const net = require('node:net');

test('passes and leaves a server open', () => {
  net.createServer().listen(0, '127.0.0.1');
});
