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

// Configurable number of sequential ad steps required to unlock (default: 5)
export const REQUIRED_ADS = 5;

// Countdown duration in seconds per ad step (default: 15)
export const STEP_DURATION_SECONDS = 15;

// Auto-redirect delay in seconds after unlocking (default: 3)
export const REDIRECT_DELAY_SECONDS = 3;

// Real ad network slots: paste your <script>...</script> or <iframe>...</iframe>
// code inside each `code` string.
const LOCKER_SLOT_TAG = `<div>
  <script type="text/javascript">
    if (window.aclib && typeof window.aclib.runBanner === 'function') {
      window.aclib.runBanner({
        zoneId: '12547266',
      });
    }
    if (window.aclib && typeof window.aclib.runInterstitial === 'function') {
      window.aclib.runInterstitial({
        zoneId: '12547154',
      });
    }
  </script>
</div>`;

export const AD_SLOTS = [
  {
    step: 1,
    label: 'Sponsor Slot 1',
    code: LOCKER_SLOT_TAG,
  },
  {
    step: 2,
    label: 'Sponsor Slot 2',
    code: LOCKER_SLOT_TAG,
  },
  {
    step: 3,
    label: 'Sponsor Slot 3',
    code: LOCKER_SLOT_TAG,
  },
  {
    step: 4,
    label: 'Sponsor Slot 4',
    code: LOCKER_SLOT_TAG,
  },
  {
    step: 5,
    label: 'Sponsor Slot 5',
    code: LOCKER_SLOT_TAG,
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

