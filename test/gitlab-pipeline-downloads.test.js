// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/pipeline-downloads.ts: a job's log saved as plain text, a job's artifacts saved as the zip GitLab keeps.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const fake = require('../testing/gitlab-fake');

const downloads = require(srcPaths.file('src/main/gitlab/pipeline-downloads'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitlab-downloads-'));
after(() => {
  fake.uninstall();
  fs.rmSync(dir, { recursive: true, force: true });
});

const LOG = 'section_start:1700000000:step_script[collapsed=true]\r\u001b[0K\u001b[36;1m$ make test\u001b[0;m\r\nok\r\nsection_end:1700000001:step_script\r\u001b[0K\r\n';
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff]);

function gitlab() {
  return fake.install((endpoint) => {
    if (endpoint === '/jobs/8/trace') return { stdout: '', stderr: '', code: 0, data: Buffer.from(LOG) };
    if (endpoint === '/jobs/8/artifacts') return { stdout: '', stderr: '', code: 0, data: ZIP };
    if (endpoint === '/jobs/9/artifacts') return fake.failure(404, '404 Not Found');
    if (endpoint === '/jobs/10/artifacts') return fake.failure(403, '403 Forbidden');
    return null;
  });
}

test('a log is saved as plain text: no colour codes, no section marks, one line each', async () => {
  gitlab();
  const file = path.join(dir, 'job.log');
  const result = await downloads.saveLog('/code/widgets', { jobId: 8, filePath: file });
  assert.deepEqual(result, { ok: true, path: file, message: "Saved the job's log." });
  assert.equal(fs.readFileSync(file, 'utf8'), '$ make test\nok\n\n');
  assert.equal(downloads.plainLog('a\u001b[31mred\u001b[0m\r\nb'), 'ared\nb');
});

test('a long run of section marks that never end is cleaned in a blink, and its text is kept', () => {
  // A hostile pipeline writes the log: a pattern that scans to the end of the line from every mark takes minutes at this size.
  for (const unit of ['section_start:1:', 'section_end:1:a[', 'section_start:1:a']) {
    const log = unit.repeat(20_000);
    const begun = performance.now();
    assert.equal(downloads.plainLog(log), log);
    assert.ok(performance.now() - begun < 2000, `${unit}: ${String(performance.now() - begun)} ms`);
  }
  assert.equal(downloads.plainLog('section_start:1700:a.b-c[collapsed=true]\rtext\nsection_end:1701:a.b-c\r'), 'text\n');
});

test('artifacts are saved as the zip GitLab gives, and what is missing is said in words', async () => {
  gitlab();
  const file = path.join(dir, 'artifacts.zip');
  assert.deepEqual(await downloads.saveArtifacts('/code/widgets', { jobId: 8, filePath: file }), { ok: true, path: file, message: "Saved the job's artifacts." });
  assert.deepEqual([...fs.readFileSync(file)], [...ZIP]);
  assert.deepEqual(await downloads.saveArtifacts('/code/widgets', { jobId: 9, filePath: file }), { error: 'GitLab has no artifacts for this job: they expired, or were deleted.', code: 'not-found' });
  assert.equal((await downloads.saveArtifacts('/code/widgets', { jobId: 10, filePath: file })).code, 'forbidden');
  fake.install(() => null, { remotes: [] });
  assert.equal((await downloads.saveArtifacts('/code/widgets', { jobId: 8, filePath: file })).code, 'no-remote');
});

test('a file that is not an absolute path, a job that is none, and a log GitLab does not have are refused', async () => {
  gitlab();
  for (const filePath of [undefined, 'relative.log', '', 5]) {
    assert.deepEqual(await downloads.saveLog('/code/widgets', { jobId: 8, filePath }), { error: 'Not a file', code: 'bad-request' }, String(filePath));
    assert.deepEqual(await downloads.saveArtifacts('/code/widgets', { jobId: 8, filePath }), { error: 'Not a file', code: 'bad-request' }, String(filePath));
  }
  assert.equal((await downloads.saveArtifacts('/code/widgets', { jobId: 'x', filePath: path.join(dir, 'x.zip') })).code, 'bad-request');
  assert.equal((await downloads.saveLog('/code/widgets', { jobId: 0, filePath: path.join(dir, 'x.log') })).code, 'bad-request');
  assert.equal((await downloads.saveLog('/code/widgets', { jobId: 77, filePath: path.join(dir, 'x.log') })).code, 'not-found');
  assert.equal(fs.existsSync(path.join(dir, 'x.log')), false);
});

test('a saved log has no stamps either', () => {
  assert.equal(downloads.plainLog('2026-12-19T11:13:17.104385Z 00O one\n2026-12-19T11:13:17.104386Z 00O+two\n'), 'one\ntwo\n');
});
