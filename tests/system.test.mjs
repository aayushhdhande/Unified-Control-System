import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ORIG_CWD = process.cwd();
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-system-test-'));
process.chdir(TEMP_DIR);

const { systemService } = await import(new URL('../server/system.js', import.meta.url));
const { winControl } = await import(new URL('../server/audio.js', import.meta.url));

describe('systemService scene validation, sleep timer, and WoL', () => {
  after(() => {
    systemService.cancelSleepTimer();
    winControl.stop?.();
    process.chdir(ORIG_CWD);
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  });

  it('accepts openUrl and preserves openBrave alias in scene validation', () => {
    const res = systemService.validateSceneActions([
      { type: 'openUrl', url: 'https://example.com', newWindow: true, fullscreen: false },
      { type: 'openBrave', url: 'https://music.youtube.com', newWindow: false, fullscreen: true },
      { type: 'wait', seconds: 2 },
      { type: 'volume', value: 45 },
      { type: 'power', command: 'lock' },
    ]);
    assert.equal(res.ok, true);
    assert.equal(res.actions.length, 5);
    assert.equal(res.actions[0].type, 'openUrl');
    assert.equal(res.actions[1].type, 'openBrave');
    assert.equal(res.actions[3].value, 45);
  });

  it('rejects invalid scene steps, non-http URLs, empty arrays, and >20 steps', () => {
    assert.equal(systemService.validateSceneActions([]).ok, false);
    assert.equal(systemService.validateSceneActions([{ type: 'bogus' }]).ok, false);
    assert.equal(systemService.validateSceneActions([{ type: 'openUrl', url: 'javascript:alert(1)' }]).ok, false);
    assert.equal(systemService.validateSceneActions([{ type: 'power', command: 'format' }]).ok, false);
    const tooMany = Array.from({ length: 21 }, () => ({ type: 'wait', seconds: 1 }));
    assert.equal(systemService.validateSceneActions(tooMany).ok, false);
  });

  it('starts and cancels countdown sleep timers', () => {
    const started = systemService.startSleepTimer(15, 'pause');
    assert.equal(started.ok, true);
    assert.equal(started.sleepTimer.action, 'pause');
    assert.equal(started.sleepTimer.minutes, 15);
    assert.ok(started.sleepTimer.remainingSec > 0);

    const bad = systemService.startSleepTimer(10, 'rm-rf');
    assert.equal(bad.ok, false);

    const canceled = systemService.cancelSleepTimer();
    assert.equal(canceled.ok, true);
    assert.equal(systemService.getActiveSleepTimer(), null);
  });

  it('validates Wake-on-LAN MAC addresses', async () => {
    const bad = await systemService.sendWakeOnLan('not-a-mac');
    assert.equal(bad.ok, false);
    const short = await systemService.sendWakeOnLan('AA:BB:CC');
    assert.equal(short.ok, false);
  });

  it('creates, updates, and deletes scenes cleanly', () => {
    const created = systemService.createScene({
      name: 'Study Mode',
      icon: 'clock',
      color: '#3a88a8',
      actions: [{ type: 'openUrl', url: 'https://example.org' }],
    });
    assert.equal(created.ok, true);
    assert.equal(created.scene.name, 'Study Mode');

    const updated = systemService.updateScene(created.scene.id, { name: 'Focus Mode' });
    assert.equal(updated.ok, true);
    assert.equal(updated.scene.name, 'Focus Mode');

    assert.equal(systemService.deleteScene(created.scene.id), true);
    assert.equal(systemService.deleteScene(created.scene.id), false);
  });
});
