import '@milkdown/crepe/theme/common/prosemirror.css';
import '@milkdown/crepe/theme/common/block-edit.css';
import '@milkdown/crepe/theme/common/code-mirror.css';
import '@milkdown/crepe/theme/common/cursor.css';
import '@milkdown/crepe/theme/common/image-block.css';
import '@milkdown/crepe/theme/common/latex.css';
import '@milkdown/crepe/theme/common/link-tooltip.css';
import '@milkdown/crepe/theme/common/placeholder.css';
import '@milkdown/crepe/theme/common/toolbar.css';
import './editor.css';
import { LiveEditor } from './live-editor';
import { openMdx } from './mdx';

let hmrRefreshTimer: number | null = null;
let saveFallbackRefreshTimer: number | null = null;

function cancelPendingPreviewSync() {
  if (hmrRefreshTimer !== null) {
    window.clearTimeout(hmrRefreshTimer);
    hmrRefreshTimer = null;
  }
  if (saveFallbackRefreshTimer !== null) {
    window.clearTimeout(saveFallbackRefreshTimer);
    saveFallbackRefreshTimer = null;
  }
}

function scheduleHmrPreviewRefresh() {
  if (saveFallbackRefreshTimer !== null) {
    window.clearTimeout(saveFallbackRefreshTimer);
    saveFallbackRefreshTimer = null;
  }
  if (hmrRefreshTimer !== null) {
    window.clearTimeout(hmrRefreshTimer);
  }
  hmrRefreshTimer = window.setTimeout(() => {
    hmrRefreshTimer = null;
    if (activeUrlSlug) {
      void refreshPreview(activeUrlSlug, { waitForNewRoute: false, delayMs: 0 });
    }
  }, 120);
}

if (import.meta.hot) {
  import.meta.hot.on('vite:beforeFullReload', (payload: { path?: string }) => {
    payload.path = '/__editor-prevent-reload.html';
    scheduleHmrPreviewRefresh();
  });
}

type PostExt = '.md' | '.mdx';

interface PostFrontmatter {
  title: string;
  description: string;
  pubDate: string;
  updatedDate: string;
  heroImage: string;
  draft: boolean;
  unlisted: boolean;
}

interface PostSummary extends PostFrontmatter {
  slug: string;
  ext: PostExt;
  urlSlug: string;
}

interface PostDocument {
  slug: string;
  ext: PostExt;
  urlSlug: string;
  frontmatter: PostFrontmatter;
  body: string;
  version: string;
}

type EditorMode = 'wysiwyg' | 'raw';
type LayoutMode = 'write' | 'split' | 'preview';
type FilterMode = 'all' | 'drafts' | 'published';

const studioEl = document.getElementById('editor-app')!;
const postSwitcherBtn = document.getElementById('post-switcher-btn') as HTMLButtonElement;
const postSwitcherPopover = document.getElementById('post-switcher-popover')!;
const postSwitcherBackdrop = document.getElementById('post-switcher-backdrop')!;
const currentSlugLabel = document.getElementById('current-slug-label')!;
const saveStatusEl = document.getElementById('save-status')!;
const statusDraftBtn = document.getElementById('status-draft-btn') as HTMLButtonElement;
const statusPublishedBtn = document.getElementById('status-published-btn') as HTMLButtonElement;
const statusUnlistedBtn = document.getElementById('status-unlisted-btn') as HTMLButtonElement;
const modeWysiwygBtn = document.getElementById('mode-wysiwyg-btn') as HTMLButtonElement;
const modeRawBtn = document.getElementById('mode-raw-btn') as HTMLButtonElement;
const layoutWriteBtn = document.getElementById('layout-write-btn') as HTMLButtonElement;
const layoutSplitBtn = document.getElementById('layout-split-btn') as HTMLButtonElement;
const layoutPreviewBtn = document.getElementById('layout-preview-btn') as HTMLButtonElement;
const autosaveCheckbox = document.getElementById('autosave-checkbox') as HTMLInputElement;
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;
const openPostLink = document.getElementById('open-post-link') as HTMLAnchorElement;
const newPostBtn = document.getElementById('new-post-btn') as HTMLButtonElement;
const postListEl = document.getElementById('post-list')!;
const filterButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.filter-btn'));

const metaTitleInput = document.getElementById('meta-title') as HTMLTextAreaElement;
const postDateEl = document.getElementById('post-date') as HTMLTimeElement;
const metaDescriptionInput = document.getElementById('meta-description') as HTMLInputElement;
const metaSlugInput = document.getElementById('meta-slug') as HTMLInputElement;
const metaPubDateInput = document.getElementById('meta-pubdate') as HTMLInputElement;
const metaUpdatedDateInput = document.getElementById('meta-updateddate') as HTMLInputElement;
const metaHeroImageInput = document.getElementById('meta-heroimage') as HTMLInputElement;
const toggleMetaBtn = document.getElementById('toggle-meta-btn') as HTMLButtonElement;
const metaFieldsEl = document.getElementById('meta-fields')!;
const deletePostBtn = document.getElementById('delete-post-btn') as HTMLButtonElement;

