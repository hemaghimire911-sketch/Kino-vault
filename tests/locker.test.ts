import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_EMAIL,
  REQUIRED_ADS,
  STEP_DURATION_SECONDS,
  REDIRECT_DELAY_SECONDS,
  AD_SLOTS,
  filterCatalogItems,
  extractPosterUrl,
  isImgBbViewerUrl,
  isSafeVideoUrl,
  computeRingDashOffset,
  evaluateAwayDuration,
  makeTitleId,
  serializeCatalogForCache,
  parseCachedCatalog,
  findCachedTitleById,
  haveCatalogListsChanged,
  isThirdPartyVideoAdLog,
} from '../config.js';

test('config defaults match specification', () => {
  assert.equal(REQUIRED_ADS, 7);
  assert.equal(STEP_DURATION_SECONDS, 5);
  assert.equal(REDIRECT_DELAY_SECONDS, 3);
  assert.equal(AD_SLOTS.length, 7);
  assert.ok(AD_SLOTS.every((s: { code: string }) => s.code.includes('e463a7bb62841e432071b9d1745cd75a')));
  assert.ok(ADMIN_EMAIL.includes('@'));
});

test('filterCatalogItems excludes unpublished items and filters by type and search', () => {
  const items = [
    { id: '1', title: 'Joseon Palace', type: 'Drama', description: 'Royal intrigue', published: true },
    { id: '2', title: 'Astral Blade', type: 'Anime', description: 'Fantasy swords', published: true },
    { id: '3', title: 'Secret Draft', type: 'Drama', description: 'Unpublished', published: false },
  ];

  assert.equal(filterCatalogItems(items, 'All', '').length, 2);
  assert.deepEqual(
    filterCatalogItems(items, 'Anime', '').map((x: { id: string }) => x.id),
    ['2']
  );
  assert.deepEqual(
    filterCatalogItems(items, 'Drama', 'draft').map((x: { id: string }) => x.id),
    []
  );
  assert.deepEqual(
    filterCatalogItems(items, 'All', 'palace').map((x: { id: string }) => x.id),
    ['1']
  );
});

test('extractPosterUrl extracts image URL from ImgBB HTML and BBCode embeds', () => {
  assert.equal(
    extractPosterUrl('<a href="https://ibb.co/abc"><img src="https://i.ibb.co/xyz/poster.jpg" alt="poster" border="0"></a>'),
    'https://i.ibb.co/xyz/poster.jpg'
  );
  assert.equal(
    extractPosterUrl("<img src='https://i.ibb.co/xyz/poster2.png' />"),
    'https://i.ibb.co/xyz/poster2.png'
  );
  assert.equal(
    extractPosterUrl('[url=https://ibb.co/abc][img]https://i.ibb.co/xyz/poster3.webp[/img][/url]'),
    'https://i.ibb.co/xyz/poster3.webp'
  );
  assert.equal(
    extractPosterUrl('  https://i.ibb.co/xyz/direct.jpg  '),
    'https://i.ibb.co/xyz/direct.jpg'
  );
  assert.equal(isImgBbViewerUrl('https://ibb.co/G3kdz9j8'), true);
  assert.equal(isImgBbViewerUrl('https://i.ibb.co/4gMFh2xX/IMG-6051.jpg'), false);
});

test('isSafeVideoUrl allows any valid http/https destination link while blocking unsafe schemes', () => {
  assert.equal(isSafeVideoUrl('https://www.dailymotion.com/video/x8sample1'), true);
  assert.equal(isSafeVideoUrl('https://drive.google.com/file/d/123/view'), true);
  assert.equal(isSafeVideoUrl('https://mega.nz/file/abc#key'), true);
  assert.equal(isSafeVideoUrl('https://example.org/watch?ep=4'), true);
  assert.equal(isSafeVideoUrl('http://stream.example.com/v/1'), true);

  assert.equal(isSafeVideoUrl('javascript:alert(1)'), false);
  assert.equal(isSafeVideoUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeVideoUrl('not a url'), false);
});

