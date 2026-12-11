import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  sendEmailVerification,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  collection,
  query,
  limit,
  getDocs,
  getDoc,
  getDocFromServer,
  doc,
  writeBatch,
  updateDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import {
  FIREBASE_CONFIG,
  ADMIN_EMAIL,
  extractPosterUrl,
  isImgBbViewerUrl,
  isSafeVideoUrl as isValidDestinationUrl,
  makeTitleId,
  CATALOG_CACHE_KEY,
} from './config.js';

function invalidateCatalogCache() {
  try {
    localStorage.removeItem(CATALOG_CACHE_KEY);
  } catch {
    // Ignore storage issues
  }
}

function isValidPosterInput(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.length >= 1 &&
    trimmed.length <= 1000 &&
    (/^https?:\/\/.+/.test(trimmed) || trimmed.startsWith('/'))
  );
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
const auth = getAuth(app);

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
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

// ============================================================================
// Sample Catalog & Optional Demo Mode (?demo=1)
// ============================================================================

const SAMPLE_TITLES = [
  {
    id: 'shadow-palace',
    title: 'Shadow of the Joseon Palace',
    type: 'Drama',
    posterUrl: '/src/assets/images/poster_shadow_palace_1796961092760.jpg',
    description:
      'A royal archivist uncovers a forged edict inside the inner court during a monsoon siege, forcing an unlikely alliance to protect the crown.',
    published: true,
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
    dailymotionUrl: 'https://www.dailymotion.com/video/x8sample4',
  },
];

const urlParams = new URLSearchParams(window.location.search);
const isDemoMode = urlParams.get('demo') === '1';
const DEMO_STORAGE_KEY = 'kinovault_demo_catalog_v1';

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
  return SAMPLE_TITLES.map((item, i) => ({ ...item, unlockCount: [148, 312, 94, 227][i] || 0 }));
}

function saveDemoRecords(records) {
  try {
    sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage write issues
  }
}

// ============================================================================
// Admin UI Controller
// ============================================================================

const authLoadingEl = document.getElementById('admin-auth-loading');
const loginSectionEl = document.getElementById('admin-login-section');
const dashboardEl = document.getElementById('admin-dashboard');
const headerSignoutBtn = document.getElementById('header-signout-btn');

const authErrorBanner = document.getElementById('auth-error-banner');
const verifyEmailBanner = document.getElementById('verify-email-banner');
const sendVerifyBtn = document.getElementById('send-verify-btn');
const recheckVerifyBtn = document.getElementById('recheck-verify-btn');
const verifySignoutBtn = document.getElementById('verify-signout-btn');

const loginForm = document.getElementById('login-form');
const loginEmailInput = document.getElementById('login-email');
const loginPasswordInput = document.getElementById('login-password');
const loginSubmitBtn = document.getElementById('login-submit-btn');

const adminAccountLine = document.getElementById('admin-account-line');
const kpiTotalTitles = document.getElementById('kpi-total-titles');
const kpiPublishedTitles = document.getElementById('kpi-published-titles');
const kpiTotalUnlocks = document.getElementById('kpi-total-unlocks');
const dashboardFeedback = document.getElementById('dashboard-feedback');
const adminListEl = document.getElementById('admin-list');
const adminEmptyEl = document.getElementById('admin-empty');

const addTitleBtn = document.getElementById('add-title-btn');
const seedSampleBtn = document.getElementById('seed-sample-btn');
const emptyAddBtn = document.getElementById('empty-add-btn');
const emptySeedBtn = document.getElementById('empty-seed-btn');