const noticeEl = document.getElementById('editor-notice')!;
const staleDialog = document.getElementById('stale-dialog') as HTMLDialogElement;
const articleEl = document.getElementById('post-article')!;
const milkdownRoot = document.getElementById('milkdown-root')!;
const editorScroll = document.getElementById('editor-scroll')!;
const rawEditor = document.getElementById('raw-editor') as HTMLTextAreaElement;

const workspaceEl = document.getElementById('workspace')!;
const editorPane = document.getElementById('editor-pane')!;
const previewPane = document.getElementById('preview-pane')!;
const splitDivider = document.getElementById('split-divider')!;
const previewUrlEl = document.getElementById('preview-url')!;
const refreshPreviewBtn = document.getElementById('refresh-preview-btn') as HTMLButtonElement;
const previewIframeA = document.getElementById('preview-iframe-a') as HTMLIFrameElement;
const previewIframeB = document.getElementById('preview-iframe-b') as HTMLIFrameElement;
const previewOverlay = document.getElementById('preview-overlay')!;

let activePreviewFrame: HTMLIFrameElement = previewIframeA;
let stagingPreviewFrame: HTMLIFrameElement = previewIframeB;
let activePreviewPath: string | null = null;

const newPostDialog = document.getElementById('new-post-dialog') as HTMLDialogElement;
const newPostForm = document.getElementById('new-post-form') as HTMLFormElement;
const newPostTitleInput = document.getElementById('new-post-title') as HTMLInputElement;
const newPostSlugInput = document.getElementById('new-post-slug') as HTMLInputElement;
const newPostDescriptionInput = document.getElementById('new-post-description') as HTMLInputElement;
const newPostError = document.getElementById('new-post-error')!;
const cancelNewPostBtn = document.getElementById('cancel-new-post-btn') as HTMLButtonElement;

let posts: PostSummary[] = [];
let activeSlug: string | null = null;
let activeExt: PostExt = '.md';
let activeUrlSlug: string | null = null;
let activeFrontmatter: PostFrontmatter = {
  title: '',
  description: '',
  pubDate: todayYmd(),
  updatedDate: '',
  heroImage: '',
  draft: true,
  unlisted: false,
};
let activeBody = '';
/** The version of the file that the open post was read from, or last saved as. */
let activeVersion: string | null = null;
/** The surface that has the text of the open post. `null` while one is being set up. */
let editorMode: EditorMode | null = null;
let preferredMode: EditorMode = 'wysiwyg';
let filterMode: FilterMode = 'all';
let liveEditor: LiveEditor | null = null;
let isDirty = false;
let isSaving = false;
let saveQueued = false;
let activeSavePromise: Promise<boolean> | null = null;
let editRevision = 0;
let postSessionId = 0;
let openRequestId = 0;
let mountId = 0;
let locks = 0;
let postSwitcherOpen = false;
let autosaveTimer: number | null = null;
let slugEditedManually = false;
let previewRequestId = 0;
let previewOverlayTimer: number | null = null;
const frameLoadCleanups = new WeakMap<HTMLIFrameElement, () => void>();

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function setSaveStatus(state: 'saved' | 'dirty' | 'saving' | 'error', text: string) {
  saveStatusEl.dataset.state = state;
  saveStatusEl.textContent = text;
}

function updateUrlSlug(slug: string | null) {
  const url = new URL(window.location.href);
  if (slug) {
    url.searchParams.set('slug', slug);
  } else {
    url.searchParams.delete('slug');
  }
  window.history.replaceState({}, '', url.toString());
}

function syncStatusButtons() {
  statusDraftBtn.dataset.active = String(activeFrontmatter.draft);
  statusPublishedBtn.dataset.active = String(!activeFrontmatter.draft);
  statusUnlistedBtn.dataset.active = String(activeFrontmatter.unlisted);
  statusUnlistedBtn.setAttribute('aria-pressed', String(activeFrontmatter.unlisted));
}

function setInputIfUnfocused(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  if (document.activeElement !== el) {
    el.value = value;
  }
}

function fitTitle() {
  metaTitleInput.style.height = 'auto';
  metaTitleInput.style.height = `${metaTitleInput.scrollHeight}px`;
}

function formatPostDate(ymd: string): string {
  const date = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(date.valueOf())) return '';
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

function syncMetadataInputs() {
  setInputIfUnfocused(metaTitleInput, activeFrontmatter.title);
  setInputIfUnfocused(metaDescriptionInput, activeFrontmatter.description);
  setInputIfUnfocused(metaSlugInput, activeSlug ?? '');
  setInputIfUnfocused(metaPubDateInput, activeFrontmatter.pubDate);
  setInputIfUnfocused(metaUpdatedDateInput, activeFrontmatter.updatedDate);
  setInputIfUnfocused(metaHeroImageInput, activeFrontmatter.heroImage);
  fitTitle();
  postDateEl.textContent = formatPostDate(activeFrontmatter.pubDate);
  currentSlugLabel.textContent = activeSlug ? `${activeSlug}${activeExt}` : 'No post selected';
  const postHref = activeUrlSlug ? `/posts/${encodeURIComponent(activeUrlSlug)}/` : '/';
  openPostLink.href = postHref;
  previewUrlEl.textContent = postHref;
  syncStatusButtons();
}

