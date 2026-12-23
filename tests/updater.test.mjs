import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyChangedFiles, isValidBranch, parseCommitLines } from '../server/updater.js';

describe('updater helpers', () => {
  it('validates git branch names safely', () => {
    assert.equal(isValidBranch('main'), true);
    assert.equal(isValidBranch('release/v2.0'), true);
    assert.equal(isValidBranch('feature_1-test'), true);
    assert.equal(isValidBranch('../bad'), false);
    assert.equal(isValidBranch('main; whoami'), false);
    assert.equal(isValidBranch(''), false);
  });

  it('parses git log commit lines cleanly', () => {
    const parsed = parseCommitLines('abc1234|Add feature X\r\ndef5678|Fix bug | pipe in subject\n');
    assert.deepEqual(parsed, [
      { sha: 'abc1234', subject: 'Add feature X' },
      { sha: 'def5678', subject: 'Fix bug | pipe in subject' },
    ]);
    assert.deepEqual(parseCommitLines(''), []);
  });

  it('classifies incoming file changes accurately', () => {
    const f1 = classifyChangedFiles(['src/App.tsx', 'server/native/WinControl.cs']);
    assert.equal(f1.webChanged, true);
    assert.equal(f1.nativeChanged, true);
    assert.equal(f1.serverChanged, false);
    assert.equal(f1.depsChanged, false);
    assert.equal(f1.launcherChanged, false);

    const f2 = classifyChangedFiles(['package.json', 'server/apps.js', 'UnifiedControlSystem.exe']);
    assert.equal(f2.depsChanged, true);
    assert.equal(f2.webChanged, true);
    assert.equal(f2.serverChanged, true);
    assert.equal(f2.launcherChanged, true);
    assert.equal(f2.exeChanged, true);
  });
});
