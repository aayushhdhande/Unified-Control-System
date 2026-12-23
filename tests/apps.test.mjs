import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ORIG_CWD = process.cwd();
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-apps-test-'));
process.chdir(TEMP_DIR);

const { appsService } = await import(new URL('../server/apps.js', import.meta.url));
const { winControl } = await import(new URL('../server/audio.js', import.meta.url));

describe('appsService URL & path validation', () => {
  after(() => {
    winControl.stop?.();
    process.chdir(ORIG_CWD);
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  });

  it('allows safe web and desktop protocols and auto-prefixes bare domains', () => {
    assert.deepEqual(appsService.validateCustomTarget('https://music.youtube.com', 'url'), {
      ok: true,
      target: 'https://music.youtube.com/',
      kind: 'url',
    });
    assert.equal(appsService.validateCustomTarget('example.com', 'url').target, 'https://example.com');
    assert.equal(appsService.validateCustomTarget('spotify:playlist:123', 'protocol').kind, 'protocol');
    assert.equal(appsService.validateCustomTarget('ms-settings:sound', 'protocol').ok, true);
  });

  it('rejects dangerous protocols and empty/oversized targets', () => {
    assert.equal(appsService.validateCustomTarget('javascript:alert(1)', 'url').ok, false);
    assert.equal(appsService.validateCustomTarget('file:///C:/Windows/System32/cmd.exe', 'url').ok, false);
    assert.equal(appsService.validateCustomTarget('data:text/html,hi', 'url').ok, false);
    assert.equal(appsService.validateCustomTarget('', 'url').ok, false);
    assert.equal(appsService.validateCustomTarget('a'.repeat(600), 'url').ok, false);
  });

  it('rejects relative or non-existent executable paths and accepts real absolute paths', () => {
    assert.equal(appsService.validateCustomTarget('relative/app.exe', 'path').ok, false);
    assert.equal(appsService.validateCustomTarget(path.join(TEMP_DIR, 'missing.exe'), 'path').ok, false);

    const existingFile = path.join(TEMP_DIR, 'dummy.exe');
    fs.writeFileSync(existingFile, '');
    const ok = appsService.validateCustomTarget(existingFile, 'path');
    assert.equal(ok.ok, true);
    assert.equal(ok.kind, 'path');
    assert.equal(ok.target, existingFile);
  });

  it('adds and removes custom apps cleanly', () => {
    const added = appsService.addCustomApp({
      name: 'Docs',
      target: 'https://developer.mozilla.org',
      kind: 'url',
      category: 'Docs',
    });
    assert.equal(added.ok, true);
    assert.equal(added.app.isFavorite, true);
    assert.equal(appsService.removeCustomApp(added.app.id), true);
    assert.equal(appsService.removeCustomApp(added.app.id), false);
  });
});
