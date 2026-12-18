// The tests of test/test-suite-hang.test.js run these files on their own, as a hung suite would.
const { test } = require('node:test');

for (let i = 0; i < 6; i++) test(`step ${i}`, () => new Promise((resolve) => setTimeout(resolve, 400)));