function positionPostSwitcher() {
  const rect = postSwitcherBtn.getBoundingClientRect();
  const popoverWidth = Math.min(320, window.innerWidth - 24);
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - popoverWidth - 12);
  const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - 160));
  postSwitcherPopover.style.left = `${left}px`;
  postSwitcherPopover.style.top = `${top}px`;
}

function setPostSwitcherOpen(open: boolean) {
  postSwitcherOpen = open;
  postSwitcherBtn.setAttribute('aria-expanded', String(open));
  postSwitcherPopover.hidden = !open;
  postSwitcherBackdrop.hidden = !open;
  if (open) {
    positionPostSwitcher();
  }
}

function renderPostList() {
  postListEl.innerHTML = '';

  const filtered = posts.filter((post) => {
    if (filterMode === 'drafts') return post.draft;
    if (filterMode === 'published') return !post.draft;
    return true;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('li');
    empty.style.padding = '0.9rem 0.65rem';
    empty.style.fontFamily = 'var(--font-mono)';
    empty.style.fontSize = '0.76rem';
    empty.style.color = 'var(--text-muted)';
    empty.textContent = filterMode === 'drafts' ? 'No drafts yet.' : 'No posts found.';
    postListEl.appendChild(empty);
    return;
  }

  for (const post of filtered) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'post-switcher-item';
    btn.dataset.selected = String(post.slug === activeSlug);

    const title = document.createElement('span');
    title.className = 'post-switcher-title';
    title.textContent = post.title || post.slug;

    const meta = document.createElement('span');
    meta.className = 'post-switcher-meta';

    const dateSpan = document.createElement('span');
    dateSpan.textContent = post.pubDate || '';
    meta.appendChild(dateSpan);

    if (post.draft) {
      const badge = document.createElement('span');
      badge.className = 'pill-draft';
      badge.textContent = 'Draft';
      meta.appendChild(badge);
    }

    if (post.unlisted) {
      const badge = document.createElement('span');
      badge.className = 'pill-unlisted';
      badge.textContent = 'Unlisted';
      meta.appendChild(badge);
    }

    if (post.ext === '.mdx') {
      const badge = document.createElement('span');
      badge.className = 'pill-mdx';
      badge.textContent = 'MDX';
      meta.appendChild(badge);
    }

    btn.appendChild(title);
    btn.appendChild(meta);
    btn.addEventListener('click', () => {
      setPostSwitcherOpen(false);
      if (post.slug !== activeSlug) {
        void openPost(post.slug);
      }
    });

    li.appendChild(btn);
    postListEl.appendChild(li);
  }
}

