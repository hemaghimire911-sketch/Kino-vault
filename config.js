// ============================================================================
// KinoVault Configuration (config.js)
// Replace FIREBASE_CONFIG and ADMIN_EMAIL with your own Firebase project details
// if deploying outside this workspace. Also update ADMIN_EMAIL in firestore.rules.
// ============================================================================

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDKL6qtpjoxNl12XrtvDXhfPaUUFD1ZtQ0',
  authDomain: 'gen-lang-client-0192171685.firebaseapp.com',
  projectId: 'gen-lang-client-0192171685',
  storageBucket: 'gen-lang-client-0192171685.firebasestorage.app',
  messagingSenderId: '757668553858',
  appId: '1:757668553858:web:bdf70d4666398edd6d809b',
  firestoreDatabaseId: 'ai-studio-e0126ebe-24f9-4ae2-9cde-a7e04d9b0049',
};

// Only this verified Firebase Auth email is allowed to access Admin controls
export const ADMIN_EMAIL = 'hemaghimire911@gmail.com';

// Configurable number of sequential verification steps required to unlock (default: 7)
export const REQUIRED_ADS = 7;

// Countdown duration in seconds per verification step (default: 5)
export const STEP_DURATION_SECONDS = 5;

// Auto-redirect delay in seconds after unlocking (default: 3)
export const REDIRECT_DELAY_SECONDS = 3;

// Verification step banner slots (300x250 iframe banner shown inside the locker box)
const LOCKER_BANNER_TAG = `<div class="banner-ad-frame">
  <script>
    window.atOptions = {
      'key' : 'e463a7bb62841e432071b9d1745cd75a',
      'format' : 'iframe',
      'height' : 250,
      'width' : 300,
      'params' : {}
    };
  </script>
  <script data-cfasync="false" src="https://bancadeltempoidea.org/22/e463a7bb62841e432071b9d1745cd75a"></script>
</div>`;

export const AD_SLOTS = [
  {
    step: 1,
    label: 'Verification Step 1',
    code: LOCKER_BANNER_TAG,
  },
  {
    step: 2,
    label: 'Verification Step 2',
    code: LOCKER_BANNER_TAG,
  },
  {
    step: 3,
    label: 'Verification Step 3',
    code: LOCKER_BANNER_TAG,
  },
  {
    step: 4,
    label: 'Verification Step 4',
    code: LOCKER_BANNER_TAG,
  },
  {
    step: 5,
    label: 'Verification Step 5',
    code: LOCKER_BANNER_TAG,
  },
  {
    step: 6,
    label: 'Verification Step 6',
    code: LOCKER_BANNER_TAG,
  },
  {
    step: 7,
    label: 'Verification Step 7',
    code: LOCKER_BANNER_TAG,
  },
];

// ============================================================================
// Shared Pure Helpers (used by app.js, admin.js, and unit tests)
// ============================================================================

export function filterCatalogItems(items, activeType, searchTerm) {
  const q = String(searchTerm || '').trim().toLowerCase();
  return items.filter((item) => {
    if (!item || item.published !== true) return false;
    if (activeType !== 'All' && item.type !== activeType) return false;
    if (q) {
      const titleMatch = String(item.title || '').toLowerCase().includes(q);
      const descMatch = String(item.description || '').toLowerCase().includes(q);
      return titleMatch || descMatch;
    }
    return true;
  });
}