const editorDialog = document.getElementById('title-editor-dialog');
const editorDialogTitle = document.getElementById('editor-dialog-title');
const editorCloseBtn = document.getElementById('editor-close-btn');
const editorCancelBtn = document.getElementById('editor-cancel-btn');
const editorErrorBanner = document.getElementById('editor-error-banner');
const editorForm = document.getElementById('title-editor-form');
const editIdInput = document.getElementById('edit-title-id');
const editTitleInput = document.getElementById('edit-title');
const editTypeSelect = document.getElementById('edit-type');
const editPosterInput = document.getElementById('edit-poster-url');
const editPosterPreviewWrap = document.getElementById('edit-poster-preview-wrap');
const editPosterPreviewImg = document.getElementById('edit-poster-preview-img');
const editPosterPreviewStatus = document.getElementById('edit-poster-preview-status');
const editDescInput = document.getElementById('edit-description');
const editUrlInput = document.getElementById('edit-dailymotion-url');
const editPublishedInput = document.getElementById('edit-published');
const editorSaveBtn = document.getElementById('editor-save-btn');

const deleteDialog = document.getElementById('delete-dialog');
const deleteDialogBody = document.getElementById('delete-dialog-body');
const deleteCloseBtn = document.getElementById('delete-close-btn');
const deleteCancelBtn = document.getElementById('delete-cancel-btn');
const deleteConfirmBtn = document.getElementById('delete-confirm-btn');

let titlesCache = [];
let pendingDeleteItem = null;
let demoSignedIn = false;

function showAuthError(message) {
  authErrorBanner.textContent = message;
  authErrorBanner.hidden = !message;
}

function showDashboardFeedback(message, isError = false) {
  dashboardFeedback.textContent = message;
  dashboardFeedback.className = `alert-banner ${isError ? 'alert-error' : 'alert-info'}`;
  dashboardFeedback.hidden = !message;
}

function renderDashboard(items) {
  titlesCache = items;
  const totalCount = items.length;
  const publishedCount = items.filter((t) => t.published === true).length;
  const totalUnlocks = items.reduce((sum, t) => sum + (Number(t.unlockCount) || 0), 0);

  kpiTotalTitles.textContent = `${totalCount}`;
  kpiPublishedTitles.textContent = `${publishedCount}`;
  kpiTotalUnlocks.textContent = `${totalUnlocks}`;

  adminListEl.replaceChildren();
  if (items.length === 0) {
    adminListEl.hidden = true;
    adminEmptyEl.hidden = false;
    return;
  }

  adminEmptyEl.hidden = true;
  adminListEl.hidden = false;

  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const row = document.createElement('article');
    row.className = 'admin-item';

    const thumb = document.createElement('img');
    thumb.className = 'admin-thumb';
    thumb.alt = `${item.title} poster`;
    thumb.setAttribute('referrerpolicy', 'no-referrer');
    thumb.src = extractPosterUrl(item.posterUrl || '');
    thumb.onerror = () => {
      thumb.removeAttribute('src');
    };

    const info = document.createElement('div');
    info.className = 'admin-item-info';

    const titleEl = document.createElement('h2');
    titleEl.className = 'admin-item-title';
    titleEl.textContent = item.title;

    const meta = document.createElement('div');
    meta.className = 'admin-item-meta';

    const typeSpan = document.createElement('span');
    typeSpan.textContent = item.type;

    const sep1 = document.createElement('span');
    sep1.setAttribute('aria-hidden', 'true');
    sep1.textContent = '·';

    const statusSpan = document.createElement('span');
    statusSpan.className = item.published ? 'status-text-pub' : 'status-text-draft';
    statusSpan.textContent = item.published ? 'Published' : 'Draft';

    const sep2 = document.createElement('span');
    sep2.setAttribute('aria-hidden', 'true');
    sep2.textContent = '·';

    const unlockSpan = document.createElement('span');
    unlockSpan.className = 'tabular-nums';
    unlockSpan.textContent = `${item.unlockCount || 0} unlocks`;

    meta.append(typeSpan, sep1, statusSpan, sep2, unlockSpan);
    info.append(titleEl, meta);

    const actions = document.createElement('div');
    actions.className = 'admin-item-actions';

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'btn btn-secondary btn-sm';
    toggleBtn.type = 'button';
    toggleBtn.textContent = item.published ? 'Unpublish' : 'Publish';
    toggleBtn.setAttribute('aria-label', `${item.published ? 'Unpublish' : 'Publish'} '${item.title}'`);
    toggleBtn.addEventListener('click', () => handleTogglePublished(item));

    const editBtn = document.createElement('button');
    editBtn.className = 'btn btn-secondary btn-sm';
    editBtn.type = 'button';
    editBtn.textContent = 'Edit';
    editBtn.setAttribute('aria-label', `Edit '${item.title}'`);
    editBtn.addEventListener('click', () => openEditor(item));

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn btn-danger btn-sm';
    deleteBtn.type = 'button';
    deleteBtn.textContent = 'Delete';
    deleteBtn.setAttribute('aria-label', `Delete '${item.title}'`);
    deleteBtn.addEventListener('click', () => openDeleteModal(item));

    actions.append(toggleBtn, editBtn, deleteBtn);
    row.append(thumb, info, actions);
    fragment.appendChild(row);
  }

  adminListEl.appendChild(fragment);
}