test('computeRingDashOffset computes accurate SVG stroke offsets', () => {
  const full = 2 * Math.PI * 36;
  assert.ok(Math.abs(computeRingDashOffset(0, 3, 36) - full) < 0.001);
  assert.ok(Math.abs(computeRingDashOffset(3, 3, 36) - 0) < 0.001);
  assert.ok(Math.abs(computeRingDashOffset(1, 3, 36) - full * (2 / 3)) < 0.001);
  assert.ok(Math.abs(computeRingDashOffset(5, 3, 36) - 0) < 0.001);
});

test('evaluateAwayDuration requires staying away at least 5 seconds to pass', () => {
  assert.deepEqual(evaluateAwayDuration(0, 10000, 5), {
    passed: false,
    elapsedSeconds: 0,
    remainingSeconds: 5,
  });
  assert.deepEqual(evaluateAwayDuration(1000, 5999, 5), {
    passed: false,
    elapsedSeconds: 4,
    remainingSeconds: 1,
  });
  assert.deepEqual(evaluateAwayDuration(1000, 6000, 5), {
    passed: true,
    elapsedSeconds: 5,
    remainingSeconds: 0,
  });
  assert.deepEqual(evaluateAwayDuration(1000, 9200, 5), {
    passed: true,
    elapsedSeconds: 8,
    remainingSeconds: 0,
  });
});

test('makeTitleId produces Firestore-rule compliant document IDs', () => {
  const id = makeTitleId('Shadow of the Joseon Palace!!');
  assert.match(id, /^[a-zA-Z0-9_\-]+$/);
  assert.ok(id.length >= 1 && id.length <= 128);
});

test('catalog cache serializes cleanly and expires after TTL', () => {
  const raw = serializeCatalogForCache(
    [{ id: '1', title: 'Test', type: 'Drama', posterUrl: 'https://i.ibb.co/a/b.jpg', description: '', published: true, unlockCount: 4 }],
    1000
  );
  assert.equal(parseCachedCatalog(raw, 2000, 5000)?.length, 1);
  assert.equal(parseCachedCatalog(raw, 7000, 5000), null);
});

test('isThirdPartyVideoAdLog matches only third-party VAST video element errors', () => {
  assert.equal(
    isThirdPartyVideoAdLog(['Error on video element with code 3 and message Media failed to decode']),
    true
  );
  assert.equal(
    isThirdPartyVideoAdLog(['Error on video element with code 4 and message MEDIA_ELEMENT_ERROR: Format error']),
    true
  );
  assert.equal(isThirdPartyVideoAdLog(['Firestore Error: permission-denied']), false);
  assert.equal(isThirdPartyVideoAdLog([new Error('boom')]), false);
  assert.equal(isThirdPartyVideoAdLog([]), false);
});

test('findCachedTitleById hydrates published title metadata and haveCatalogListsChanged detects diffs', () => {
  const baseItems = [
    {
      id: 't-1',
      title: 'Ice Giant',
      type: 'Drama',
      posterUrl: 'https://i.ibb.co/a/b.jpg',
      description: 'Synopsis',
      published: true,
      unlockCount: 12,
    },
    {
      id: 't-2',
      title: 'Hidden Draft',
      type: 'Anime',
      posterUrl: 'https://i.ibb.co/a/c.jpg',
      description: 'Draft',
      published: false,
      unlockCount: 0,
    },
  ];
  const raw = serializeCatalogForCache(baseItems, 1000);
  const found = findCachedTitleById(raw, 't-1');
  assert.equal(found?.title, 'Ice Giant');
  assert.equal(found?.unlockCount, 12);
  assert.equal(findCachedTitleById(raw, 't-2'), null);
  assert.equal(findCachedTitleById(raw, 'missing'), null);

  assert.equal(haveCatalogListsChanged(baseItems, [{ ...baseItems[0] }, { ...baseItems[1] }]), false);
  assert.equal(
    haveCatalogListsChanged(baseItems, [{ ...baseItems[0], unlockCount: 13 }, { ...baseItems[1] }]),
    true
  );
  assert.equal(haveCatalogListsChanged(baseItems, [baseItems[0]]), true);
});

