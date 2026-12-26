// The test of test/compiler-worker.test.js runs this file on its own: a module is compiled for the first time while a
// fake stands in for worker_threads.Worker.
require('../../../testing/compiler-worker');
const workerThreads = require('node:worker_threads');

const real = workerThreads.Worker;
workerThreads.Worker = class FakeWorker {
  on() {}
  unref() {}
  postMessage() {}
};
require('../../../src/main/app-paths');
workerThreads.Worker = real;
process.stdout.write('required');