async function loadAdminCatalog() {
  if (isDemoMode) {
    renderDashboard(getDemoRecords());
    return;
  }

  try {
    const q = query(collection(db, 'titles'), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const aMs = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const bMs = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return bMs - aMs;
      });
    renderDashboard(items);
  } catch (err) {
    showDashboardFeedback('Failed to load catalog from Firestore.', true);
    handleFirestoreError(err, OperationType.LIST, 'titles');
  }
}

async function openEditor(item = null) {
  editorErrorBanner.hidden = true;
  editorErrorBanner.textContent = '';

  if (item) {
    editorDialogTitle.textContent = 'Edit Title';
    editIdInput.value = item.id;
    editTitleInput.value = item.title || '';
    editTypeSelect.value = item.type === 'Anime' ? 'Anime' : 'Drama';
    editPosterInput.value = item.posterUrl || '';
    editDescInput.value = item.description || '';
    editPublishedInput.checked = item.published !== false;
    editUrlInput.value = item.dailymotionUrl || '';

    if (!isDemoMode && !item.dailymotionUrl) {
      editUrlInput.placeholder = 'Loading link...';
      try {
        const linkSnap = await getDoc(doc(db, 'links', item.id));
        if (linkSnap.exists()) {
          editUrlInput.value = linkSnap.data().dailymotionUrl || '';
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `links/${item.id}`);
      } finally {
        editUrlInput.placeholder = 'https://example.com/...';
      }
    }
  } else {
    editorDialogTitle.textContent = 'Add Title';
    editorForm.reset();
    editIdInput.value = '';
    editTypeSelect.value = 'Drama';
    editPublishedInput.checked = true;
  }

  editorDialog.showModal();
  updatePosterPreview();
}

function updatePosterPreview() {
  const extracted = extractPosterUrl(editPosterInput.value);
  if (!extracted) {
    editPosterPreviewWrap.hidden = true;
    editPosterPreviewImg.removeAttribute('src');
    return;
  }

  editPosterPreviewWrap.hidden = false;
  if (isImgBbViewerUrl(extracted)) {
    editPosterPreviewImg.hidden = true;
    editPosterPreviewImg.removeAttribute('src');
    editPosterPreviewStatus.className = 'poster-preview-status is-error';
    editPosterPreviewStatus.textContent =
      'Viewer link detected (ibb.co/...). On ImgBB, pick "Direct links" (i.ibb.co/...) or "HTML full linked".';
    return;
  }

  editPosterPreviewImg.hidden = false;
  editPosterPreviewStatus.className = 'poster-preview-status';
  editPosterPreviewStatus.textContent = 'Loading poster preview...';
  editPosterPreviewImg.onload = () => {
    editPosterPreviewStatus.className = 'poster-preview-status';
    editPosterPreviewStatus.textContent = 'Poster image loaded and ready.';
  };
  editPosterPreviewImg.onerror = () => {
    editPosterPreviewImg.hidden = true;
    editPosterPreviewStatus.className = 'poster-preview-status is-error';
    editPosterPreviewStatus.textContent =
      'Could not load image from this URL. Make sure it points directly to an image file.';
  };
  editPosterPreviewImg.src = extracted;
}

