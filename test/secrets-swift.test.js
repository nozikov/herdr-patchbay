import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('the Swift secrets package passes its own tests', () => {
  const run = spawnSync('swift', ['test', '--package-path', 'secrets'], { encoding: 'utf8' });
  assert.equal(run.status, 0, `${run.error ?? ""}\n${run.stdout}\n${run.stderr}`);
});
