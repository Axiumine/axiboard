// The tests of test/test-suite-hang.test.js run these files on their own, as a hung suite would.
const { test } = require('node:test');

test('finishes', () => {});
test('never ends', () => new Promise(() => {}));
test('comes after it', () => {});
