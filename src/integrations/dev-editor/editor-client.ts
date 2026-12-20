import { Crepe } from '@milkdown/crepe';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame.css';
import 'katex/dist/katex.min.css';
import './editor.css';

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
}

type EditorMode = 'wysiwyg' | 'raw';
type LayoutMode = 'write' | 'split' | 'preview';
type FilterMode = 'all' | 'drafts' | 'published';

const studioEl = document.getElementById('editor-app')!;
const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn') as HTMLButtonElement;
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

const metaTitleInput = document.getElementById('meta-title') as HTMLInputElement;
const metaDescriptionInput = document.getElementById('meta-description') as HTMLInputElement;
const metaSlugInput = document.getElementById('meta-slug') as HTMLInputElement;
const metaPubDateInput = document.getElementById('meta-pubdate') as HTMLInputElement;
const metaUpdatedDateInput = document.getElementById('meta-updateddate') as HTMLInputElement;
const metaHeroImageInput = document.getElementById('meta-heroimage') as HTMLInputElement;
const toggleMetaBtn = document.getElementById('toggle-meta-btn') as HTMLButtonElement;
const metaFieldsEl = document.getElementById('meta-fields')!;
const deletePostBtn = document.getElementById('delete-post-btn') as HTMLButtonElement;

const mdxNoticeEl = document.getElementById('mdx-notice')!;
const milkdownRoot = document.getElementById('milkdown-root')!;
const rawEditor = document.getElementById('raw-editor') as HTMLTextAreaElement;

const workspaceEl = document.getElementById('workspace')!;
const editorPane = document.getElementById('editor-pane')!;
const previewPane = document.getElementById('preview-pane')!;
const splitDivider = document.getElementById('split-divider')!;
const previewUrlEl = document.getElementById('preview-url')!;
const refreshPreviewBtn = document.getElementById('refresh-preview-btn') as HTMLButtonElement;
const previewIframe = document.getElementById('preview-iframe') as HTMLIFrameElement;
const previewOverlay = document.getElementById('preview-overlay')!;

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
let editorMode: EditorMode = 'wysiwyg';
let preferredMdMode: EditorMode = 'wysiwyg';
let filterMode: FilterMode = 'all';
let crepe: Crepe | null = null;
let isDirty = false;
let isSaving = false;
let inFlightSave: Promise<boolean> | null = null;
let openRequestId = 0;
let autosaveTimer: number | null = null;
let slugEditedManually = false;
let suppressEditorEvents = false;
let previewRequestId = 0;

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

function setInputIfUnfocused(el: HTMLInputElement, value: string) {
  if (document.activeElement !== el) {
    el.value = value;
  }
}

function syncMetadataInputs() {
  setInputIfUnfocused(metaTitleInput, activeFrontmatter.title);
  setInputIfUnfocused(metaDescriptionInput, activeFrontmatter.description);
  setInputIfUnfocused(metaSlugInput, activeSlug ?? '');
  setInputIfUnfocused(metaPubDateInput, activeFrontmatter.pubDate);
  setInputIfUnfocused(metaUpdatedDateInput, activeFrontmatter.updatedDate);
  setInputIfUnfocused(metaHeroImageInput, activeFrontmatter.heroImage);
  currentSlugLabel.textContent = activeSlug ? `${activeSlug}${activeExt}` : 'No post selected';
  const postHref = activeUrlSlug ? `/posts/${encodeURIComponent(activeUrlSlug)}/` : '/';
  openPostLink.href = postHref;
  previewUrlEl.textContent = postHref;
  syncStatusButtons();
}