async function fetchPostList(): Promise<PostSummary[]> {
  const res = await fetch('/__editor/api/posts', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to list posts (${res.status})`);
  }
  const data = (await res.json()) as { posts: PostSummary[] };
  posts = data.posts;
  renderPostList();
  return posts;
}

async function uploadImage(file: File): Promise<string> {
  const res = await fetch('/__editor/api/upload', {
    method: 'POST',
    headers: {
      'X-Filename': file.name || 'image.png',
    },
    body: file,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Upload failed' }));
    throw new Error(err.error || 'Image upload failed');
  }
  const data = (await res.json()) as { url: string };
  return data.url;
}

async function unmountLiveEditor() {
  mountId += 1;
  const old = liveEditor;
  liveEditor = null;
  await old?.destroy();
  milkdownRoot.replaceChildren();
}

/** Returns false when another post or mode was opened in the meantime. */
async function mountLiveEditor(body: string): Promise<boolean> {
  await unmountLiveEditor();
  const id = ++mountId;
  // An editor of its own root: one that turns out to be stale never touches the current one.
  const root = document.createElement('div');
  const editor = await LiveEditor.create({
    root,
    body,
    mdxSlug: activeExt === '.mdx' ? activeSlug : null,
    uploadImage,
    onChange: (next) => {
      if (id !== mountId || next === activeBody) return;
      activeBody = next;
      showNotice(null);
      markDirty();
    },
    onRefused: () => showNotice('Components and HTML blocks can only be removed in Source.'),
  });
  if (id !== mountId) {
    await editor.destroy();
    return false;
  }
  milkdownRoot.replaceChildren(root);
  liveEditor = editor;
  return true;
}

function getCurrentBody(): string {
  if (editorMode === 'raw') return rawEditor.value;
  if (editorMode === 'wysiwyg' && liveEditor) return liveEditor.body;
  return activeBody;
}

/** The live editor reports a change a moment after it was typed. */
function takeUnreportedEdits() {
  if (editorMode === 'wysiwyg') liveEditor?.flush();
  const body = getCurrentBody();
  if (body === activeBody) return;
  activeBody = body;
  markDirty();
}

/** Nothing can be typed or clicked while the text moves from one surface to another. */
async function whileLocked<T>(work: () => Promise<T>): Promise<T> {
  locks += 1;
  studioEl.inert = true;
  try {
    return await work();
  } finally {
    locks -= 1;
    studioEl.inert = locks > 0;
  }
}

function markDirty() {
  editRevision += 1;
  isDirty = true;
  setSaveStatus('dirty', 'Unsaved');
  if (autosaveCheckbox.checked) {
    scheduleAutosave();
  }
}

function scheduleAutosave() {
  if (autosaveTimer !== null) {
    window.clearTimeout(autosaveTimer);
  }
  autosaveTimer = window.setTimeout(() => {
    autosaveTimer = null;
    if (isDirty && !isSaving) {
      void saveCurrentPost();
    }
  }, 1000);
}

async function waitForPostRoute(slug: string, maxAttempts = 12): Promise<boolean> {
  const url = `/posts/${encodeURIComponent(slug)}/`;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) return true;
    } catch {
      // Retry
    }
    await new Promise((r) => window.setTimeout(r, 220));
  }
  return false;
}

function clearOverlay() {
  if (previewOverlayTimer !== null) {
    window.clearTimeout(previewOverlayTimer);
    previewOverlayTimer = null;
  }
  previewOverlay.hidden = true;
}

function loadFrame(frame: HTMLIFrameElement, url: string, timeoutMs = 4000): Promise<boolean> {
  const prevCleanup = frameLoadCleanups.get(frame);
  if (prevCleanup) {
    prevCleanup();
  }

  let expectedToken: string | null = null;
  try {
    expectedToken = new URL(url, window.location.origin).searchParams.get('_t');
  } catch {
    expectedToken = null;
  }

  return new Promise((resolve) => {
    let settled = false;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      frame.removeEventListener('load', handleLoad);
      frame.removeEventListener('error', handleError);
      if (frameLoadCleanups.get(frame) === cleanup) {
        frameLoadCleanups.delete(frame);
      }
    };

    const cancel = () => {
      cleanup();
      resolve(false);
    };

    const handleLoad = () => {
      try {
        const currentHref = frame.contentWindow?.location.href ?? '';
        if (!currentHref || currentHref === 'about:blank') {
          return;
        }
        if (expectedToken !== null) {
          const currentToken = new URL(currentHref).searchParams.get('_t');
          if (currentToken !== expectedToken) {
            return;
          }
        }
      } catch {
        // Ignore cross-origin inspection errors and accept load
      }
      cleanup();
      resolve(true);
    };

    const handleError = () => {
      cleanup();
      resolve(false);
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(false);
    }, timeoutMs);

    frameLoadCleanups.set(frame, cancel);
    frame.addEventListener('load', handleLoad);
    frame.addEventListener('error', handleError);
    frame.src = url;
  });
}

async function refreshPreview(
  slug: string,
  options: { waitForNewRoute?: boolean; delayMs?: number } = {},
) {
  const reqId = ++previewRequestId;
  const targetPath = `/posts/${encodeURIComponent(slug)}/`;
  previewUrlEl.textContent = targetPath;
  openPostLink.href = targetPath;
  if (studioEl.dataset.layout === 'write') return;

  const samePost = activePreviewPath === targetPath;

  if (previewOverlayTimer !== null) {
    window.clearTimeout(previewOverlayTimer);
  }
  previewOverlayTimer = window.setTimeout(() => {
    if (reqId === previewRequestId) {
      previewOverlay.hidden = false;
    }
  }, 250);

  try {
    if (options.waitForNewRoute) {
      await waitForPostRoute(slug);
    } else if ((options.delayMs ?? 0) > 0) {
      await new Promise((r) => window.setTimeout(r, options.delayMs));
    }

    if (reqId !== previewRequestId) return;

    const targetFrame = stagingPreviewFrame;
    const nextUrl = `${targetPath}?__editor_preview=1&_t=${Date.now()}`;
    const loaded = await loadFrame(targetFrame, nextUrl);

    if (reqId !== previewRequestId || !loaded) return;

    try {
      const fontsReady = targetFrame.contentDocument?.fonts?.ready;
      if (fontsReady) {
        await Promise.race([
          fontsReady,
          new Promise<void>((resolve) => window.setTimeout(resolve, 200)),
        ]);
      }
    } catch {
      // Ignore font readiness errors on unreachable or blank documents
    }

    if (reqId !== previewRequestId) return;

    if (samePost) {
      try {
        if (activePreviewFrame.contentWindow?.location.pathname === targetPath) {
          const liveScrollY = activePreviewFrame.contentWindow?.scrollY ?? 0;
          targetFrame.contentWindow?.scrollTo(0, liveScrollY);
        }
      } catch {
        // Ignore cross-origin or uninitialized iframe errors
      }
    }

    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

    if (reqId !== previewRequestId) return;

    const previousActive = activePreviewFrame;
    activePreviewFrame = targetFrame;
    stagingPreviewFrame = previousActive;
    activePreviewPath = targetPath;

    targetFrame.classList.add('is-active');
    targetFrame.classList.remove('is-staging');
    targetFrame.removeAttribute('aria-hidden');
    targetFrame.removeAttribute('tabindex');
    targetFrame.removeAttribute('inert');

    previousActive.classList.add('is-staging');
    previousActive.classList.remove('is-active');
    previousActive.setAttribute('aria-hidden', 'true');
    previousActive.setAttribute('tabindex', '-1');
    previousActive.setAttribute('inert', '');

    window.requestAnimationFrame(() => {
      if (reqId === previewRequestId && stagingPreviewFrame === previousActive) {
        previousActive.src = 'about:blank';
      }
    });
  } finally {
    if (reqId === previewRequestId) {
      clearOverlay();
    }
  }
}

async function openPost(slug: string, options: { waitForPreview?: boolean } = {}) {
  const openReq = ++openRequestId;
  // A field that has the focus would keep the value of the previous post.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  takeUnreportedEdits();
  await whileLocked(() => leaveAndLoadPost(slug, openReq, options));
}

async function leaveAndLoadPost(slug: string, openReq: number, options: { waitForPreview?: boolean }) {
  if (autosaveTimer !== null) {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }

  if (activeSavePromise) {
    const saved = await activeSavePromise;
    if (openReq !== openRequestId) return;
    if (!saved && isDirty) return;
  }

  if (isDirty && activeSlug) {
    const saved = await saveCurrentPost();
    if (openReq !== openRequestId) return;
    if (!saved) return;
  }

  await loadPost(slug, openReq, options);
}

async function loadPost(slug: string, openReq: number, options: { waitForPreview?: boolean }) {
  cancelPendingPreviewSync();
  setSaveStatus('saving', 'Loading…');
  const res = await fetch(`/__editor/api/posts/${encodeURIComponent(slug)}`, { cache: 'no-store' });
  if (openReq !== openRequestId) return;
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    setSaveStatus('error', err?.error || 'Load failed');
    return;
  }

  const doc = (await res.json()) as PostDocument;
  if (openReq !== openRequestId) return;

  postSessionId += 1;
  activeSlug = doc.slug;
  activeExt = doc.ext === '.mdx' ? '.mdx' : '.md';
  activeUrlSlug = doc.urlSlug;
  activeFrontmatter = { ...doc.frontmatter };
  editorMode = null;
  activeBody = doc.body;
  activeVersion = doc.version;
  editRevision = 0;
  isDirty = false;

  updateUrlSlug(activeSlug);
  syncMetadataInputs();
  renderPostList();

  if (preferredMode === 'raw') {
    await showRawEditor();
  } else if (!(await showLiveEditor())) {
    return;
  }
  if (openReq !== openRequestId) return;
  editorScroll.scrollTop = 0;

  setSaveStatus('saved', 'Saved');
  cancelPendingPreviewSync();
  void refreshPreview(activeUrlSlug, {
    waitForNewRoute: options.waitForPreview ?? false,
    delayMs: 0,
  });
}

async function runSave(): Promise<boolean> {
  if (!activeSlug) return false;
  takeUnreportedEdits();
  if (autosaveTimer !== null) {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }

  const sessionAtStart = postSessionId;
  const savingRevision = editRevision;
  // A slug that is still being typed is not the new name of the file yet.
  const typingSlug = document.activeElement === metaSlugInput;
  const desiredSlug = (!typingSlug && metaSlugInput.value.trim()) || activeSlug;
  const renamed = desiredSlug !== activeSlug;
  const body = activeBody;

  isSaving = true;
  setSaveStatus('saving', 'Saving…');

  try {
    const res = await fetch(`/__editor/api/posts/${encodeURIComponent(activeSlug)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        newSlug: renamed ? desiredSlug : undefined,
        frontmatter: activeFrontmatter,
        body,
        baseVersion: activeVersion,
      }),
    });

    const data = (await res.json()) as {
      ok?: boolean;
      slug?: string;
      ext?: PostExt;
      urlSlug?: string;
      version?: string;
      stale?: boolean;
      error?: string;
    };
    if (sessionAtStart !== postSessionId) {
      return false;
    }
    if (!res.ok || !data.ok) {
      setSaveStatus('error', data.error || 'Save failed');
      if (data.stale && !staleDialog.open) staleDialog.showModal();
      return false;
    }

    activeVersion = data.version ?? null;
    if (activeExt === '.mdx' && editorMode === 'raw') showNotice(mdxProblem(body));
    activeSlug = data.slug ?? desiredSlug;
    if (data.ext === '.md' || data.ext === '.mdx') {
      activeExt = data.ext;
    }
    activeUrlSlug = data.urlSlug ?? activeSlug;
    updateUrlSlug(activeSlug);
    syncMetadataInputs();
    if (editRevision === savingRevision) {
      isDirty = false;
      setSaveStatus('saved', 'Saved');
    } else {
      isDirty = true;
      setSaveStatus('dirty', 'Unsaved');
    }
    if (renamed) {
      cancelPendingPreviewSync();
      void refreshPreview(activeUrlSlug, { waitForNewRoute: true, delayMs: 0 });
    } else {
      if (saveFallbackRefreshTimer !== null) {
        window.clearTimeout(saveFallbackRefreshTimer);
      }
      const slugToRefresh = activeUrlSlug;
      saveFallbackRefreshTimer = window.setTimeout(() => {
        saveFallbackRefreshTimer = null;
        if (sessionAtStart === postSessionId && activeUrlSlug === slugToRefresh) {
          void refreshPreview(slugToRefresh, { delayMs: 0 });
        }
      }, 700);
    }
    try {
      await fetchPostList();
    } catch {
      // Save succeeded on disk; keep post-list refresh failure non-fatal
    }
    return true;
  } catch (err) {
    if (sessionAtStart === postSessionId) {
      setSaveStatus('error', err instanceof Error ? err.message : 'Save failed');
    }
    return false;
  } finally {
    isSaving = false;
  }
}

