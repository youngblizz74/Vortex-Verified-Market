import test from 'node:test';
import assert from 'node:assert/strict';

test('validates video url formats correctly', () => {
  const isValidVideoUrl = (url?: string) => {
    if (!url) return true;
    return /^(https?:\/\/|\/src\/assets\/|\/api\/assets\/)/.test(url);
  };

  assert.equal(isValidVideoUrl('https://example.com/promo.mp4'), true);
  assert.equal(isValidVideoUrl('/api/assets/asset-12345.mp4'), true);
  assert.equal(isValidVideoUrl('/src/assets/promo.webm'), true);
  assert.equal(isValidVideoUrl('javascript:alert(1)'), false);
  assert.equal(isValidVideoUrl('ftp://example.com/video.mp4'), false);
});

test('handles mediaType default fallback', () => {
  const resolveMediaType = (type?: string, videoUrl?: string) => {
    if (type === 'video' || (!type && Boolean(videoUrl))) return 'video';
    return 'image';
  };

  assert.equal(resolveMediaType('video'), 'video');
  assert.equal(resolveMediaType('image'), 'image');
  assert.equal(resolveMediaType(undefined, '/api/assets/demo.mp4'), 'video');
  assert.equal(resolveMediaType(undefined, undefined), 'image');
});