function renderSidebar() {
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
    btn.className = 'post-sidebar-item';
    btn.dataset.selected = String(post.slug === activeSlug);

    const title = document.createElement('span');
    title.className = 'post-sidebar-title';
    title.textContent = post.title || post.slug;

    const meta = document.createElement('span');
    meta.className = 'post-sidebar-meta';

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
  renderSidebar();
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

async function destroyMilkdown() {
  if (crepe) {
    const old = crepe;
    crepe = null;
    await old.destroy();
  }
  milkdownRoot.innerHTML = '';
}

async function mountMilkdown(markdown: string) {
  await destroyMilkdown();

  suppressEditorEvents = true;
  const instance = new Crepe({
    root: milkdownRoot,
    defaultValue: markdown,
    preserveSource: true,
    features: {
      [Crepe.Feature.Latex]: true,
      [Crepe.Feature.CodeMirror]: true,
      [Crepe.Feature.ImageBlock]: true,
      [Crepe.Feature.Table]: true,
      [Crepe.Feature.Toolbar]: true,
      [Crepe.Feature.BlockEdit]: true,
      [Crepe.Feature.LinkTooltip]: true,
      [Crepe.Feature.Placeholder]: true,
    },
    featureConfigs: {
      [Crepe.Feature.Placeholder]: {
        text: 'Start writing… Type / for blocks, $x^2$ for inline math, or $$ + space for display math.',
        mode: 'doc',
      },
      [Crepe.Feature.ImageBlock]: {
        onUpload: uploadImage,
        inlineOnUpload: uploadImage,
        blockOnUpload: uploadImage,
      },
      [Crepe.Feature.Latex]: {
        katexOptions: {
          throwOnError: false,
        },
      },
    },
  });

  instance.on((listener) => {
    listener.markdownUpdated((_ctx, nextMarkdown, prevMarkdown) => {
      if (suppressEditorEvents) return;
      if (nextMarkdown === prevMarkdown) return;
      activeBody = nextMarkdown;
      markDirty();
    });
  });

  await instance.create();
  crepe = instance;
  // Delay clearing suppress flag by one tick so initial normalization doesn't mark dirty.
  window.setTimeout(() => {
    suppressEditorEvents = false;
  }, 50);
}

function getCurrentBody(): string {
  if (editorMode === 'raw') {
    return rawEditor.value;
  }
  if (crepe) {
    try {
      return crepe.getMarkdown();
    } catch {
      return activeBody;
    }
  }
  return activeBody;
}

function markDirty() {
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

async function refreshPreview(slug: string, waitForNewRoute = false) {
  const reqId = ++previewRequestId;
  const targetPath = `/posts/${encodeURIComponent(slug)}/`;
  previewUrlEl.textContent = targetPath;
  openPostLink.href = targetPath;

  let savedScrollY = 0;
  let samePost = false;
  try {
    const currentUrl = previewIframe.contentWindow?.location.pathname;
    if (currentUrl === targetPath) {
      samePost = true;
      savedScrollY = previewIframe.contentWindow?.scrollY ?? 0;
    }
  } catch {
    // Ignore cross-origin or uninitialized iframe errors
  }

  previewOverlay.hidden = false;
  if (waitForNewRoute) {
    await waitForPostRoute(slug);
  } else {
    // Brief pause so Astro's content collection watcher finishes ingesting the file write
    await new Promise((r) => window.setTimeout(r, 180));
  }

  if (reqId !== previewRequestId) return;

  const restoreScroll = () => {
    previewOverlay.hidden = true;
    if (samePost && savedScrollY > 0) {
      try {
        previewIframe.contentWindow?.scrollTo(0, savedScrollY);
      } catch {
        // Ignore
      }
    }
    previewIframe.removeEventListener('load', restoreScroll);
  };

  previewIframe.addEventListener('load', restoreScroll);
  const bust = `?_t=${Date.now()}`;
  previewIframe.src = `${targetPath}${bust}`;
}

async function openPost(slug: string, options: { waitForPreview?: boolean } = {}) {
  const requestId = ++openRequestId;

  while (inFlightSave) {
    await inFlightSave;
    if (requestId !== openRequestId) return;
  }

  if (isDirty && activeSlug) {
    const saved = await saveCurrentPost();
    if (!saved || requestId !== openRequestId) return;
  }

  setSaveStatus('saving', 'Loading…');
  const res = await fetch(`/__editor/api/posts/${encodeURIComponent(slug)}`, { cache: 'no-store' });
  if (requestId !== openRequestId) return;
  if (!res.ok) {
    setSaveStatus('error', 'Load failed');
    return;
  }

  const doc = (await res.json()) as PostDocument;
  if (requestId !== openRequestId) return;

  activeSlug = doc.slug;
  activeExt = doc.ext === '.mdx' ? '.mdx' : '.md';
  activeUrlSlug = doc.urlSlug;
  activeFrontmatter = { ...doc.frontmatter };
  activeBody = doc.body;
  isDirty = false;

  updateUrlSlug(activeSlug);
  syncMetadataInputs();
  renderSidebar();

  const isMdx = activeExt === '.mdx';
  modeWysiwygBtn.disabled = isMdx;
  modeWysiwygBtn.title = isMdx
    ? 'WYSIWYG is disabled for .mdx posts to preserve MDX/JSX syntax losslessly'
    : '';
  mdxNoticeEl.hidden = !isMdx;

  const targetMode: EditorMode = isMdx ? 'raw' : preferredMdMode;
  editorMode = targetMode;
  modeWysiwygBtn.dataset.active = String(editorMode === 'wysiwyg');
  modeRawBtn.dataset.active = String(editorMode === 'raw');

  if (editorMode === 'raw') {
    await destroyMilkdown();
    if (requestId !== openRequestId) return;
    milkdownRoot.hidden = true;
    rawEditor.hidden = false;
    rawEditor.value = activeBody;
  } else {
    rawEditor.hidden = true;
    milkdownRoot.hidden = false;
    await mountMilkdown(activeBody);
    if (requestId !== openRequestId) return;
  }

  setSaveStatus('saved', 'Saved');
  void refreshPreview(activeUrlSlug, options.waitForPreview ?? false);
}

async function saveCurrentPost(): Promise<boolean> {
  while (inFlightSave) {
    await inFlightSave;
  }

  const savingSlug = activeSlug;
  if (!savingSlug) return false;
  if (autosaveTimer !== null) {
    window.clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }

  const desiredSlug = metaSlugInput.value.trim() || savingSlug;
  const renamed = desiredSlug !== savingSlug;
  const body = getCurrentBody();
  activeBody = body;

  const savePromise = (async (): Promise<boolean> => {
    isSaving = true;
    setSaveStatus('saving', 'Saving…');

    try {
      const res = await fetch(`/__editor/api/posts/${encodeURIComponent(savingSlug)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newSlug: renamed ? desiredSlug : undefined,
          frontmatter: activeFrontmatter,
          body,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        slug?: string;
        ext?: PostExt;
        urlSlug?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        if (activeSlug === savingSlug) {
          setSaveStatus('error', data.error || 'Save failed');
        }
        return false;
      }

      if (activeSlug !== savingSlug) {
        return true;
      }

      activeSlug = data.slug ?? desiredSlug;
      if (data.ext === '.md' || data.ext === '.mdx') {
        activeExt = data.ext;
      }
      activeUrlSlug = data.urlSlug ?? activeSlug;
      isDirty = false;
      updateUrlSlug(activeSlug);
      syncMetadataInputs();
      await fetchPostList();
      setSaveStatus('saved', 'Saved');
      void refreshPreview(activeUrlSlug, renamed);
      return true;
    } catch (err) {
      if (activeSlug === savingSlug) {
        setSaveStatus('error', err instanceof Error ? err.message : 'Save failed');
      }
      return false;
    } finally {
      isSaving = false;
      inFlightSave = null;
    }
  })();

  inFlightSave = savePromise;
  return savePromise;
}

async function setEditorMode(nextMode: EditorMode) {
  if (activeExt === '.mdx' && nextMode === 'wysiwyg') return;
  if (nextMode === editorMode) return;
  if (nextMode === 'raw') {
    activeBody = getCurrentBody();
    rawEditor.value = activeBody;
    milkdownRoot.hidden = true;
    rawEditor.hidden = false;
  } else {
    activeBody = rawEditor.value;
    rawEditor.hidden = true;
    milkdownRoot.hidden = false;
    await mountMilkdown(activeBody);
  }
  editorMode = nextMode;
  if (activeExt === '.md') {
    preferredMdMode = nextMode;
  }
  modeWysiwygBtn.dataset.active = String(editorMode === 'wysiwyg');
  modeRawBtn.dataset.active = String(editorMode === 'raw');
}

function setLayoutMode(nextLayout: LayoutMode) {
  studioEl.dataset.layout = nextLayout;
  layoutWriteBtn.dataset.active = String(nextLayout === 'write');
  layoutSplitBtn.dataset.active = String(nextLayout === 'split');
  layoutPreviewBtn.dataset.active = String(nextLayout === 'preview');
  if (nextLayout === 'split') {
    editorPane.style.flex = '1 1 50%';
    previewPane.style.flex = '1 1 50%';
  }
}

// ── Event wiring ──

toggleSidebarBtn.addEventListener('click', () => {
  studioEl.dataset.sidebar = studioEl.dataset.sidebar === 'open' ? 'closed' : 'open';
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
  isDirty = true;
  void saveCurrentPost();
});

statusPublishedBtn.addEventListener('click', () => {
  if (!activeSlug || !activeFrontmatter.draft) return;
  activeFrontmatter.draft = false;
  syncStatusButtons();
  isDirty = true;
  void saveCurrentPost();
});

statusUnlistedBtn.addEventListener('click', () => {
  if (!activeSlug) return;
  activeFrontmatter.unlisted = !activeFrontmatter.unlisted;
  syncStatusButtons();
  isDirty = true;
  void saveCurrentPost();
});

modeWysiwygBtn.addEventListener('click', () => void setEditorMode('wysiwyg'));
modeRawBtn.addEventListener('click', () => void setEditorMode('raw'));

layoutWriteBtn.addEventListener('click', () => setLayoutMode('write'));
layoutSplitBtn.addEventListener('click', () => setLayoutMode('split'));
layoutPreviewBtn.addEventListener('click', () => setLayoutMode('preview'));

saveBtn.addEventListener('click', () => void saveCurrentPost());
refreshPreviewBtn.addEventListener('click', () => {
  if (activeUrlSlug) void refreshPreview(activeUrlSlug, false);
});

for (const btn of filterButtons) {
  btn.addEventListener('click', () => {
    filterMode = (btn.dataset.filter as FilterMode) || 'all';
    for (const b of filterButtons) {
      b.dataset.active = String(b === btn);
    }
    renderSidebar();
  });
}

metaTitleInput.addEventListener('input', () => {
  activeFrontmatter.title = metaTitleInput.value;
  markDirty();
});

metaDescriptionInput.addEventListener('input', () => {
  activeFrontmatter.description = metaDescriptionInput.value;
  markDirty();
});

metaPubDateInput.addEventListener('change', () => {
  activeFrontmatter.pubDate = metaPubDateInput.value;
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
  if (!activeSlug) return;
  const label = activeFrontmatter.draft ? 'draft' : 'published post';
  const confirmed = window.confirm(
    `Delete ${label} "${activeFrontmatter.title || activeSlug}" (${activeSlug}${activeExt})? This removes the local file.`,
  );
  if (!confirmed) return;

  const res = await fetch(`/__editor/api/posts/${encodeURIComponent(activeSlug)}`, {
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
    mdxNoticeEl.hidden = true;
    modeWysiwygBtn.disabled = false;
    modeWysiwygBtn.title = '';
    rawEditor.value = '';
    await destroyMilkdown();
    updateUrlSlug(null);
    syncMetadataInputs();
    renderSidebar();
  }
});

// New draft modal
newPostBtn.addEventListener('click', () => {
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
splitDivider.addEventListener('pointerdown', (e) => {
  draggingSplit = true;
  splitDivider.classList.add('dragging');
  previewIframe.style.pointerEvents = 'none';
  splitDivider.setPointerCapture(e.pointerId);
});

splitDivider.addEventListener('pointermove', (e) => {
  if (!draggingSplit) return;
  const rect = workspaceEl.getBoundingClientRect();
  const pct = Math.min(80, Math.max(20, ((e.clientX - rect.left) / rect.width) * 100));
  editorPane.style.flex = `0 0 ${pct}%`;
  previewPane.style.flex = `1 1 ${100 - pct}%`;
});

const stopSplitDrag = () => {
  if (!draggingSplit) return;
  draggingSplit = false;
  splitDivider.classList.remove('dragging');
  previewIframe.style.pointerEvents = '';
};

splitDivider.addEventListener('pointerup', stopSplitDrag);
splitDivider.addEventListener('pointercancel', stopSplitDrag);

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void saveCurrentPost();
  } else if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
    e.preventDefault();
    studioEl.dataset.sidebar = studioEl.dataset.sidebar === 'open' ? 'closed' : 'open';
  }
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