function saveCurrentPost(): Promise<boolean> {
  if (!activeSlug) return Promise.resolve(false);
  if (isSaving) {
    saveQueued = true;
    return activeSavePromise ?? Promise.resolve(false);
  }

  const loop = (async () => {
    let ok = true;
    do {
      saveQueued = false;
      ok = await runSave();
      if (!ok) {
        saveQueued = false;
        break;
      }
    } while (saveQueued && activeSlug);

    if (ok && isDirty && autosaveCheckbox.checked && activeSlug) {
      scheduleAutosave();
    }
    return ok;
  })();

  activeSavePromise = loop;
  void loop.finally(() => {
    if (activeSavePromise === loop) {
      activeSavePromise = null;
    }
  });
  return loop;
}

function showMode(mode: EditorMode) {
  editorMode = mode;
  articleEl.dataset.mode = mode;
  milkdownRoot.hidden = mode === 'raw';
  rawEditor.hidden = mode === 'wysiwyg';
  modeWysiwygBtn.dataset.active = String(mode === 'wysiwyg');
  modeRawBtn.dataset.active = String(mode === 'raw');
}

function showNotice(text: string | null) {
  noticeEl.hidden = text === null;
  noticeEl.textContent = text;
}

async function showRawEditor() {
  showNotice(null);
  rawEditor.value = activeBody;
  showMode('raw');
  await unmountLiveEditor();
}

