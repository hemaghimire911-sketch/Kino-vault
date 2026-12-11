import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getFirestore,
  initializeFirestore,
  collection,
  query,
  where,
  limit,
  getDocs,
  getDoc,
  getDocFromServer,
  doc,
  updateDoc,
  increment,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import {
  FIREBASE_CONFIG,
  REQUIRED_ADS,
  STEP_DURATION_SECONDS,
  REDIRECT_DELAY_SECONDS,
  AD_SLOTS,
  filterCatalogItems,
  extractPosterUrl,
  isSafeVideoUrl,
  computeRingDashOffset,
  evaluateAwayDuration,
  CATALOG_CACHE_KEY,
  serializeCatalogForCache,
  parseCachedCatalog,
  findCachedTitleById,
  haveCatalogListsChanged,
  isThirdPartyVideoAdLog,
} from './config.js';

export function getRequiredSteps() {
  const n = Number(REQUIRED_ADS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 7;
}

export function getStepDuration() {
  const n = Number(STEP_DURATION_SECONDS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 5;
}

export function getRedirectDelay() {
  const n = Number(REDIRECT_DELAY_SECONDS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 3;
}

// ============================================================================
// Firebase Initialization & Error Handling
// ============================================================================

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
const db = (() => {
  const databaseId = FIREBASE_CONFIG.firestoreDatabaseId;
  try {
    return databaseId
      ? initializeFirestore(app, { experimentalForceLongPolling: true }, databaseId)
      : initializeFirestore(app, { experimentalForceLongPolling: true });
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
})();
function handleFirestoreError(error, operationType, path) {
  if (isTransientNetworkError(error)) {
    testConnection();
  }
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: null,
      email: null,
      emailVerified: null,
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isTransientNetworkError(error) {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const code = typeof error?.code === 'string' ? error.code.toLowerCase() : '';
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('failed to get document')
  );
}

async function withTransientRetry(fn) {
  try {
    return await fn();
  } catch (err) {
    if (!isTransientNetworkError(err)) throw err;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return await fn();
  }
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

// ============================================================================
// Optional Demo Mode (?demo=1) for Offline Verification Only
// ============================================================================

const urlParams = new URLSearchParams(window.location.search);
const isDemoMode = urlParams.get('demo') === '1';

const DEMO_STORAGE_KEY = 'kinovault_demo_catalog_v1';

const DEFAULT_DEMO_DATA = [
  {
    id: 'shadow-palace',
    title: 'Shadow of the Joseon Palace',
    type: 'Drama',
    posterUrl: '/src/assets/images/poster_shadow_palace_1796961092760.jpg',
    description:
      'A royal archivist uncovers a forged edict inside the inner court during a monsoon siege, forcing an unlikely alliance to protect the crown.',
    published: true,
    unlockCount: 148,
    dailymotionUrl: 'https://www.dailymotion.com/video/x8sample1',
  },
  {
    id: 'astral-blade',
    title: 'Astral Blade: Ember Sovereign',
    type: 'Anime',
    posterUrl: '/src/assets/images/poster_astral_blade_1796961093309.jpg',
    description:
      'After the obsidian citadel fractures, a wandering bladesmith must reforge seven fallen star-shards before the eclipse consumes the valley.',
    published: true,
    unlockCount: 312,
    dailymotionUrl: 'https://www.dailymotion.com/video/x8sample2',
  },
  {
    id: 'midnight-signal',
    title: 'Midnight Signal on Alley 9',
    type: 'Drama',
    posterUrl: '/src/assets/images/poster_midnight_signal_1796961093131.jpg',
    description:
      'An insomniac sound engineer picks up encrypted shortwave broadcasts from a vanished ferry, leading him through rain-slicked Tokyo backstreets.',
    published: true,
    unlockCount: 94,
    dailymotionUrl: 'https://www.dailymotion.com/video/x8sample3',
  },
  {
    id: 'crimson-horizon',
    title: 'Crimson Horizon Unit-04',
    type: 'Anime',
    posterUrl: '/src/assets/images/poster_crimson_horizon_1796961094064.jpg',
    description:
      'Orbiting defense pilots launch a decommissioned tidal frame into the storm belt to intercept an unknown signal rising from the trench.',
    published: true,
    unlockCount: 227,
    dailymotionUrl: 'https://www.dailymotion.com/video/x8sample4',
  },
];

function getDemoRecords() {
  try {
    const raw = sessionStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read issues
  }
  return DEFAULT_DEMO_DATA;
}

function saveDemoRecords(records) {
  try {
    sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage write issues
  }
}

// ============================================================================
// Shared DOM Helpers
// ============================================================================

function attachPosterImage(imgEl, fallbackEl, fallbackTitleEl, posterUrl, title) {
  if (fallbackTitleEl) {
    fallbackTitleEl.textContent = title || 'Untitled';
  }
  imgEl.alt = `${title || 'Title'} poster`;
  imgEl.hidden = false;
  fallbackEl.hidden = true;

  imgEl.onerror = () => {
    imgEl.hidden = true;
    fallbackEl.hidden = false;
  };

  const cleanUrl = extractPosterUrl(posterUrl);
  if (cleanUrl) {
    imgEl.src = cleanUrl;
  } else {
    imgEl.hidden = true;
    fallbackEl.hidden = false;
  }
}

function createLockIconSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  rect.setAttribute('x', '3');
  rect.setAttribute('y', '11');
  rect.setAttribute('width', '18');
  rect.setAttribute('height', '11');
  rect.setAttribute('rx', '2');
  rect.setAttribute('ry', '2');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M7 11V7a5 5 0 0 1 10 0v4');

  svg.append(rect, path);
  return svg;
}

// ============================================================================
// Home Catalog Page Logic
// ============================================================================

async function initHomePage() {
  const gridEl = document.getElementById('catalog-grid');
  const emptyEl = document.getElementById('catalog-empty');
  const emptyHeading = document.getElementById('empty-heading');
  const emptyMessage = document.getElementById('empty-message');
  const resetFiltersBtn = document.getElementById('reset-filters-btn');
  const errorEl = document.getElementById('catalog-error');
  const errorMsgEl = document.getElementById('catalog-error-msg');
  const retryBtn = document.getElementById('retry-load-btn');
  const countEl = document.getElementById('results-count');
  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  const filterTabs = Array.from(document.querySelectorAll('.filter-tab'));

  let allTitles = [];
  let activeType = 'All';
  let searchTerm = '';

  function renderCards() {
    const filtered = filterCatalogItems(allTitles, activeType, searchTerm);
    gridEl.replaceChildren();
    errorEl.hidden = true;

    if (filtered.length === 0) {
      gridEl.hidden = true;
      emptyEl.hidden = false;
      const hasActiveFilters = activeType !== 'All' || searchTerm.trim().length > 0;
      if (hasActiveFilters) {
        emptyHeading.textContent = 'No matching titles';
        emptyMessage.textContent = 'Try clearing your search or switching back to All titles.';
        resetFiltersBtn.hidden = false;
      } else {
        emptyHeading.textContent = 'No published titles yet';
        emptyMessage.textContent = 'Check back soon for new Drama and Anime releases.';
        resetFiltersBtn.hidden = true;
      }
      countEl.textContent = '0 titles';
      return;
    }

    emptyEl.hidden = true;
    gridEl.hidden = false;
    countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'title' : 'titles'}`;

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < filtered.length; i += 1) {
      const item = filtered[i];
      const card = document.createElement('a');
      card.className = 'title-card';
      const detailUrl = `./title.html?id=${encodeURIComponent(item.id)}${isDemoMode ? '&demo=1' : ''}`;
      card.href = detailUrl;
      card.setAttribute('aria-label', `${item.title} (${item.type}, Locked)`);

      const posterFrame = document.createElement('div');
      posterFrame.className = 'poster-frame';

      const img = document.createElement('img');
      img.className = 'poster-img';
      img.decoding = 'async';
      if (i < 4) {
        img.loading = 'eager';
        img.fetchPriority = 'high';
      } else {
        img.loading = 'lazy';
      }
      img.setAttribute('referrerpolicy', 'no-referrer');

      const fallback = document.createElement('div');
      fallback.className = 'poster-fallback';
      const fallbackText = document.createElement('span');
      fallback.appendChild(fallbackText);

      attachPosterImage(img, fallback, fallbackText, item.posterUrl, item.title);

      const scrim = document.createElement('div');
      scrim.className = 'poster-scrim';

      const overlayTop = document.createElement('div');
      overlayTop.className = 'poster-overlay-top';

      const typeBadge = document.createElement('span');
      typeBadge.className = 'type-tag';
      typeBadge.dataset.type = item.type;
      typeBadge.textContent = item.type;

      const lockChip = document.createElement('span');
      lockChip.className = 'lock-chip';
      lockChip.setAttribute('aria-hidden', 'true');
      lockChip.appendChild(createLockIconSvg());

      overlayTop.append(typeBadge, lockChip);
      posterFrame.append(img, fallback, scrim, overlayTop);

      const body = document.createElement('div');
      body.className = 'card-body';

      const titleEl = document.createElement('h2');
      titleEl.className = 'card-title';
      titleEl.textContent = item.title;

      const meta = document.createElement('div');
      meta.className = 'card-meta';
      const unlocks = Number.isFinite(item.unlockCount) ? item.unlockCount : 0;
      meta.textContent = `${item.type} · ${unlocks} unlocks`;

      body.append(titleEl, meta);
      card.append(posterFrame, body);
      fragment.appendChild(card);
    }

    gridEl.appendChild(fragment);
  }

  let searchTimerId = null;

  async function loadPublishedTitles() {
    errorEl.hidden = true;
    emptyEl.hidden = true;
    gridEl.hidden = false;

    if (isDemoMode) {
      allTitles = getDemoRecords().filter((item) => item.published === true);
      renderCards();
      return;
    }

    let renderedCachedItems = null;
    try {
      const cachedRaw = localStorage.getItem(CATALOG_CACHE_KEY);
      renderedCachedItems = parseCachedCatalog(cachedRaw, Date.now(), Number.MAX_SAFE_INTEGER);
      if (renderedCachedItems && renderedCachedItems.length > 0) {
        allTitles = renderedCachedItems;
        renderCards();
      } else {
        countEl.textContent = 'Loading catalog...';
      }
    } catch {
      countEl.textContent = 'Loading catalog...';
    }

    try {
      const q = query(
        collection(db, 'titles'),
        where('published', '==', true),
        limit(100)
      );
      const snapshot = await withTransientRetry(() => getDocs(q));
      const freshTitles = snapshot.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .sort((a, b) => {
          const aMs = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
          const bMs = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
          return bMs - aMs;
        });
      try {
        localStorage.setItem(CATALOG_CACHE_KEY, serializeCatalogForCache(freshTitles));
      } catch {
        // Ignore storage write issues
      }
      const changed = !renderedCachedItems || haveCatalogListsChanged(renderedCachedItems, freshTitles);
      allTitles = freshTitles;
      if (changed) {
        renderCards();
      }
    } catch (err) {
      if (renderedCachedItems && renderedCachedItems.length > 0) {
        return;
      }
      gridEl.hidden = true;
      emptyEl.hidden = true;
      errorEl.hidden = false;
      countEl.textContent = '0 titles';
      try {
        handleFirestoreError(err, OperationType.LIST, 'titles');
      } catch {
        errorMsgEl.textContent = 'Could not load published titles from Firestore. Check your rules or connection.';
      }
    }
  }

  searchInput.addEventListener('input', () => {
    searchTerm = searchInput.value;
    searchClear.hidden = searchTerm.length === 0;
    if (searchTimerId !== null) {
      window.clearTimeout(searchTimerId);
    }
    searchTimerId = window.setTimeout(() => {
      searchTimerId = null;
      renderCards();
    }, 90);
  });

  searchClear.addEventListener('click', () => {
    if (searchTimerId !== null) {
      window.clearTimeout(searchTimerId);
      searchTimerId = null;
    }
    searchInput.value = '';
    searchTerm = '';
    searchClear.hidden = true;
    searchInput.focus();
    renderCards();
  });

  for (const tab of filterTabs) {
    tab.addEventListener('click', () => {
      activeType = tab.dataset.filter || 'All';
      for (const btn of filterTabs) {
        btn.setAttribute('aria-selected', btn === tab ? 'true' : 'false');
      }
      renderCards();
    });
  }

  resetFiltersBtn.addEventListener('click', () => {
    activeType = 'All';
    searchTerm = '';
    searchInput.value = '';
    searchClear.hidden = true;
    for (const btn of filterTabs) {
      btn.setAttribute('aria-selected', btn.dataset.filter === 'All' ? 'true' : 'false');
    }
    renderCards();
  });

  retryBtn.addEventListener('click', loadPublishedTitles);

  await loadPublishedTitles();
}

// ============================================================================
// Title Detail & Sequential Ad Unlock Flow
// ============================================================================

function renderAdSlot(container, stepNumber, totalSteps) {
  if (container.querySelector('#static-locker-banner')) {
    container.classList.add('has-ad');
    return;
  }

  container.replaceChildren();
  container.classList.remove('has-ad');

  const slotIndex = (stepNumber - 1) % Math.max(1, AD_SLOTS.length);
  const slot = AD_SLOTS[slotIndex];
  const rawCode = slot && typeof slot.code === 'string' ? slot.code.trim() : '';

  const appendStatusCopy = () => {
    const label = document.createElement('div');
    label.className = 'ad-slot-placeholder-title';
    label.textContent = `Step ${stepNumber} of ${totalSteps}`;

    const sub = document.createElement('div');
    sub.className = 'ad-slot-placeholder-sub';
    sub.textContent = `Tap below to open the sponsor page and stay out for at least ${getStepDuration()} seconds before returning.`;

    container.append(label, sub);
  };

  if (!rawCode) {
    appendStatusCopy();
    return;
  }

  const temp = document.createElement('template');
  temp.innerHTML = rawCode;
  const fragment = temp.content.cloneNode(true);

  const scripts = Array.from(fragment.querySelectorAll('script'));
  for (const oldScript of scripts) {
    const newScript = document.createElement('script');
    for (const attr of Array.from(oldScript.attributes)) {
      newScript.setAttribute(attr.name, attr.value);
    }
    newScript.textContent = oldScript.textContent;
    oldScript.replaceWith(newScript);
  }

  const hasVisibleMarkup = Array.from(fragment.children).some((el) => el.tagName !== 'SCRIPT');
  if (hasVisibleMarkup) {
    container.classList.add('has-ad');
  }

  container.appendChild(fragment);

  if (!hasVisibleMarkup) {
    appendStatusCopy();
  }
}

async function initTitlePage() {
  const titleId = urlParams.get('id')?.trim() || '';
  const loadingEl = document.getElementById('title-loading');
  const errorEl = document.getElementById('title-error');
  const errorHeading = document.getElementById('title-error-heading');
  const errorMsg = document.getElementById('title-error-msg');
  const layoutEl = document.getElementById('title-layout');
  const backLink = document.getElementById('back-to-catalog');

  if (isDemoMode) {
    backLink.href = './index.html?demo=1';
  }

  if (!titleId || !/^[a-zA-Z0-9_-]+$/.test(titleId)) {
    loadingEl.hidden = true;
    errorEl.hidden = false;
    errorHeading.textContent = 'Invalid title link';
    errorMsg.textContent = 'No valid title ID was provided in the URL.';
    return;
  }

  const posterImg = document.getElementById('detail-poster-img');
  const posterFallback = document.getElementById('detail-poster-fallback');
  const posterFallbackTitle = document.getElementById('detail-poster-fallback-title');
  const typeEl = document.getElementById('detail-type');
  const unlockCountEl = document.getElementById('detail-unlock-count');
  const titleEl = document.getElementById('detail-title');
  const descEl = document.getElementById('detail-description');

  const ringWrap = document.getElementById('progress-ring-wrap');
  const ringFill = document.getElementById('ring-fill');
  const ringLabel = document.getElementById('ring-label');
  const lockerHeading = document.getElementById('locker-heading');
  const lockerSubtext = document.getElementById('locker-subtext');

  const startPanel = document.getElementById('locker-start-panel');
  const startBtn = document.getElementById('start-unlock-btn');
  const startLabel = document.getElementById('start-unlock-label');

  const stepPanel = document.getElementById('locker-step-panel');
  const stepIndicator = document.getElementById('step-indicator');
  const countdownReadout = document.getElementById('countdown-readout');
  const visibilityBanner = document.getElementById('visibility-banner');
  const adSlotBox = document.getElementById('ad-slot-box');
  const nextStepBtn = document.getElementById('next-step-btn');

  const unlockedPanel = document.getElementById('locker-unlocked-panel');
  const redirectStatusText = document.getElementById('redirect-status-text');
  const redirectSecondsEl = document.getElementById('redirect-seconds');
  const watchNowBtn = document.getElementById('watch-now-btn');
  const cancelRedirectBtn = document.getElementById('cancel-redirect-btn');

  const totalSteps = getRequiredSteps();
  const stepDuration = getStepDuration();
  const redirectDelay = getRedirectDelay();
  const circumference = 2 * Math.PI * 36;
  ringFill.style.strokeDasharray = `${circumference}`;

  const storageKey = `kinovault_unlock_${titleId}`;
  const stepOverrideSec = isDemoMode ? Number(urlParams.get('stepSec')) : NaN;
  const effectiveStepDuration =
    Number.isFinite(stepOverrideSec) && stepOverrideSec >= 1 ? Math.floor(stepOverrideSec) : stepDuration;

  let currentTitle = null;
  let state = {
    phase: 'idle', // 'idle' | 'active' | 'unlocked'
    currentStep: 1,
    completedSteps: 0,
    awayStartedAt: 0,
    feedbackMessage: '',
    feedbackTone: 'info', // 'info' | 'error' | 'success'
    counted: false,
    dailymotionUrl: '',
  };

  let redirectTimerId = null;
  let redirectCancelled = false;
  let renderedStep = null;

  function loadSavedProgress() {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.totalSteps !== totalSteps) return;

      const phase = parsed.phase === 'active' || parsed.phase === 'unlocked' ? parsed.phase : 'idle';
      const completed = Math.max(0, Math.min(Number(parsed.completedSteps) || 0, totalSteps));
      const step = Math.max(1, Math.min(Number(parsed.currentStep) || 1, totalSteps));
      const awayStartedAt = Number.isFinite(parsed.awayStartedAt) && parsed.awayStartedAt > 0 ? parsed.awayStartedAt : 0;

      state = {
        phase,
        currentStep: step,
        completedSteps: completed,
        awayStartedAt,
        feedbackMessage: '',
        feedbackTone: 'info',
        counted: Boolean(parsed.counted),
        dailymotionUrl: typeof parsed.dailymotionUrl === 'string' ? parsed.dailymotionUrl : '',
      };
    } catch {
      // Ignore corrupt sessionStorage
    }
  }

  function saveProgress() {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          totalSteps,
          phase: state.phase,
          currentStep: state.currentStep,
          completedSteps: state.completedSteps,
          awayStartedAt: state.awayStartedAt,
          counted: state.counted,
          dailymotionUrl: state.dailymotionUrl,
        })
      );
    } catch {
      // Ignore storage quota issues
    }
  }

  function updateRingUi() {
    const offset = computeRingDashOffset(state.completedSteps, totalSteps, 36);
    ringFill.style.strokeDashoffset = `${offset}`;
    ringLabel.textContent = `${state.completedSteps}/${totalSteps}`;
    ringWrap.classList.toggle('is-unlocked', state.phase === 'unlocked');
  }

  function stopRedirectTimer() {
    if (redirectTimerId !== null) {
      window.clearInterval(redirectTimerId);
      redirectTimerId = null;
    }
  }

  function renderStepStatusUi() {
    countdownReadout.textContent = `${effectiveStepDuration}s away`;
    countdownReadout.classList.remove('is-ready');

    if (state.feedbackMessage) {
      visibilityBanner.hidden = false;
      visibilityBanner.textContent = state.feedbackMessage;
      visibilityBanner.className = `visibility-banner${
        state.feedbackTone === 'error'
          ? ' is-error'
          : state.feedbackTone === 'success'
            ? ' is-success'
            : ''
      }`;
    } else {
      visibilityBanner.hidden = true;
      visibilityBanner.textContent = '';
      visibilityBanner.className = 'visibility-banner';
    }

    nextStepBtn.disabled = false;
    nextStepBtn.textContent =
      state.currentStep >= totalSteps
        ? `Open Page & Stay ${effectiveStepDuration}s to Unlock`
        : `Open Page & Stay ${effectiveStepDuration}s`;
  }

  function startAutoRedirect(targetUrl) {
    stopRedirectTimer();
    redirectCancelled = false;

    if (!isSafeVideoUrl(targetUrl)) {
      redirectStatusText.textContent = 'Invalid or missing destination URL.';
      cancelRedirectBtn.hidden = true;
      return;
    }

    let left = redirectDelay;
    redirectSecondsEl.textContent = `${left}`;
    cancelRedirectBtn.hidden = false;

    redirectTimerId = window.setInterval(() => {
      if (redirectCancelled) {
        stopRedirectTimer();
        return;
      }
      left -= 1;
      if (left <= 0) {
        stopRedirectTimer();
        redirectStatusText.textContent = 'Opening link...';
        window.location.assign(targetUrl);
      } else {
        redirectSecondsEl.textContent = `${left}`;
      }
    }, 1000);
  }

  async function finalizeUnlock() {
    state.phase = 'unlocked';
    state.completedSteps = totalSteps;
    state.awayStartedAt = 0;
    state.feedbackMessage = '';
    saveProgress();

    updateRingUi();
    startPanel.hidden = true;
    stepPanel.hidden = true;
    unlockedPanel.hidden = false;
    lockerHeading.textContent = 'Unlocked';
    lockerSubtext.textContent = 'Verification complete. Your link is ready.';
    redirectStatusText.textContent = 'Fetching link...';
    watchNowBtn.setAttribute('aria-disabled', 'true');
    watchNowBtn.removeAttribute('href');

    if (isDemoMode) {
      if (!state.counted) {
        const records = getDemoRecords();
        const idx = records.findIndex((r) => r.id === titleId);
        if (idx >= 0) {
          records[idx].unlockCount = (records[idx].unlockCount || 0) + 1;
          saveDemoRecords(records);
          currentTitle.unlockCount = records[idx].unlockCount;
          unlockCountEl.textContent = `${currentTitle.unlockCount} unlocks`;
        }
        state.counted = true;
      }
      state.dailymotionUrl = currentTitle.dailymotionUrl;
      saveProgress();
      watchNowBtn.href = state.dailymotionUrl;
      watchNowBtn.removeAttribute('aria-disabled');
      redirectStatusText.textContent = 'Redirecting to your link in ';
      redirectSecondsEl.textContent = `${redirectDelay}`;
      redirectStatusText.append(redirectSecondsEl, 's...');
      startAutoRedirect(state.dailymotionUrl);
      return;
    }

    try {
      // Increment unlock count once per session when step 3 completes
      if (!state.counted) {
        try {
          await updateDoc(doc(db, 'titles', titleId), {
            unlockCount: increment(1),
          });
          state.counted = true;
          currentTitle.unlockCount = (currentTitle.unlockCount || 0) + 1;
          unlockCountEl.textContent = `${currentTitle.unlockCount} unlocks`;
          saveProgress();
          try {
            const rawCache = localStorage.getItem(CATALOG_CACHE_KEY);
            if (rawCache) {
              const parsedCache = JSON.parse(rawCache);
              if (parsedCache && Array.isArray(parsedCache.items)) {
                const idx = parsedCache.items.findIndex((item) => item && item.id === titleId);
                if (idx >= 0) {
                  parsedCache.items[idx].unlockCount = currentTitle.unlockCount;
                  localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(parsedCache));
                }
              }
            }
          } catch {
            // Ignore cache update errors
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `titles/${titleId}`);
        }
      }

      // Fetch destination URL from separate "links" collection only after final step completes
      let url = state.dailymotionUrl;
      if (!url) {
        try {
          const linkSnap = await withTransientRetry(() => getDoc(doc(db, 'links', titleId)));
          if (linkSnap.exists()) {
            url = linkSnap.data().dailymotionUrl || '';
            state.dailymotionUrl = url;
            saveProgress();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `links/${titleId}`);
        }
      }

      if (!isSafeVideoUrl(url)) {
        redirectStatusText.textContent = 'Destination link unavailable or invalid. Please contact the site admin.';
        cancelRedirectBtn.hidden = true;
        return;
      }

      watchNowBtn.href = url;
      watchNowBtn.removeAttribute('aria-disabled');
      redirectStatusText.textContent = 'Redirecting to your link in ';
      redirectSecondsEl.textContent = `${redirectDelay}`;
      redirectStatusText.append(redirectSecondsEl, 's...');
      startAutoRedirect(url);
    } catch {
      redirectStatusText.textContent = 'Could not retrieve the destination link. Please refresh and try again.';
      cancelRedirectBtn.hidden = true;
    }
  }

  function markUserLeft() {
    if (state.phase !== 'active') return;
    if (state.awayStartedAt <= 0) {
      state.awayStartedAt = Date.now();
      saveProgress();
    }
  }

  function handleUserReturn() {
    if (state.phase !== 'active' || state.awayStartedAt <= 0 || document.hidden) return;

    const result = evaluateAwayDuration(state.awayStartedAt, Date.now(), effectiveStepDuration);
    state.awayStartedAt = 0;

    if (!result.passed) {
      state.feedbackTone = 'error';
      state.feedbackMessage = `You returned after ${result.elapsedSeconds}s. Stay out on the opened page for at least ${effectiveStepDuration} seconds to move to the next step.`;
      saveProgress();
      renderPhase();
      return;
    }

    const finishedStep = state.currentStep;
    state.completedSteps = Math.min(totalSteps, finishedStep);

    if (state.completedSteps >= totalSteps) {
      finalizeUnlock();
      return;
    }

    state.currentStep += 1;
    state.feedbackTone = 'success';
    state.feedbackMessage = `Step ${finishedStep} verified! Complete Step ${state.currentStep} of ${totalSteps} to continue.`;
    saveProgress();
    renderPhase();
  }

  function renderPhase() {
    updateRingUi();

    if (state.phase === 'idle') {
      startPanel.hidden = false;
      stepPanel.hidden = true;
      unlockedPanel.hidden = true;
      lockerHeading.textContent = 'Content Locked';
      lockerSubtext.textContent = `Complete ${totalSteps} quick ${totalSteps === 1 ? 'step' : 'steps'} (stay ${effectiveStepDuration}s on each opened page) to reveal the watch link.`;
      startLabel.textContent =
        state.completedSteps > 0
          ? `Resume Unlock (${state.completedSteps}/${totalSteps})`
          : 'Unlock';
      return;
    }

    if (state.phase === 'active') {
      startPanel.hidden = true;
      stepPanel.hidden = false;
      unlockedPanel.hidden = true;
      lockerHeading.textContent = `Verification Step ${state.currentStep} of ${totalSteps}`;
      lockerSubtext.textContent = `Tap below, stay on the opened page for at least ${effectiveStepDuration} seconds, then return.`;
      stepIndicator.textContent = `Step ${state.currentStep} of ${totalSteps}`;
      if (renderedStep !== state.currentStep) {
        renderedStep = state.currentStep;
        renderAdSlot(adSlotBox, state.currentStep, totalSteps);
      }
      renderStepStatusUi();
      return;
    }

    if (state.phase === 'unlocked') {
      finalizeUnlock();
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      markUserLeft();
    } else {
      handleUserReturn();
    }
  });

  window.addEventListener('blur', () => {
    markUserLeft();
  });

  window.addEventListener('pagehide', () => {
    markUserLeft();
  });

  window.addEventListener('focus', () => {
    handleUserReturn();
  });

  window.addEventListener('pageshow', () => {
    handleUserReturn();
  });

  startBtn.addEventListener('click', () => {
    state.phase = 'active';
    state.currentStep = Math.min(totalSteps, state.completedSteps + 1);
    state.awayStartedAt = 0;
    state.feedbackMessage = '';
    state.feedbackTone = 'info';
    saveProgress();
    renderPhase();
  });

  nextStepBtn.addEventListener('click', () => {
    if (state.phase !== 'active') return;
    state.feedbackTone = 'info';
    state.feedbackMessage = `Stay on the opened page for at least ${effectiveStepDuration} seconds, then come back here to advance.`;
    renderStepStatusUi();
  });

  cancelRedirectBtn.addEventListener('click', () => {
    redirectCancelled = true;
    stopRedirectTimer();
    redirectStatusText.textContent = 'Auto-redirect cancelled. Use Watch Now whenever ready.';
    cancelRedirectBtn.hidden = true;
  });

  watchNowBtn.addEventListener('click', (e) => {
    if (!watchNowBtn.getAttribute('href') || watchNowBtn.getAttribute('href') === '#') {
      e.preventDefault();
      return;
    }
    redirectCancelled = true;
    stopRedirectTimer();
  });

  function applyTitleMetadata(item, previousPosterUrl = '') {
    document.title = `${item.title} — KinoVault`;
    const nextPoster = extractPosterUrl(item.posterUrl);
    if (!previousPosterUrl || nextPoster !== extractPosterUrl(previousPosterUrl)) {
      posterImg.decoding = 'async';
      attachPosterImage(
        posterImg,
        posterFallback,
        posterFallbackTitle,
        item.posterUrl,
        item.title
      );
    }
    typeEl.textContent = item.type || 'Drama';
    unlockCountEl.textContent = `${item.unlockCount || 0} unlocks`;
    titleEl.textContent = item.title || 'Untitled';
    descEl.textContent = item.description || 'No synopsis provided.';

    loadingEl.hidden = true;
    errorEl.hidden = true;
    layoutEl.hidden = false;
  }

  // Load title metadata (WITHOUT fetching links collection yet)
  let hydratedFromCache = false;
  try {
    if (isDemoMode) {
      const match = getDemoRecords().find((r) => r.id === titleId && r.published === true);
      if (!match) {
        loadingEl.hidden = true;
        errorEl.hidden = false;
        return;
      }
      currentTitle = { ...match };
      applyTitleMetadata(currentTitle);
      loadSavedProgress();
      if (state.phase === 'active' && state.awayStartedAt > 0 && !document.hidden) {
        handleUserReturn();
      } else {
        renderPhase();
      }
      return;
    }

    try {
      const cachedMatch = findCachedTitleById(localStorage.getItem(CATALOG_CACHE_KEY), titleId);
      if (cachedMatch) {
        currentTitle = cachedMatch;
        hydratedFromCache = true;
        applyTitleMetadata(currentTitle);
        loadSavedProgress();
        if (state.phase === 'active' && state.awayStartedAt > 0 && !document.hidden) {
          handleUserReturn();
        } else {
          renderPhase();
        }
      }
    } catch {
      // Ignore storage read issues
    }

    let snap;
    try {
      snap = await withTransientRetry(() => getDoc(doc(db, 'titles', titleId)));
    } catch (err) {
      if (hydratedFromCache) {
        return;
      }
      handleFirestoreError(err, OperationType.GET, `titles/${titleId}`);
    }

    if (!snap || !snap.exists() || snap.data().published !== true) {
      layoutEl.hidden = true;
      loadingEl.hidden = true;
      errorEl.hidden = false;
      return;
    }

    const previousPosterUrl = currentTitle?.posterUrl || '';
    currentTitle = { id: snap.id, ...snap.data() };
    applyTitleMetadata(currentTitle, hydratedFromCache ? previousPosterUrl : '');

    if (!hydratedFromCache) {
      loadSavedProgress();
      if (state.phase === 'active' && state.awayStartedAt > 0 && !document.hidden) {
        handleUserReturn();
      } else {
        renderPhase();
      }
    }
  } catch {
    if (hydratedFromCache) {
      return;
    }
    loadingEl.hidden = true;
    errorEl.hidden = false;
    errorHeading.textContent = 'Could not load title';
    errorMsg.textContent = 'Check your connection or Firestore rules and try again.';
  }
}

// ============================================================================
// Page Bootstrap
// ============================================================================

if (typeof document !== 'undefined') {
  if (!window.__kvVideoAdGuardInstalled) {
    window.__kvVideoAdGuardInstalled = true;
    const origError = console.error;
    console.error = (...args) => {
      if (isThirdPartyVideoAdLog(args)) {
        if (typeof console.warn === 'function') {
          console.warn(...args);
        }
        return;
      }
      origError.apply(console, args);
    };
  }
  const page = document.body?.dataset?.page;
  if (page === 'home') {
    initHomePage();
  } else if (page === 'title') {
    initTitlePage();
  }
}
