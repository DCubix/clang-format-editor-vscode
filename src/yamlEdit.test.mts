import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setValue, readConfig } from './yamlEdit.ts';

test('set keeps comments and order', () => {
  const src = '# my style\nBasedOnStyle: LLVM # base\nIndentWidth: 2\n';
  assert.equal(setValue(src, ['IndentWidth'], 4), '# my style\nBasedOnStyle: LLVM # base\nIndentWidth: 4\n');
});

test('set on empty file and nested path', () => {
  assert.equal(setValue('', ['BraceWrapping', 'AfterClass'], true), 'BraceWrapping:\n  AfterClass: true\n');
});

test('remove prunes empty parents', () => {
  const src = 'Diagnostics:\n  UnusedIncludes: Strict\nIndex:\n  Background: Skip\n';
  assert.equal(setValue(src, ['Diagnostics', 'UnusedIncludes'], undefined), 'Index:\n  Background: Skip\n');
});

test('multi-document: edits first, keeps the rest', () => {
  const src = 'CompileFlags:\n  Add: [-Wall]\n---\nIf:\n  PathMatch: .*\\.h\n';
  const out = setValue(src, ['Index', 'Background'], 'Skip');
  assert.match(out, /^CompileFlags:\n  Add: \[ -Wall \]\nIndex:\n  Background: Skip\n---\nIf:/);
  assert.equal(readConfig(out).docCount, 2);
});

test('set on comment-only file keeps the comment', () => {
  const out = setValue('# clangd config\n', ['Index', 'Background'], 'Skip');
  assert.match(out, /# clangd config/);
  assert.match(out, /Index:\n  Background: Skip\n/);
});

test('nested set replaces a scalar shorthand', () => {
  const out = setValue('AlignConsecutiveMacros: Consecutive\n', ['AlignConsecutiveMacros', 'Enabled'], true);
  assert.equal(out, 'AlignConsecutiveMacros:\n  Enabled: true\n');
});