/** Falls back to the source when the post cannot be shown. Returns false when it was superseded. */
async function showLiveEditor(): Promise<boolean> {
  const session = postSessionId;
  showNotice(null);
  try {
    if (!(await mountLiveEditor(activeBody))) return false;
  } catch (err) {
    if (session !== postSessionId) return false;
    await showRawEditor();
    showNotice(`This post can only be edited as source for now. ${describeError(err)}`);
    return true;
  }
  showMode('wysiwyg');
  return true;
}

function mdxProblem(body: string): string | null {
  try {
    openMdx(body);
    return null;
  } catch (err) {
    return `Saved, but the post does not build. ${describeError(err)}`;
  }
}

function describeError(err: unknown): string {
  const { reason, line } = err as { reason?: string; line?: number };
  if (reason && line) return `Line ${line} of the source below: ${reason}`;
  return err instanceof Error ? err.message : String(err);
}

async function setEditorMode(nextMode: EditorMode) {
  if (nextMode === editorMode || !activeSlug) return;
  preferredMode = nextMode;
  takeUnreportedEdits();
  await whileLocked(() => switchTo(nextMode));
}

async function switchTo(nextMode: EditorMode) {
  if (nextMode === 'raw') {
    await showRawEditor();
    return;
  }
  const session = postSessionId;
  // Components are rendered from the file, so it has to have the latest source.
  if (activeExt === '.mdx' && isDirty && !(await saveCurrentPost())) {
    preferredMode = 'raw';
    return;
  }
  if (session === postSessionId) await showLiveEditor();
}

function setLayoutMode(nextLayout: LayoutMode) {
  studioEl.dataset.layout = nextLayout;
  layoutWriteBtn.dataset.active = String(nextLayout === 'write');
  layoutSplitBtn.dataset.active = String(nextLayout === 'split');
  layoutPreviewBtn.dataset.active = String(nextLayout === 'preview');
  if (nextLayout === 'split') {
    editorPane.style.flex = '';
    previewPane.style.flex = '';
  }
  if (nextLayout !== 'write' && activeUrlSlug) void refreshPreview(activeUrlSlug, { delayMs: 0 });
  fitTitle();
}

// ── Event wiring ──

postSwitcherBtn.addEventListener('click', () => {
  setPostSwitcherOpen(!postSwitcherOpen);
});

postSwitcherBackdrop.addEventListener('click', () => {
  setPostSwitcherOpen(false);
});

window.addEventListener('resize', () => {
  fitTitle();
  if (postSwitcherOpen) {
    positionPostSwitcher();
  }
});

toggleMetaBtn.addEventListener('click', () => {
  const expanded = toggleMetaBtn.getAttribute('aria-expanded') === 'true';
  toggleMetaBtn.setAttribute('aria-expanded', String(!expanded));
  toggleMetaBtn.textContent = expanded ? 'Metadata ▾' : 'Metadata ▴';
  metaFieldsEl.hidden = expanded;
});