export function extractPosterUrl(input) {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed) return '';

  // Support ImgBB / HTML embed snippets like <a href="..."><img src="https://i.ibb.co/..." ...></a>
  const imgTagMatch = trimmed.match(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  if (imgTagMatch) {
    return (imgTagMatch[1] || imgTagMatch[2] || imgTagMatch[3] || '').trim();
  }

  // Support BBCode snippets like [img]https://i.ibb.co/...[/img] or [url=...][img]...[/img][/url]
  const bbMatch = trimmed.match(/\[img\]([^\[]+)\[\/img\]/i);
  if (bbMatch) {
    return bbMatch[1].trim();
  }

  return trimmed;
}

export function isImgBbViewerUrl(url) {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    return (host === 'ibb.co' || host === 'www.ibb.co') && /^\/[a-zA-Z0-9_-]+\/?$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isSafeVideoUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.length < 8 || trimmed.length > 1000 || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function computeRingDashOffset(completedSteps, totalSteps, radius = 36) {
  const safeTotal = Math.max(1, Number(totalSteps) || 1);
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(Number(completedSteps) || 0, safeTotal));
  return circumference * (1 - clamped / safeTotal);
}

export function evaluateAwayDuration(awayStartedAtMs, returnedAtMs, requiredSeconds = STEP_DURATION_SECONDS) {
  const reqSec = Math.max(1, Number(requiredSeconds) || 5);
  if (!Number.isFinite(awayStartedAtMs) || awayStartedAtMs <= 0) {
    return { passed: false, elapsedSeconds: 0, remainingSeconds: reqSec };
  }
  const elapsedMs = Math.max(0, Number(returnedAtMs) - Number(awayStartedAtMs));
  const requiredMs = reqSec * 1000;
  return {
    passed: elapsedMs >= requiredMs,
    elapsedSeconds: Math.floor(elapsedMs / 1000),
    remainingSeconds: Math.max(0, Math.ceil((requiredMs - elapsedMs) / 1000)),
  };
}

export function makeTitleId(titleText) {
  const base =
    String(titleText || 'title')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'title';
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${base}-${suffix}`;
}

export const CATALOG_CACHE_KEY = 'kinovault_catalog_cache_v1';
export const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

export function serializeCatalogForCache(items, nowMs = Date.now()) {
  return JSON.stringify({
    cachedAt: nowMs,
    items: items.map((item) => ({
      id: item.id,
      title: item.title,
      type: item.type,
      posterUrl: item.posterUrl,
      description: item.description,
      published: Boolean(item.published),
      unlockCount: Number(item.unlockCount) || 0,
      createdAtMs: item.createdAt?.toMillis
        ? item.createdAt.toMillis()
        : Number(item.createdAtMs) || 0,
    })),
  });
}

export function parseCachedCatalog(rawJson, nowMs = Date.now(), ttlMs = CATALOG_CACHE_TTL_MS) {
  if (typeof rawJson !== 'string' || !rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || !Array.isArray(parsed.items)) return null;
    if (typeof parsed.cachedAt !== 'number' || nowMs - parsed.cachedAt > ttlMs) return null;
    return parsed.items;
  } catch {
    return null;
  }
}

export function findCachedTitleById(rawJson, titleId) {
  if (!titleId || typeof rawJson !== 'string' || !rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || !Array.isArray(parsed.items)) return null;
    const match = parsed.items.find((item) => item && item.id === titleId && item.published === true);
    return match ? { ...match } : null;
  } catch {
    return null;
  }
}

export function haveCatalogListsChanged(prevItems, nextItems) {
  if (!Array.isArray(prevItems) || !Array.isArray(nextItems)) return true;
  if (prevItems.length !== nextItems.length) return true;
  for (let i = 0; i < prevItems.length; i += 1) {
    const a = prevItems[i];
    const b = nextItems[i];
    if (!a || !b) return true;
    if (
      a.id !== b.id ||
      a.title !== b.title ||
      a.type !== b.type ||
      a.posterUrl !== b.posterUrl ||
      a.description !== b.description ||
      Boolean(a.published) !== Boolean(b.published) ||
      (Number(a.unlockCount) || 0) !== (Number(b.unlockCount) || 0)
    ) {
      return true;
    }
  }
  return false;
}

export function isThirdPartyVideoAdLog(args) {
  if (!Array.isArray(args) || args.length === 0) return false;
  const first = args[0];
  return typeof first === 'string' && /^Error on video element with code \d+ and message\b/i.test(first);
}