function openDeleteModal(item) {
  pendingDeleteItem = item;
  deleteDialogBody.textContent = `Delete "${item.title}" and its protected destination link? This cannot be undone.`;
  deleteDialog.showModal();
}

async function handleTogglePublished(item) {
  const nextPublished = !item.published;
  if (isDemoMode) {
    const records = getDemoRecords().map((r) =>
      r.id === item.id ? { ...r, published: nextPublished } : r
    );
    saveDemoRecords(records);
    renderDashboard(records);
    showDashboardFeedback(`Updated "${item.title}" to ${nextPublished ? 'Published' : 'Draft'}.`);
    return;
  }

  try {
    await updateDoc(doc(db, 'titles', item.id), {
      published: nextPublished,
      updatedAt: serverTimestamp(),
    });
    invalidateCatalogCache();
    showDashboardFeedback(`Updated "${item.title}" to ${nextPublished ? 'Published' : 'Draft'}.`);
    await loadAdminCatalog();
  } catch (err) {
    showDashboardFeedback('Could not update publish status.', true);
    handleFirestoreError(err, OperationType.UPDATE, `titles/${item.id}`);
  }
}

async function handleSaveTitle(event) {
  event.preventDefault();
  editorErrorBanner.hidden = true;

  const existingId = editIdInput.value.trim();
  const title = editTitleInput.value.trim().slice(0, 160);
  const type = editTypeSelect.value === 'Anime' ? 'Anime' : 'Drama';
  const posterUrl = extractPosterUrl(editPosterInput.value).slice(0, 1000);
  const description = editDescInput.value.trim().slice(0, 3000);
  const dailymotionUrl = editUrlInput.value.trim().slice(0, 1000);
  const published = Boolean(editPublishedInput.checked);

  if (!title) {
    editorErrorBanner.textContent = 'Please enter a title name.';
    editorErrorBanner.hidden = false;
    return;
  }
  if (isImgBbViewerUrl(posterUrl)) {
    editorErrorBanner.textContent =
      'That is an ImgBB viewer page link (ibb.co/...), not an image file. On ImgBB, choose "Direct links" (i.ibb.co/...) or "HTML full linked".';
    editorErrorBanner.hidden = false;
    return;
  }
  if (!isValidPosterInput(posterUrl)) {
    editorErrorBanner.textContent =
      'Please enter a valid https:// image URL or paste an ImgBB embed code containing an image URL.';
    editorErrorBanner.hidden = false;
    return;
  }
  if (!isValidDestinationUrl(dailymotionUrl)) {
    editorErrorBanner.textContent = 'Destination link must be a valid http:// or https:// URL.';
    editorErrorBanner.hidden = false;
    return;
  }

  editorSaveBtn.disabled = true;
  editorSaveBtn.textContent = 'Saving...';

  try {
    if (isDemoMode) {
      const records = getDemoRecords();
      if (existingId) {
        const next = records.map((r) =>
          r.id === existingId
            ? { ...r, title, type, posterUrl, description, dailymotionUrl, published }
            : r
        );
        saveDemoRecords(next);
        renderDashboard(next);
      } else {
        const newRecord = {
          id: makeTitleId(title),
          title,
          type,
          posterUrl,
          description,
          dailymotionUrl,
          published,
          unlockCount: 0,
        };
        const next = [newRecord, ...records];
        saveDemoRecords(next);
        renderDashboard(next);
      }
      editorDialog.close();
      showDashboardFeedback(`Saved "${title}".`);
      return;
    }

    const titleId = existingId || makeTitleId(title);
    const batch = writeBatch(db);
    const titleRef = doc(db, 'titles', titleId);
    const linkRef = doc(db, 'links', titleId);

    if (existingId) {
      const prev = titlesCache.find((t) => t.id === existingId);
      batch.update(titleRef, {
        title,
        type,
        posterUrl,
        description,
        published,
        updatedAt: serverTimestamp(),
      });
      batch.set(linkRef, {
        titleId,
        dailymotionUrl,
        updatedAt: serverTimestamp(),
      });
      if (!prev) {
        throw new Error('Title not found in cache.');
      }
    } else {
      batch.set(titleRef, {
        title,
        type,
        posterUrl,
        description,
        published,
        unlockCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(linkRef, {
        titleId,
        dailymotionUrl,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    invalidateCatalogCache();
    editorDialog.close();
    showDashboardFeedback(`Saved "${title}".`);
    await loadAdminCatalog();
  } catch (err) {
    editorErrorBanner.textContent = 'Could not save title. Check Firestore permissions and field values.';
    editorErrorBanner.hidden = false;
    handleFirestoreError(err, OperationType.WRITE, 'titles');
  } finally {
    editorSaveBtn.disabled = false;
    editorSaveBtn.textContent = 'Save Title';
  }
}

async function handleConfirmDelete() {
  if (!pendingDeleteItem) return;
  const target = pendingDeleteItem;
  deleteConfirmBtn.disabled = true;
  deleteConfirmBtn.textContent = 'Deleting...';

  try {
    if (isDemoMode) {
      const next = getDemoRecords().filter((r) => r.id !== target.id);
      saveDemoRecords(next);
      renderDashboard(next);
      deleteDialog.close();
      showDashboardFeedback(`Deleted "${target.title}".`);
      return;
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'titles', target.id));
    batch.delete(doc(db, 'links', target.id));
    await batch.commit();
    invalidateCatalogCache();
    deleteDialog.close();
    showDashboardFeedback(`Deleted "${target.title}".`);
    await loadAdminCatalog();
  } catch (err) {
    showDashboardFeedback(`Could not delete "${target.title}".`, true);
    handleFirestoreError(err, OperationType.DELETE, `titles/${target.id}`);
  } finally {
    pendingDeleteItem = null;
    deleteConfirmBtn.disabled = false;
    deleteConfirmBtn.textContent = 'Delete';
  }
}

async function handleLoadSampleCatalog() {
  if (isDemoMode) {
    const seeded = SAMPLE_TITLES.map((item, i) => ({
      ...item,
      unlockCount: [148, 312, 94, 227][i] || 0,
    }));
    saveDemoRecords(seeded);
    renderDashboard(seeded);
    showDashboardFeedback('Sample catalog loaded.');
    return;
  }

  seedSampleBtn.disabled = true;
  emptySeedBtn.disabled = true;

  try {
    const batch = writeBatch(db);
    let added = 0;
    for (const sample of SAMPLE_TITLES) {
      if (titlesCache.some((t) => t.id === sample.id)) continue;
      batch.set(doc(db, 'titles', sample.id), {
        title: sample.title,
        type: sample.type,
        posterUrl: sample.posterUrl,
        description: sample.description,
        published: sample.published,
        unlockCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'links', sample.id), {
        titleId: sample.id,
        dailymotionUrl: sample.dailymotionUrl,
        updatedAt: serverTimestamp(),
      });
      added += 1;
    }

    if (added === 0) {
      showDashboardFeedback('Sample titles are already in Firestore.');
      return;
    }

    await batch.commit();
    invalidateCatalogCache();
    showDashboardFeedback(`Loaded ${added} sample titles into Firestore.`);
    await loadAdminCatalog();
  } catch (err) {
    showDashboardFeedback('Failed to load sample catalog.', true);
    handleFirestoreError(err, OperationType.WRITE, 'titles');
  } finally {
    seedSampleBtn.disabled = false;
    emptySeedBtn.disabled = false;
  }
}

// ============================================================================
// Authentication Lifecycle
// ============================================================================

function showLoginScreen() {
  authLoadingEl.hidden = true;
  dashboardEl.hidden = true;
  loginSectionEl.hidden = false;
  headerSignoutBtn.hidden = true;
}

function showDashboardScreen(email) {
  authLoadingEl.hidden = true;
  loginSectionEl.hidden = true;
  dashboardEl.hidden = false;
  headerSignoutBtn.hidden = false;
  adminAccountLine.textContent = `Signed in as ${email}`;
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showAuthError('');
  verifyEmailBanner.hidden = true;

  const email = loginEmailInput.value.trim().toLowerCase();
  const password = loginPasswordInput.value;

  if (email !== ADMIN_EMAIL.toLowerCase()) {
    showAuthError(`Access restricted. Only ${ADMIN_EMAIL} can sign in.`);
    return;
  }

  if (isDemoMode) {
    if (!password) {
      showAuthError('Please enter a password.');
      return;
    }
    demoSignedIn = true;
    showDashboardScreen(email);
    await loadAdminCatalog();
    return;
  }

  loginSubmitBtn.disabled = true;
  loginSubmitBtn.textContent = 'Signing In...';

  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'auth/operation-not-allowed') {
      showAuthError(
        'Email/Password sign-in is disabled in Firebase Console. Enable it under Authentication -> Sign-in method.'
      );
    } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      showAuthError('Invalid email or password.');
    } else {
      showAuthError(err?.message || 'Sign in failed.');
    }
  } finally {
    loginSubmitBtn.disabled = false;
    loginSubmitBtn.textContent = 'Sign In';
  }
});