statusDraftBtn.addEventListener('click', () => {
  if (!activeSlug || activeFrontmatter.draft) return;
  activeFrontmatter.draft = true;
  syncStatusButtons();
  markDirty();
  void saveCurrentPost();
});

statusPublishedBtn.addEventListener('click', () => {
  if (!activeSlug || !activeFrontmatter.draft) return;
  activeFrontmatter.draft = false;
  syncStatusButtons();
  markDirty();
  void saveCurrentPost();
});

statusUnlistedBtn.addEventListener('click', () => {
  if (!activeSlug) return;
  activeFrontmatter.unlisted = !activeFrontmatter.unlisted;
  syncStatusButtons();
  markDirty();
  void saveCurrentPost();
});

modeWysiwygBtn.addEventListener('click', () => void setEditorMode('wysiwyg'));
modeRawBtn.addEventListener('click', () => void setEditorMode('raw'));

layoutWriteBtn.addEventListener('click', () => setLayoutMode('write'));
layoutSplitBtn.addEventListener('click', () => setLayoutMode('split'));
layoutPreviewBtn.addEventListener('click', () => setLayoutMode('preview'));

saveBtn.addEventListener('click', () => void saveCurrentPost());
refreshPreviewBtn.addEventListener('click', () => {
  cancelPendingPreviewSync();
  if (activeUrlSlug) void refreshPreview(activeUrlSlug, { delayMs: 0 });
});

for (const btn of filterButtons) {
  btn.addEventListener('click', () => {
    filterMode = (btn.dataset.filter as FilterMode) || 'all';
    for (const b of filterButtons) {
      b.dataset.active = String(b === btn);
    }
    renderPostList();
  });
}

metaTitleInput.addEventListener('input', () => {
  metaTitleInput.value = metaTitleInput.value.replace(/\n/g, ' ');
  activeFrontmatter.title = metaTitleInput.value;
  fitTitle();
  markDirty();
});

metaTitleInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing) return;
  event.preventDefault();
  if (editorMode === 'raw') rawEditor.focus();
  else liveEditor?.focus();
});

document.getElementById('stale-reload-btn')!.addEventListener('click', () => {
  staleDialog.close();
  if (!activeSlug) return;
  (document.activeElement as HTMLElement | null)?.blur();
  activeBody = getCurrentBody();
  isDirty = false;
  void openPost(activeSlug);
});

document.getElementById('stale-overwrite-btn')!.addEventListener('click', () => {
  staleDialog.close();
  activeVersion = null;
  void saveCurrentPost();
});

metaDescriptionInput.addEventListener('input', () => {
  activeFrontmatter.description = metaDescriptionInput.value;
  markDirty();
});

metaPubDateInput.addEventListener('change', () => {
  activeFrontmatter.pubDate = metaPubDateInput.value;
  postDateEl.textContent = formatPostDate(activeFrontmatter.pubDate);
  markDirty();
});

metaUpdatedDateInput.addEventListener('change', () => {
  activeFrontmatter.updatedDate = metaUpdatedDateInput.value;
  markDirty();
});

metaHeroImageInput.addEventListener('input', () => {
  activeFrontmatter.heroImage = metaHeroImageInput.value;
  markDirty();
});

metaSlugInput.addEventListener('change', () => {
  if (metaSlugInput.value.trim() && metaSlugInput.value.trim() !== activeSlug) {
    markDirty();
  }
});

rawEditor.addEventListener('input', () => {
  activeBody = rawEditor.value;
  markDirty();
});

