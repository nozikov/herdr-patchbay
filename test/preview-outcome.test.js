import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duplicateNames, missingPictures, runVerdict } from '../tools/preview/outcome.mjs';

test('duplicateNames lists every name given to more than one scene, once', () => {
  assert.deepEqual(duplicateNames(['a', 'b', 'a', 'c', 'b', 'a']), ['a', 'b']);
  assert.deepEqual(duplicateNames(['a', 'b']), []);
});

test('missingPictures names the expected scenes with no PNG among the folder\'s files (the folder is checked, whatever the run thought it wrote)', () => {
  assert.deepEqual(missingPictures(['a', 'b', 'c'], ['a.png', 'c.png', 'old.png', 'index.html']), ['b']);
  assert.deepEqual(missingPictures(['a'], ['a.png']), []);
});

test('runVerdict passes only when nothing failed and nothing is missing', () => {
  assert.deepEqual(runVerdict([], []), { code: 0, lines: [] });
});

test('runVerdict fails naming each failed scene with its reason and each missing picture; a scene that failed is not named again as missing', () => {
  const v = runVerdict([['a', 'no PNG\nmore'], ['b', 'could not measure its height']], ['a', 'c']);
  assert.equal(v.code, 1);
  assert.deepEqual(v.lines, ['  a: no PNG', '  b: could not measure its height', '  c: no PNG in the folder']);
});