headerSignoutBtn.addEventListener('click', async () => {
  if (isDemoMode) {
    demoSignedIn = false;
    showLoginScreen();
    return;
  }
  await signOut(auth);
});

verifySignoutBtn.addEventListener('click', async () => {
  verifyEmailBanner.hidden = true;
  await signOut(auth);
});

sendVerifyBtn.addEventListener('click', async () => {
  if (!auth.currentUser) return;
  sendVerifyBtn.disabled = true;
  try {
    await sendEmailVerification(auth.currentUser);
    showAuthError('');
    verifyEmailBanner.querySelector('span').textContent =
      `Verification email sent to ${auth.currentUser.email}. Open the link, then tap "I Verified It".`;
  } catch (err) {
    showAuthError(err?.message || 'Could not send verification email.');
  } finally {
    sendVerifyBtn.disabled = false;
  }
});

recheckVerifyBtn.addEventListener('click', async () => {
  if (!auth.currentUser) return;
  await auth.currentUser.reload();
  if (auth.currentUser.emailVerified) {
    verifyEmailBanner.hidden = true;
    showDashboardScreen(auth.currentUser.email);
    await loadAdminCatalog();
  } else {
    showAuthError('Email is still not verified yet. Please click the verification link in your inbox.');
  }
});

addTitleBtn.addEventListener('click', () => openEditor(null));
emptyAddBtn.addEventListener('click', () => openEditor(null));
seedSampleBtn.addEventListener('click', handleLoadSampleCatalog);
emptySeedBtn.addEventListener('click', handleLoadSampleCatalog);