deletePostBtn.addEventListener('click', async () => {
  const slugToDelete = activeSlug;
  if (!slugToDelete) return;
  const label = activeFrontmatter.draft ? 'draft' : 'published post';
  const confirmed = window.confirm(
    `Delete ${label} "${activeFrontmatter.title || slugToDelete}" (${slugToDelete}${activeExt})? This removes the local file.`,
  );
  if (!confirmed || activeSlug !== slugToDelete) return;

  if (autosaveTimer !== null) {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }
  cancelPendingPreviewSync();
  saveQueued = false;
  postSessionId += 1;
  openRequestId += 1;

  if (activeSavePromise) {
    await activeSavePromise;
  }

  const res = await fetch(`/__editor/api/posts/${encodeURIComponent(slugToDelete)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    setSaveStatus('error', 'Delete failed');
    return;
  }

  isDirty = false;
  activeSlug = null;
  await fetchPostList();
  if (posts.length > 0) {
    await openPost(posts[0].slug);
  } else {
    activeExt = '.md';
    activeUrlSlug = null;
    activeFrontmatter = {
      title: '',
      description: '',
      pubDate: todayYmd(),
      updatedDate: '',
      heroImage: '',
      draft: true,
      unlisted: false,
    };
    activeBody = '';
    activePreviewPath = null;
    activePreviewFrame.src = 'about:blank';
    activeVersion = null;
    showNotice(null);
    rawEditor.value = '';
    editorMode = null;
    await unmountLiveEditor();
    updateUrlSlug(null);
    syncMetadataInputs();
    renderPostList();
  }
});

// New draft modal
newPostBtn.addEventListener('click', () => {
  setPostSwitcherOpen(false);
  newPostTitleInput.value = '';
  newPostSlugInput.value = '';
  newPostDescriptionInput.value = '';
  newPostError.hidden = true;
  slugEditedManually = false;
  newPostDialog.showModal();
  newPostTitleInput.focus();
});

newPostTitleInput.addEventListener('input', () => {
  if (!slugEditedManually) {
    newPostSlugInput.value = slugify(newPostTitleInput.value);
  }
});

newPostSlugInput.addEventListener('input', () => {
  slugEditedManually = newPostSlugInput.value.trim().length > 0;
});

cancelNewPostBtn.addEventListener('click', () => {
  newPostDialog.close();
});

newPostForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  newPostError.hidden = true;

  const title = newPostTitleInput.value.trim();
  const slug = newPostSlugInput.value.trim() || slugify(title);
  const description = newPostDescriptionInput.value.trim();

  if (!slug) {
    newPostError.textContent = 'Please provide a valid slug.';
    newPostError.hidden = false;
    return;
  }

  const res = await fetch('/__editor/api/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug,
      frontmatter: {
        title: title || 'Untitled Draft',
        description,
        pubDate: todayYmd(),
        draft: true,
      },
      body: '',
    }),
  });

  const data = (await res.json()) as { ok?: boolean; slug?: string; error?: string };
  if (!res.ok || !data.ok) {
    newPostError.textContent = data.error || 'Could not create draft.';
    newPostError.hidden = false;
    return;
  }

  newPostDialog.close();
  await fetchPostList();
  await openPost(data.slug ?? slug, { waitForPreview: true });
});

// Resizable split divider
let draggingSplit = false;
let activeSplitPointerId: number | null = null;

const stopSplitDrag = () => {
  if (!draggingSplit) return;
  draggingSplit = false;
  splitDivider.classList.remove('dragging');
  workspaceEl.classList.remove('resizing');
  if (activeSplitPointerId !== null) {
    try {
      if (splitDivider.hasPointerCapture(activeSplitPointerId)) {
        splitDivider.releasePointerCapture(activeSplitPointerId);
      }
    } catch {
      // Ignore if pointer capture was already released
    }
    activeSplitPointerId = null;
  }
};

splitDivider.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  draggingSplit = true;
  activeSplitPointerId = e.pointerId;
  splitDivider.classList.add('dragging');
  workspaceEl.classList.add('resizing');
  try {
    splitDivider.setPointerCapture(e.pointerId);
  } catch {
    // Fallback to window listeners below
  }
});

window.addEventListener('pointermove', (e) => {
  if (!draggingSplit) return;
  if (activeSplitPointerId !== null && e.pointerId !== activeSplitPointerId) return;
  if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
    stopSplitDrag();
    return;
  }
  const rect = workspaceEl.getBoundingClientRect();
  const dividerWidth = splitDivider.getBoundingClientRect().width || 5;
  const available = rect.width - dividerWidth;
  if (available <= 0) return;
  const minPx = Math.min(280, available * 0.2);
  const editorWidthPx = Math.min(available - minPx, Math.max(minPx, e.clientX - rect.left));
  const pct = (editorWidthPx / available) * 100;
  editorPane.style.flex = `0 0 ${pct}%`;
  previewPane.style.flex = '1 1 0';
});

splitDivider.addEventListener('lostpointercapture', stopSplitDrag);
window.addEventListener('pointerup', stopSplitDrag);
window.addEventListener('pointercancel', stopSplitDrag);
window.addEventListener('blur', stopSplitDrag);

splitDivider.addEventListener('dblclick', () => {
  editorPane.style.flex = '';
  previewPane.style.flex = '';
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (locks > 0) return;
    if (document.activeElement === metaSlugInput) metaSlugInput.blur();
    void saveCurrentPost();
  } else if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
    e.preventDefault();
    setPostSwitcherOpen(!postSwitcherOpen);
  } else if (e.key === 'Escape' && postSwitcherOpen) {
    e.preventDefault();
    setPostSwitcherOpen(false);
    postSwitcherBtn.focus();
  }
});

window.addEventListener('beforeunload', (e) => {
  takeUnreportedEdits();
  if (isDirty) e.preventDefault();
});

// Boot
async function init() {
  try {
    const list = await fetchPostList();
    const requestedSlug = new URLSearchParams(window.location.search).get('slug');
    const matched = requestedSlug
      ? list.find((p) => p.slug === requestedSlug || p.urlSlug === requestedSlug)
      : undefined;
    const initialSlug = matched?.slug ?? list[0]?.slug ?? null;

    if (initialSlug) {
      await openPost(initialSlug);
    } else {
      setSaveStatus('saved', 'Ready');
    }
  } catch (err) {
    setSaveStatus('error', err instanceof Error ? err.message : 'Init failed');
  }
}

void init();
