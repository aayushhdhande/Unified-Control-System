import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasProxyHeaders,
  isLoopbackIp,
  isPrivateOrReservedIp,
  sanitizeUploadFilename,
  validateSafeWebhookUrl,
} from '../server/security.js';

describe('security helpers', () => {
  it('detects reverse-proxy headers accurately', () => {
    assert.equal(hasProxyHeaders({}), false);
    assert.equal(hasProxyHeaders({ host: 'localhost:3847' }), false);
    assert.equal(hasProxyHeaders({ 'x-forwarded-for': '1.2.3.4' }), true);
    assert.equal(hasProxyHeaders({ forwarded: 'for=1.2.3.4' }), true);
    assert.equal(hasProxyHeaders({ 'cf-connecting-ip': '1.2.3.4' }), true);
    assert.equal(hasProxyHeaders({ 'x-real-ip': '1.2.3.4' }), true);
    assert.equal(hasProxyHeaders({ 'x-forwarded-for': '   ' }), false);
  });

  it('classifies loopback and private/reserved IPs', () => {
    assert.equal(isLoopbackIp('127.0.0.1'), true);
    assert.equal(isLoopbackIp('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackIp('::1'), true);
    assert.equal(isLoopbackIp('192.168.1.5'), false);

    for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.5', '192.168.1.10', '169.254.169.254', '100.64.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:7f00:1']) {
      assert.equal(isPrivateOrReservedIp(ip), true, `expected ${ip} to be private/reserved`);
    }
    assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
    assert.equal(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946'), false);
  });

  it('blocks SSRF targets unless explicitly allowlisted', async () => {
    const mockPrivateDns = async () => [{ address: '192.168.1.20', family: 4 }];
    const mockPublicDns = async () => [{ address: '93.184.216.34', family: 4 }];

    assert.equal((await validateSafeWebhookUrl('', [])).ok, true);
    assert.equal((await validateSafeWebhookUrl('file:///etc/passwd', [])).ok, false);
    assert.equal((await validateSafeWebhookUrl('http://localhost:8080/hook', [])).ok, false);
    assert.equal((await validateSafeWebhookUrl('http://127.0.0.1:9000/hook', [])).ok, false);
    assert.equal((await validateSafeWebhookUrl('http://169.254.169.254/latest/meta-data/', [])).ok, false);
    assert.equal((await validateSafeWebhookUrl('http://10.0.0.5/hook', [])).ok, false);
    assert.equal((await validateSafeWebhookUrl('http://192.168.1.5/hook', [])).ok, false);
    assert.equal((await validateSafeWebhookUrl('https://internal.example/hook', [], mockPrivateDns)).ok, false);

    // Public target passes
    assert.equal((await validateSafeWebhookUrl('https://public.example/hook', [], mockPublicDns)).ok, true);

    // Allowlisted private host passes
    assert.equal((await validateSafeWebhookUrl('http://192.168.1.5/hook', ['192.168.1.5'])).ok, true);
    assert.equal((await validateSafeWebhookUrl('http://home.local/hook', ['*.local'])).ok, true);
  });

  it('sanitizes uploaded filenames against path traversal and control chars', () => {
    assert.equal(sanitizeUploadFilename('../../etc/passwd'), 'passwd');
    assert.equal(sanitizeUploadFilename('C:\\Windows\\System32\\cmd.exe'), 'cmd.exe');
    assert.equal(sanitizeUploadFilename('.hidden\x00file?.txt'), 'hidden_file_.txt');
    assert.ok(sanitizeUploadFilename('...').startsWith('upload-'));
    assert.equal(sanitizeUploadFilename('notes.pdf'), 'notes.pdf');
  });
});