editorCloseBtn.addEventListener('click', () => editorDialog.close());
editorCancelBtn.addEventListener('click', () => editorDialog.close());
editPosterInput.addEventListener('input', updatePosterPreview);
editorForm.addEventListener('submit', handleSaveTitle);

deleteCloseBtn.addEventListener('click', () => deleteDialog.close());
deleteCancelBtn.addEventListener('click', () => deleteDialog.close());
deleteConfirmBtn.addEventListener('click', handleConfirmDelete);

if (isDemoMode) {
  loginEmailInput.value = ADMIN_EMAIL;
  if (demoSignedIn) {
    showDashboardScreen(ADMIN_EMAIL);
    loadAdminCatalog();
  } else {
    showLoginScreen();
  }
} else {
  testConnection();
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      verifyEmailBanner.hidden = true;
      showLoginScreen();
      return;
    }

    const userEmail = (user.email || '').toLowerCase();
    if (userEmail !== ADMIN_EMAIL.toLowerCase()) {
      await signOut(auth);
      showLoginScreen();
      showAuthError(`Access restricted to ${ADMIN_EMAIL}. Signed out unauthorized account.`);
      return;
    }

    if (!user.emailVerified) {
      showLoginScreen();
      verifyEmailBanner.hidden = false;
      return;
    }

    verifyEmailBanner.hidden = true;
    showAuthError('');
    showDashboardScreen(user.email);
    await loadAdminCatalog();
  });
}
