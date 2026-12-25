import test from 'node:test';
import assert from 'node:assert/strict';
import { assertAllowed, hostAllowed } from '../src/utils/url.js';

test('empty proxy allowlists fail closed', () => {
  assert.equal(hostAllowed('https://media.example.com/video.mp4', []), false);
  assert.throws(() => assertAllowed('https://media.example.com/video.mp4', [], 'Media'));
});

test('allowlist matches exact hosts and their subdomains only', () => {
  assert.equal(hostAllowed('https://media.example.com/video.mp4', ['example.com']), true);
  assert.equal(hostAllowed('https://example.com/video.mp4', ['example.com']), true);
  assert.equal(hostAllowed('https://notexample.com/video.mp4', ['example.com']), false);
});

test('proxy URL parser rejects credentials and non-HTTP schemes', () => {
  assert.throws(() => assertAllowed('https://user:pass@media.example.com/video.mp4', ['example.com']));
  assert.throws(() => assertAllowed('file:///etc/passwd', ['example.com']));
});
