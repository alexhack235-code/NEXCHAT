/**
 * =============================================================================
 * NEXCHAT GLOBAL DROP INFINITE THREADING ENGINE
 * (src/js/global-drop-threads.js)
 * Multi-layer parentId/rootId reply trees, ancestor chain reconstruction,
 * navigation stack with scrollTop restoration, Relevant/Recent sorting,
 * deleted/blocked placeholders, persisted reply likes, pinned video bar,
 * and rich reply attachment management.
 * Strictly 0 Unicode Emojis | Windows CRLF safe ES module
 * =============================================================================
 */

import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove
} from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
import {
  validateVideoDuration,
  isVideoCandidate,
  resolveNormalizedVideoFile,
  isGenericOrEmptyMime
} from './video-pipeline.js';

export function buildReplyTreeIndex(replies = [], rootDropId = '') {
  const byId = new Map();
  const childrenByParent = new Map();
  const safeRootId = String(rootDropId || '');

  const normalized = (Array.isArray(replies) ? replies : []).map((raw) => {
    if (!raw || !raw.id) return null;
    const parentId = raw.parentId ? String(raw.parentId) : safeRootId;
    const rootId = raw.rootId ? String(raw.rootId) : safeRootId;
    const item = {
      ...raw,
      id: String(raw.id),
      parentId,
      rootId,
      depth: Number.isFinite(Number(raw.depth)) ? Number(raw.depth) : (parentId === safeRootId ? 1 : 2)
    };
    byId.set(item.id, item);
    return item;
  }).filter(Boolean);

  for (const item of normalized) {
    const pid = item.parentId || safeRootId;
    if (!childrenByParent.has(pid)) {
      childrenByParent.set(pid, []);
    }
    childrenByParent.get(pid).push(item);
  }

  return { byId, childrenByParent, all: normalized };
}

export function collectAncestorChain(treeIndex, rootDrop, focusedId) {
  if (!rootDrop) return [];
  const targetId = String(focusedId || rootDrop.id || '');
  if (!targetId || targetId === rootDrop.id) return [];

  const chain = [];
  const visited = new Set([targetId]);
  let current = treeIndex?.byId?.get(targetId) || null;
  let guard = 0;

  while (current && guard < 40) {
    guard++;
    const pid = current.parentId ? String(current.parentId) : String(rootDrop.id);
    if (!pid || pid === rootDrop.id) {
      chain.unshift({ ...rootDrop, _isRootDrop: true });
      break;
    }
    if (visited.has(pid)) break;
    visited.add(pid);

    const parentReply = treeIndex?.byId?.get(pid);
    if (parentReply) {
      chain.unshift(parentReply);
      current = parentReply;
    } else {
      chain.unshift({
        id: pid,
        parentId: rootDrop.id,
        rootId: rootDrop.id,
        deleted: true,
        content: 'This reply is unavailable.',
        createdAtMs: current.createdAtMs || rootDrop.createdAtMs || Date.now()
      });
      chain.unshift({ ...rootDrop, _isRootDrop: true });
      break;
    }
  }

  if (!chain.length || chain[0]?.id !== rootDrop.id) {
    chain.unshift({ ...rootDrop, _isRootDrop: true });
  }
  return chain;
}

export function sortThreadReplies(replies = [], sortMode = 'relevant', myUid = '', treeIndex = null) {
  const arr = Array.isArray(replies) ? [...replies] : [];
  if (sortMode === 'recent') {
    arr.sort((a, b) => {
      const aMs = Number(a?.createdAtMs || (a?.createdAt?.seconds ? a.createdAt.seconds * 1000 : 0)) || 0;
      const bMs = Number(b?.createdAtMs || (b?.createdAt?.seconds ? b.createdAt.seconds * 1000 : 0)) || 0;
      return bMs - aMs;
    });
    return arr;
  }

  const getChildCount = (rep) => {
    const direct = treeIndex?.childrenByParent?.get(rep.id)?.length || 0;
    return Math.max(Number(rep?.repliesCount || 0), direct);
  };
  const getLikesCount = (rep) => {
    const likedArrLen = Array.isArray(rep?.likedBy) ? rep.likedBy.length : (Array.isArray(rep?.likes) ? rep.likes.length : 0);
    return Math.max(Number(rep?.likesCount || rep?.signalsCount || 0), likedArrLen);
  };
  const score = (rep) => {
    const isDeleted = Boolean(rep?.deleted);
    if (isDeleted) return -100000;
    const likes = getLikesCount(rep);
    const subReplies = getChildCount(rep);
    const isMine = myUid && (rep?.authorId === myUid || rep?.userId === myUid) ? 2 : 0;
    const hasMedia = (Array.isArray(rep?.mediaUrls) && rep.mediaUrls.length > 0) || Boolean(rep?.codeSnippet) || Boolean(rep?.voiceUrl) ? 1.5 : 0;
    const ageHours = Math.max(0.1, (Date.now() - (Number(rep?.createdAtMs) || Date.now())) / 3600000);
    const recencyBoost = 4 / (1 + ageHours * 0.35);
    return (likes * 2.5) + (subReplies * 3.5) + isMine + hasMedia + recencyBoost;
  };

  arr.sort((a, b) => {
    const diff = score(b) - score(a);
    if (Math.abs(diff) > 0.001) return diff;
    const aMs = Number(a?.createdAtMs || 0) || 0;
    const bMs = Number(b?.createdAtMs || 0) || 0;
    return aMs - bMs;
  });
  return arr;
}

export class GlobalDropThreadManager {
  constructor(engine, deps = {}) {
    this.engine = engine;
    this._deps = deps || {};
    this.stack = [];
    this.rootDrop = null;
    this.focusedId = null;
    this.replyTree = buildReplyTreeIndex([], '');
    this.sortMode = 'relevant';
    this.unsubscribe = null;
    this.attachments = []; // { id, kind: 'media'|'code'|'voice', ... }
    this._bound = false;
    this._pinObserver = null;
    this._pinnedVideoOriginalParent = null;
    this._pinnedVideoEl = null;
    this._pinnedVideoAnchor = null;
    this._swipeStart = null;
    this._popstateBound = false;
    this._onDrawerPopstate = null;
  }

  get db() {
    return typeof this._deps.getDb === 'function' ? this._deps.getDb() : (this._deps.db || null);
  }

  get auth() {
    return typeof this._deps.getAuth === 'function' ? this._deps.getAuth() : (this._deps.auth || null);
  }

  get uploadAnyMedia() {
    return typeof this._deps.getUploadAnyMedia === 'function' ? this._deps.getUploadAnyMedia() : (this._deps.uploadAnyMedia || null);
  }

  get buildNexPublicLink() {
    return typeof this._deps.getBuildNexPublicLink === 'function' ? this._deps.getBuildNexPublicLink() : (this._deps.buildNexPublicLink || null);
  }

  getActiveLayer() {
    return this.stack.length ? this.stack[this.stack.length - 1] : null;
  }

  isOpen() {
    const drawer = document.getElementById('globalDropRepliesDrawer');
    return Boolean(drawer && drawer.style.display && drawer.style.display !== 'none' && !drawer.classList.contains('is-closing'));
  }

  _getBlockedUidSet() {
    const set = new Set();
    try {
      if (Array.isArray(window.blockedUsers)) {
        window.blockedUsers.forEach((u) => {
          const id = typeof u === 'string' ? u : (u?.uid || u?.id);
          if (id) set.add(String(id));
        });
      }
      if (window.blockedUsers instanceof Set) {
        window.blockedUsers.forEach((id) => id && set.add(String(id)));
      }
      const raw = localStorage.getItem('nex_blocked_users');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((u) => {
            const id = typeof u === 'string' ? u : (u?.uid || u?.id);
            if (id) set.add(String(id));
          });
        }
      }
    } catch (_) {}
    return set;
  }

  _getReplyLikedState(reply, myUid) {
    if (!reply) return false;
    const likedList = Array.isArray(reply.likedBy) ? reply.likedBy : (Array.isArray(reply.likes) ? reply.likes : []);
    if (myUid && likedList.includes(myUid)) return true;
    try {
      const raw = localStorage.getItem('nex_gd_liked_replies');
      if (raw) {
        const ids = JSON.parse(raw);
        if (Array.isArray(ids) && ids.includes(`${this.rootDrop?.id || ''}:${reply.id}`)) return true;
      }
    } catch (_) {}
    return false;
  }

  _saveLocalReplyLike(replyId, isLiked) {
    if (!replyId || !this.rootDrop?.id) return;
    try {
      const key = `${this.rootDrop.id}:${replyId}`;
      const raw = localStorage.getItem('nex_gd_liked_replies');
      const list = raw ? JSON.parse(raw) : [];
      const next = Array.isArray(list) ? list.filter((x) => x !== key) : [];
      if (isLiked) next.unshift(key);
      localStorage.setItem('nex_gd_liked_replies', JSON.stringify(next.slice(0, 400)));
    } catch (_) {}
  }

  bind() {
    if (this._bound) return;
    this._bound = true;

    const drawer = document.getElementById('globalDropRepliesDrawer');
    const closeBtn = document.getElementById('globalDropRepliesCloseBtn');
    const sendBtn = document.getElementById('globalDropReplySendBtn');
    const input = document.getElementById('globalDropReplyInput');
    const shareBtn = document.getElementById('globalDropThreadShareBtn');
    const threadComposer = document.getElementById('globalDropThreadComposer');
    const collapseBtn = document.getElementById('globalDropThreadCollapseBtn');
    const sortBar = document.getElementById('globalDropRepliesSortBar');
    const pinnedBar = document.getElementById('globalDropThreadPinnedVideoBar');
    const addMediaBtn = document.getElementById('globalDropThreadAddMediaBtn');
    const addCodeBtn = document.getElementById('globalDropThreadAddCodeBtn');
    const addVoiceBtn = document.getElementById('globalDropThreadAddVoiceBtn');

    const setThreadComposerExpanded = (expanded) => {
      if (!threadComposer) return;
      const next = Boolean(expanded);
      threadComposer.classList.toggle('is-expanded', next);
      if (collapseBtn) collapseBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
    };
    this._setComposerExpanded = setThreadComposerExpanded;
    this.engine._setThreadComposerExpanded = setThreadComposerExpanded;

    closeBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.popOrClose();
    });

    drawer?.addEventListener('click', (e) => {
      if (e.target === drawer) {
        this.popOrClose();
      }
    });

    shareBtn?.addEventListener('click', () => {
      const focused = this.getFocusedItem();
      if (!focused) return;
      if (focused.id === this.rootDrop?.id) {
        this.engine.shareDropToChat(this.rootDrop);
      } else {
        this.shareReply(focused);
      }
    });

    input?.addEventListener('focus', () => setThreadComposerExpanded(true));
    threadComposer?.addEventListener('click', (e) => {
      if (e.target.closest('#globalDropThreadCollapseBtn') || e.target.closest('.x-thread-attachment-remove')) return;
      setThreadComposerExpanded(true);
    });
    collapseBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setThreadComposerExpanded(false);
      input?.blur();
    });

    input?.addEventListener('input', () => {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 160) + 'px';
      this._syncReplySubmitState();
    });

    sortBar?.querySelectorAll('.x-thread-sort-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const mode = btn.getAttribute('data-reply-sort') || 'relevant';
        this.sortMode = mode === 'recent' ? 'recent' : 'relevant';
        sortBar.querySelectorAll('.x-thread-sort-btn').forEach((b) => {
          const act = b === btn;
          b.classList.toggle('active', act);
          b.setAttribute('aria-selected', act ? 'true' : 'false');
        });
        this.renderCurrentReplies();
      });
    });

    pinnedBar?.addEventListener('click', () => {
      const scrollable = document.getElementById('globalDropThreadScrollable');
      if (scrollable) {
        scrollable.scrollTo({ top: 0, behavior: 'smooth' });
      }
      this.unpinVideoBar();
    });

    // Swipe-right gesture on thread drawer pops one layer cleanly
    const container = drawer?.querySelector('.x-thread-container');
    container?.addEventListener('touchstart', (e) => {
      if (e.touches?.length !== 1) return;
      if (e.target.closest('video, audio, input, textarea, .x-media-cell, .x-drop-code-box')) return;
      const t = e.touches[0];
      if (t.clientX <= 44) {
        this._swipeStart = { x: t.clientX, y: t.clientY, time: Date.now() };
      } else {
        this._swipeStart = null;
      }
    }, { passive: true });
    container?.addEventListener('touchend', (e) => {
      if (!this._swipeStart || !e.changedTouches?.length) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - this._swipeStart.x;
      const dy = Math.abs(t.clientY - this._swipeStart.y);
      const dt = Date.now() - this._swipeStart.time;
      this._swipeStart = null;
      if (dx > 72 && dy < 54 && dt < 450) {
        this.popOrClose();
      }
    }, { passive: true });

    // Hardware back / browser back pops one thread layer at a time (or delegates via popThreadLayer)
    if (!this._popstateBound && typeof window !== 'undefined') {
      this._popstateBound = true;
      this._onDrawerPopstate = () => {
        if (window._nexIgnoreNextThreadPopstate > 0) {
          window._nexIgnoreNextThreadPopstate--;
          return;
        }
        if (this.isOpen() && this.stack.length > 0) {
          this.popOrClose({ fromPopstate: true });
        }
      };
      window.addEventListener('popstate', this._onDrawerPopstate);
    }

    // Wire reply composer media, code, voice attachments
    let replyMediaInput = document.getElementById('globalDropThreadMediaFileInput');
    if (!replyMediaInput && threadComposer) {
      replyMediaInput = document.createElement('input');
      replyMediaInput.type = 'file';
      replyMediaInput.id = 'globalDropThreadMediaFileInput';
      replyMediaInput.accept = 'image/*,video/*';
      replyMediaInput.multiple = true;
      replyMediaInput.style.display = 'none';
      threadComposer.appendChild(replyMediaInput);
    }

    replyMediaInput?.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      files.slice(0, 4).forEach((file) => {
        if (this.attachments.filter((a) => a.kind === 'media').length >= 4) return;
        const isVideo = this.engine._isVideoFile(file) || isVideoCandidate(file);
        const mightBeHeaderlessVideo = !isVideo && isGenericOrEmptyMime(file.type) &&
          !/\.(jpe?g|png|gif|webp|avif|svg|bmp|heic|heif|ico|mp3|wav|m4a|aac|flac|opus)$/i.test(file.name || '');
        const previewUrl = URL.createObjectURL(file);
        const att = {
          id: `th_att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'media',
          isVideo,
          file,
          previewUrl,
          label: file.name || (isVideo ? 'Video clip' : 'Photo')
        };
        this.attachments.push(att);

        if (isVideo || mightBeHeaderlessVideo) {
          Promise.resolve(resolveNormalizedVideoFile(file))
            .then((resolved) => {
              const confirmedVideo = Boolean(isVideo || resolved?.isVideo);
              if (!confirmedVideo) return null;
              if (resolved?.file && resolved.file !== att.file) {
                att.file = resolved.file;
                att.label = resolved.file.name || 'Video clip';
                try { if (att.previewUrl) URL.revokeObjectURL(att.previewUrl); } catch (_) {}
                att.previewUrl = URL.createObjectURL(resolved.file);
              }
              if (!att.isVideo) {
                att.isVideo = true;
                this.renderComposerAttachments();
              }
              return validateVideoDuration(att.file, { maxSeconds: 180, label: 'Reply video' });
            })
            .then((check) => {
              if (check && !check.ok) {
                try { if (att.previewUrl) URL.revokeObjectURL(att.previewUrl); } catch (_) {}
                this.attachments = this.attachments.filter((x) => x.id !== att.id);
                this.renderComposerAttachments();
                if (window.showNotif) window.showNotif(check.reason, 'error', 4500);
              }
            })
            .catch(() => {});
        }
      });
      setThreadComposerExpanded(true);
      this.renderComposerAttachments();
    });

    addMediaBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setThreadComposerExpanded(true);
      replyMediaInput?.click();
    });

    addCodeBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setThreadComposerExpanded(true);
      const existingCode = this.attachments.find((a) => a.kind === 'code');
      if (existingCode) {
        this.attachments = this.attachments.filter((a) => a.kind !== 'code');
        this.renderComposerAttachments();
        return;
      }
      this._openInlineCodePrompt();
    });

    addVoiceBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setThreadComposerExpanded(true);
      this._toggleThreadVoiceRecording(addVoiceBtn);
    });

    sendBtn?.addEventListener('click', () => this.submitReply());
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.submitReply();
      }
    });
  }

  _openInlineCodePrompt() {
    const strip = document.getElementById('globalDropThreadComposerAttachments');
    if (!strip) return;
    let codeBox = strip.querySelector('.x-thread-inline-code-editor');
    if (codeBox) {
      codeBox.remove();
      return;
    }
    strip.style.display = 'flex';
    codeBox = document.createElement('div');
    codeBox.className = 'x-thread-inline-code-editor';
    codeBox.style.cssText = 'width:100%;display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid var(--x-border);border-radius:10px;background:rgba(255,255,255,0.03);';
    codeBox.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <select class="x-code-lang-select" style="font-size:12px;">
          <option value="javascript">JavaScript</option>
          <option value="typescript">TypeScript</option>
          <option value="python">Python</option>
          <option value="html">HTML/CSS</option>
          <option value="bash">Bash</option>
          <option value="json">JSON</option>
        </select>
        <div style="display:flex;gap:6px;">
          <button type="button" class="x-thread-attachment-save" style="border:none;border-radius:999px;padding:4px 10px;background:var(--x-green);color:#000;font-weight:700;font-size:11.5px;cursor:pointer;">Attach Code</button>
          <button type="button" class="x-thread-attachment-cancel" style="border:1px solid var(--x-border);border-radius:999px;padding:4px 10px;background:transparent;color:var(--x-text-secondary);font-size:11.5px;cursor:pointer;">Cancel</button>
        </div>
      </div>
      <textarea class="x-code-textarea" rows="3" placeholder="// Paste code snippet..." style="width:100%;font-size:12px;"></textarea>
    `;
    codeBox.querySelector('.x-thread-attachment-cancel')?.addEventListener('click', () => {
      codeBox.remove();
      this.renderComposerAttachments();
    });
    codeBox.querySelector('.x-thread-attachment-save')?.addEventListener('click', () => {
      const code = codeBox.querySelector('textarea')?.value?.trim() || '';
      const language = codeBox.querySelector('select')?.value || 'javascript';
      if (!code) {
        codeBox.remove();
        this.renderComposerAttachments();
        return;
      }
      this.attachments = this.attachments.filter((a) => a.kind !== 'code');
      this.attachments.push({
        id: `th_code_${Date.now()}`,
        kind: 'code',
        language,
        code: code.slice(0, 12000),
        label: `${language} snippet`
      });
      codeBox.remove();
      this.renderComposerAttachments();
    });
    strip.appendChild(codeBox);
    codeBox.querySelector('textarea')?.focus();
  }

  async _toggleThreadVoiceRecording(btn) {
    if (!this._threadRecording) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this._threadMediaStream = stream;
        this._threadAudioChunks = [];
        this._threadRecorder = new MediaRecorder(stream);
        this._threadRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) this._threadAudioChunks.push(e.data);
        };
        this._threadRecorder.onstop = () => {
          const blob = new Blob(this._threadAudioChunks, { type: 'audio/webm' });
          stream.getTracks().forEach((t) => t.stop());
          btn?.classList.remove('active');
          this._threadRecording = false;
          if (blob.size > 0) {
            this.attachments = this.attachments.filter((a) => a.kind !== 'voice');
            this.attachments.push({
              id: `th_voice_${Date.now()}`,
              kind: 'voice',
              blob,
              label: 'Voice reply'
            });
            this.renderComposerAttachments();
          }
        };
        this._threadRecorder.start();
        this._threadRecording = true;
        btn?.classList.add('active');
        if (window.showNotif) window.showNotif('Recording voice reply... Tap mic again to stop.', 'info', 2500);
      } catch (err) {
        console.warn('[GLOBAL DROP THREAD] Mic error:', err);
        if (window.showNotif) window.showNotif('Microphone access denied or unavailable', 'error');
      }
    } else {
      try {
        if (this._threadRecorder && this._threadRecorder.state !== 'inactive') {
          this._threadRecorder.stop();
        }
      } catch (_) {}
      this._threadRecording = false;
      btn?.classList.remove('active');
    }
  }

  renderComposerAttachments() {
    const strip = document.getElementById('globalDropThreadComposerAttachments');
    if (!strip) return;
    const inlineEditor = strip.querySelector('.x-thread-inline-code-editor');
    strip.querySelectorAll('.x-thread-attachment-chip').forEach((el) => el.remove());

    this.attachments.forEach((att) => {
      const chip = document.createElement('div');
      chip.className = 'x-thread-attachment-chip';
      if (att.kind === 'media' && att.previewUrl && !att.isVideo) {
        const img = document.createElement('img');
        img.src = att.previewUrl;
        img.alt = att.label || 'Attachment';
        chip.appendChild(img);
      } else {
        const ic = document.createElement('i');
        ic.className = att.kind === 'code'
          ? 'fa-solid fa-code'
          : (att.kind === 'voice' ? 'fa-solid fa-microphone' : 'fa-solid fa-film');
        chip.appendChild(ic);
      }
      const span = document.createElement('span');
      span.textContent = att.label || att.kind;
      span.style.overflow = 'hidden';
      span.style.textOverflow = 'ellipsis';
      span.style.whiteSpace = 'nowrap';
      chip.appendChild(span);

      const rem = document.createElement('button');
      rem.type = 'button';
      rem.className = 'x-thread-attachment-remove';
      rem.setAttribute('aria-label', 'Remove attachment');
      rem.innerHTML = '<i class="fa-solid fa-xmark"></i>';
      rem.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (att.previewUrl) {
          try { URL.revokeObjectURL(att.previewUrl); } catch (_) {}
        }
        this.attachments = this.attachments.filter((x) => x.id !== att.id);
        this.renderComposerAttachments();
      });
      chip.appendChild(rem);
      strip.appendChild(chip);
    });

    strip.style.display = (this.attachments.length > 0 || Boolean(inlineEditor)) ? 'flex' : 'none';
    this._syncReplySubmitState();
  }

  _clearAttachments() {
    this.attachments.forEach((att) => {
      if (att.previewUrl) {
        try { URL.revokeObjectURL(att.previewUrl); } catch (_) {}
      }
    });
    this.attachments = [];
    const strip = document.getElementById('globalDropThreadComposerAttachments');
    if (strip) {
      strip.innerHTML = '';
      strip.style.display = 'none';
    }
  }

  _syncReplySubmitState() {
    const input = document.getElementById('globalDropReplyInput');
    const sendBtn = document.getElementById('globalDropReplySendBtn');
    if (!sendBtn) return;
    const hasText = Boolean(input?.value.trim());
    sendBtn.disabled = !(hasText || this.attachments.length > 0);
  }

  getFocusedItem() {
    if (!this.rootDrop) return null;
    if (!this.focusedId || this.focusedId === this.rootDrop.id) {
      return this.rootDrop;
    }
    return this.replyTree.byId.get(this.focusedId) || this.rootDrop;
  }

  async openLayer(rootDrop, focusedReplyId = null, options = {}) {
    if (!rootDrop || !rootDrop.id) return;
    this.bind();

    const drawer = document.getElementById('globalDropRepliesDrawer');
    const scrollable = document.getElementById('globalDropThreadScrollable');
    if (!drawer) return;

    const isSameRoot = this.rootDrop && this.rootDrop.id === rootDrop.id;
    const wasAlreadyOpen = this.isOpen();

    // Save feed scroll position when entering thread from timeline
    if (!wasAlreadyOpen && this.engine?.virtualList) {
      this._feedScrollTop = this.engine.virtualList.saveScrollPosition();
    }

    // Save current layer scrollTop before pushing a deeper layer
    if (wasAlreadyOpen && this.stack.length > 0 && scrollable && !options.replaceTop && !options.jumpToIndex) {
      this.stack[this.stack.length - 1].scrollTop = scrollable.scrollTop || 0;
    }

    this.rootDrop = rootDrop;
    this.engine.currentReplyDrop = rootDrop;
    const targetFocusedId = focusedReplyId ? String(focusedReplyId) : String(rootDrop.id);
    this.focusedId = targetFocusedId;

    if (options.replaceTop && this.stack.length > 0) {
      this.stack[this.stack.length - 1] = {
        dropId: rootDrop.id,
        focusedReplyId: targetFocusedId === rootDrop.id ? null : targetFocusedId,
        scrollTop: Number(options.scrollTop) || 0
      };
    } else if (typeof options.jumpToIndex === 'number') {
      this.stack = this.stack.slice(0, options.jumpToIndex + 1);
    } else {
      const top = this.getActiveLayer();
      const topFocus = top ? (top.focusedReplyId || top.dropId) : null;
      if (!top || top.dropId !== rootDrop.id || topFocus !== targetFocusedId) {
        this.stack.push({
          dropId: rootDrop.id,
          focusedReplyId: targetFocusedId === rootDrop.id ? null : targetFocusedId,
          scrollTop: Number(options.scrollTop) || 0
        });
        if (!options.skipHistoryPush && typeof window !== 'undefined' && window.history?.pushState) {
          try {
            window.history.pushState({ nexThreadLayer: this.stack.length }, '');
          } catch (_) {}
        }
      }
    }

    drawer.classList.remove('is-closing');
    drawer.style.display = 'flex';
    this.engine.feedVideoController?.pauseAll?.(null);

    if (!isSameRoot || !this.unsubscribe) {
      this._subscribeRepliesForRoot(rootDrop.id);
    }

    this.renderFocusedLayer(Number(options.restoreScrollTop ?? 0));
  }

  popOrClose(options = {}) {
    this.unpinVideoBar();

    if (this.stack.length > 1) {
      this.stack.pop();
      const prev = this.stack[this.stack.length - 1];
      this.focusedId = prev.focusedReplyId || prev.dropId;
      this.renderFocusedLayer(prev.scrollTop || 0);
      if (!options.fromPopstate && typeof window !== 'undefined' && window.history?.state?.nexThreadLayer) {
        window._nexIgnoreNextViewerPopstate = (window._nexIgnoreNextViewerPopstate || 0) + 1;
        window._nexIgnoreNextThreadPopstate = (window._nexIgnoreNextThreadPopstate || 0) + 1;
        try { window.history.back(); } catch (_) {}
      }
      return;
    }

    this.stack = [];
    this.closeDrawer(options);
  }

  closeDrawer(options = {}) {
    const drawer = document.getElementById('globalDropRepliesDrawer');
    this.unpinVideoBar();
    this._teardownPinObserver();
    this._clearAttachments();
    if (typeof this._setComposerExpanded === 'function') {
      this._setComposerExpanded(false);
    }
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    this.engine.unsubscribeReplies = null;
    this.rootDrop = null;
    this.focusedId = null;
    this.engine.currentReplyDrop = null;

    if (drawer) {
      drawer.classList.add('is-closing');
      setTimeout(() => {
        if (drawer.classList.contains('is-closing')) {
          drawer.classList.remove('is-closing');
          drawer.style.display = 'none';
        }
      }, 210);
    }

    if (this.engine?.virtualList && this._feedScrollTop != null) {
      this.engine.virtualList.restoreScrollPosition(this._feedScrollTop);
      this._feedScrollTop = null;
    }
    this.engine.feedVideoController?.scheduleEvaluate?.();

    if (!options.fromPopstate && typeof window !== 'undefined' && window.history?.state?.nexThreadLayer) {
      window._nexIgnoreNextViewerPopstate = (window._nexIgnoreNextViewerPopstate || 0) + 1;
      window._nexIgnoreNextThreadPopstate = (window._nexIgnoreNextThreadPopstate || 0) + 1;
      try { window.history.back(); } catch (_) {}
    }
  }

  _subscribeRepliesForRoot(rootDropId) {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    const list = document.getElementById('globalDropRepliesList');
    if (list) {
      list.innerHTML = `
        <div style="text-align: center; color: var(--x-text-secondary); padding: 32px 16px;">
          <i class="fa-solid fa-spinner fa-spin" style="font-size: 24px; color: var(--x-green); margin-bottom: 8px; display: block;"></i>
          <span>Loading replies...</span>
        </div>
      `;
    }
    if (!this.db || !rootDropId) return;

    const repliesCol = collection(this.db, 'global_drops', rootDropId, 'replies');
    const q = query(repliesCol, orderBy('createdAtMs', 'asc'), limit(200));

    this.unsubscribe = onSnapshot(q, (snapshot) => {
      const items = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() });
      });
      this.replyTree = buildReplyTreeIndex(items, rootDropId);
      this.engine.currentThreadReplies = items;
      this.renderFocusedLayer(null);
    }, (err) => {
      console.error('[GLOBAL DROP THREAD] Replies stream error:', err);
    });
    this.engine.unsubscribeReplies = this.unsubscribe;
  }

  renderFocusedLayer(restoreScrollTop = null) {
    if (!this.rootDrop) return;
    const focused = this.getFocusedItem();
    if (!focused) return;

    const isRootFocus = focused.id === this.rootDrop.id;
    const replyingHandle = document.getElementById('globalDropThreadReplyingHandle');
    const headerSub = document.getElementById('globalDropThreadHeaderSub');
    const composerAvatar = document.getElementById('globalDropThreadComposerAvatar');
    const scrollable = document.getElementById('globalDropThreadScrollable');

    if (composerAvatar) composerAvatar.src = this.engine.getAvatar();
    const targetHandle = focused.authorHandle || this.rootDrop.authorHandle || 'node';
    if (replyingHandle) replyingHandle.textContent = `@${targetHandle}`;
    if (headerSub) headerSub.textContent = isRootFocus ? `@${targetHandle}` : `Reply by @${targetHandle}`;

    this._renderAncestors(focused);
    this._renderFocusedParent(focused, isRootFocus);
    this.renderCurrentReplies();

    if (typeof restoreScrollTop === 'number' && scrollable) {
      requestAnimationFrame(() => {
        scrollable.scrollTop = restoreScrollTop;
      });
    }
  }

  _renderAncestors(focused) {
    const ancestorsHost = document.getElementById('globalDropThreadAncestors');
    if (!ancestorsHost) return;
    if (!this.rootDrop || focused.id === this.rootDrop.id) {
      ancestorsHost.innerHTML = '';
      ancestorsHost.style.display = 'none';
      return;
    }

    const chain = collectAncestorChain(this.replyTree, this.rootDrop, focused.id);
    if (!chain.length) {
      ancestorsHost.innerHTML = '';
      ancestorsHost.style.display = 'none';
      return;
    }

    const blocked = this._getBlockedUidSet();
    ancestorsHost.innerHTML = '';
    ancestorsHost.style.display = 'flex';

    chain.forEach((item) => {
      const isBlocked = Boolean((item.authorId || item.userId) && blocked.has(String(item.authorId || item.userId)));
      if (item.deleted || isBlocked) {
        const ph = document.createElement('div');
        ph.className = 'x-reply-placeholder';
        ph.innerHTML = `<i class="fa-regular fa-eye-slash"></i> <span>${isBlocked ? 'Reply from a blocked account' : 'This drop or reply was deleted'}</span>`;
        ancestorsHost.appendChild(ph);
        return;
      }

      const row = document.createElement('article');
      row.className = 'x-thread-ancestor-row x-thread-ancestor-card';
      const safeAvatar = this.engine._sanitizeProfileMediaUrl(item.authorPhoto, 'logo.jpg');
      const safeAuthor = this.engine.escapeHtml(item.authorName || 'Transmitter');
      const safeHandle = this.engine.escapeHtml(item.authorHandle || 'node');
      const timeStr = this.engine.formatRelativeTime(item.createdAtMs || (item.createdAt?.seconds ? item.createdAt.seconds * 1000 : Date.now()));
      const contentHtml = this.engine.formatDropText(item.content || '');

      row.innerHTML = `
        <div class="x-drop-avatar-col">
          <div class="x-avatar-wrap">
            <img src="${safeAvatar}" alt="${safeAuthor}" class="x-drop-avatar" loading="lazy" onerror="this.src='logo.jpg'" />
          </div>
          <div class="x-thread-connector-line"></div>
        </div>
        <div class="x-thread-ancestor-body">
          <div class="x-drop-header">
            <div class="x-drop-author-info">
              <span class="x-drop-author-name">${safeAuthor}</span>
              <i class="fa-solid fa-circle-check x-drop-verified"></i>
              <span class="x-drop-author-handle">@${safeHandle}</span>
              <span class="x-drop-dot">&middot;</span>
              <span class="x-drop-time">${timeStr}</span>
            </div>
          </div>
          ${contentHtml ? `<div class="x-drop-text">${contentHtml}</div>` : ''}
        </div>
      `;

      row.addEventListener('click', (e) => {
        if (e.target.closest('a.drop-mention, a.drop-hashtag')) return;
        e.stopPropagation();
        const targetFocus = item._isRootDrop || item.id === this.rootDrop.id ? null : item.id;
        const idx = this.stack.findIndex((s) => (s.focusedReplyId || s.dropId) === (targetFocus || this.rootDrop.id));
        if (idx >= 0) {
          this.openLayer(this.rootDrop, targetFocus, { jumpToIndex: idx, restoreScrollTop: this.stack[idx].scrollTop || 0 });
        } else {
          this.openLayer(this.rootDrop, targetFocus, { replaceTop: true, scrollTop: 0 });
        }
      });

      ancestorsHost.appendChild(row);
    });
  }

  _renderFocusedParent(focused, isRootFocus) {
    const parentContainer = document.getElementById('globalDropThreadParent');
    if (!parentContainer) return;

    this._teardownPinObserver();
    this.unpinVideoBar();

    const blocked = this._getBlockedUidSet();
    const authorUid = focused.authorId || focused.userId || '';
    const isBlocked = Boolean(authorUid && blocked.has(String(authorUid)));
    if (focused.deleted || isBlocked) {
      parentContainer.innerHTML = `
        <div class="x-reply-placeholder">
          <i class="fa-regular fa-eye-slash"></i>
          <span>${isBlocked ? 'This reply is from a blocked account.' : 'This reply has been deleted.'}</span>
        </div>
      `;
      return;
    }

    const myUid = this.engine.getUID();
    const isSelf = Boolean(myUid && authorUid && myUid === authorUid);
    const myFollowingList = Array.isArray(window.myFollowing) ? window.myFollowing : [];
    let isFollowingAuthor = Boolean(authorUid && myFollowingList.includes(authorUid));
    const safeAuthor = this.engine.escapeHtml(focused.authorName || 'Transmitter');
    const safeHandle = this.engine.escapeHtml(focused.authorHandle || 'node');
    const safeAvatar = this.engine._sanitizeProfileMediaUrl(focused.authorPhoto, 'logo.jpg');
    const fullTimeStr = this.engine.formatFullTimestamp(focused.createdAtMs || (focused.createdAt?.seconds ? focused.createdAt.seconds * 1000 : Date.now()));

    const directChildren = this.replyTree.childrenByParent.get(focused.id) || [];
    const repliesCount = Math.max(Number(focused.repliesCount || 0), directChildren.length);
    const likesCount = isRootFocus
      ? (focused.signalsCount || focused.likesCount || (Array.isArray(focused.likes) ? focused.likes.length : 0))
      : Math.max(Number(focused.likesCount || focused.signalsCount || 0), Array.isArray(focused.likedBy) ? focused.likedBy.length : (Array.isArray(focused.likes) ? focused.likes.length : 0));
    const echoesCount = focused.echoesCount || focused.repostsCount || (Array.isArray(focused.echoes) ? focused.echoes.length : 0);
    const viewsCount = focused.viewsCount || (likesCount ? likesCount * 4 + 18 : 84);

    const isSignaled = isRootFocus
      ? (Array.isArray(focused.likes) && focused.likes.includes(myUid))
      : this._getReplyLikedState(focused, myUid);
    const isEchoed = isRootFocus && Array.isArray(focused.echoes) && focused.echoes.includes(myUid);
    const isBookmarked = this.engine.isDropBookmarked(focused.id);

    const formattedContent = this.engine.formatDropText(focused.content || '');
    const mediaHtml = this.engine.buildMediaGridHtml(focused, { inFeed: false });
    const pollHtml = this.engine.buildPollHtml(focused, myUid);
    const codeHtml = this.engine.buildCodeBoxHtml(focused.codeSnippet);
    const voiceHtml = focused.voiceUrl ? `
      <div class="x-drop-voice-player global-drop-voice-player" style="margin: 12px 0;">
        <button type="button" class="x-drop-voice-play-btn global-drop-voice-play-btn" data-url="${this.engine.escapeHtml(focused.voiceUrl)}">
          <i class="fa-solid fa-play"></i>
        </button>
        <div class="x-drop-voice-wave-bars global-drop-voice-wave-bars">
          ${Array.from({ length: 32 }).map((_, i) => `<div class="x-drop-voice-wave-bar" style="height: ${4 + (i % 7) * 3}px;"></div>`).join('')}
        </div>
        <span style="font-size: 11px; color: var(--x-text-secondary); font-family: var(--x-mono); letter-spacing: 0.5px;">AUDIO DROP</span>
      </div>
    ` : '';

    let geoBadgeHtml = '';
    if (focused.location && (focused.location.city || focused.location.label)) {
      const locLabel = this.engine.escapeHtml(focused.location.city || focused.location.label);
      geoBadgeHtml = `<span class="x-drop-geo-badge"><i class="fa-solid fa-location-dot"></i><span>${locLabel}</span></span>`;
    }
    let ttlBadge = '';
    if (focused.ttl && focused.ttl !== 'permanent') {
      ttlBadge = `<span class="x-drop-ttl-badge"><i class="fa-regular fa-clock"></i> ${this.engine.escapeHtml(String(focused.ttl))}</span>`;
    }

    const followBtnHtml = (!isSelf && authorUid)
      ? `<button type="button" id="globalDropThreadFollowBtn" class="x-thread-follow-btn${isFollowingAuthor ? ' following' : ''}" aria-pressed="${isFollowingAuthor ? 'true' : 'false'}">${isFollowingAuthor ? 'Following' : 'Follow'}</button>`
      : '';

    parentContainer.innerHTML = `
      <div class="x-thread-parent-author-row">
        <div class="x-thread-parent-author-info">
          <img src="${safeAvatar}" alt="${safeAuthor}" class="x-thread-parent-avatar" onerror="this.src='logo.jpg'" />
          <div class="x-thread-parent-names">
            <span class="x-thread-parent-name">
              ${safeAuthor}
              <i class="fa-solid fa-circle-check x-drop-verified" title="Verified Cyber Node"></i>
            </span>
            <span class="x-thread-parent-handle">@${safeHandle}</span>
          </div>
        </div>
        <div class="x-thread-parent-header-actions">
          ${followBtnHtml}
          <button type="button" class="x-thread-action-icon-btn global-drop-card-more-btn" title="More options" aria-label="More options">
            <i class="fa-solid fa-ellipsis"></i>
          </button>
        </div>
      </div>

      ${formattedContent ? `<div class="x-thread-parent-content">${formattedContent}</div>` : ''}
      ${mediaHtml}
      ${pollHtml}
      ${codeHtml}
      ${voiceHtml}

      <div class="x-thread-metrics-bar">
        <span class="x-thread-metric-time">${fullTimeStr}</span>
        <span class="x-thread-metric-sep">&middot;</span>
        <span class="x-thread-metric-source"><i class="fa-solid fa-satellite-dish"></i> NEX Radar</span>
        ${geoBadgeHtml}
        ${ttlBadge}
        <span class="x-thread-metric-sep">&middot;</span>
        <span class="x-thread-metric-stat"><strong id="threadParentViewsCount">${this.engine.escapeHtml(String(this.engine.formatCompactNumber(viewsCount)))}</strong> Views</span>
        ${isRootFocus ? `<span class="x-thread-metric-stat"><strong id="threadParentEchoesCount">${this.engine.escapeHtml(String(echoesCount))}</strong> Reposts</span>` : ''}
        <span class="x-thread-metric-stat"><strong id="threadParentRepliesCount">${this.engine.escapeHtml(String(repliesCount))}</strong> Replies</span>
        <span class="x-thread-metric-stat"><strong id="threadParentLikesCount">${this.engine.escapeHtml(String(likesCount))}</strong> Likes</span>
      </div>

      <div class="x-thread-parent-actions x-drop-actions">
        <button type="button" class="x-action-btn x-action-reply global-drop-action-btn discuss" title="Replies" aria-label="Replies: ${repliesCount}">
          <div class="x-action-icon-circle"><i class="fa-regular fa-comment"></i></div>
          <span class="x-action-count reply-count">${repliesCount}</span>
        </button>
        ${isRootFocus ? `
        <button type="button" class="x-action-btn x-action-echo global-drop-action-btn echo ${isEchoed ? 'active' : ''}" title="Reposts" aria-pressed="${isEchoed ? 'true' : 'false'}" aria-label="Reposts: ${echoesCount}">
          <div class="x-action-icon-circle"><i class="fa-solid fa-retweet"></i></div>
          <span class="x-action-count echo-count">${echoesCount}</span>
        </button>
        ` : ''}
        <button type="button" class="x-action-btn x-action-like global-drop-action-btn signal ${isSignaled ? 'active liked' : ''}" id="threadParentLikeBtn" title="Likes" aria-pressed="${isSignaled ? 'true' : 'false'}" aria-label="Likes: ${likesCount}">
          <div class="x-action-icon-circle"><i class="${isSignaled ? 'fa-solid fa-heart' : 'fa-regular fa-heart'}"></i></div>
          <span class="x-action-count signal-count">${likesCount}</span>
        </button>
        <button type="button" class="x-action-btn x-action-bookmark global-drop-action-btn bookmark ${isBookmarked ? 'active' : ''}" title="Bookmark" aria-pressed="${isBookmarked ? 'true' : 'false'}" aria-label="Bookmark">
          <div class="x-action-icon-circle"><i class="${isBookmarked ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark'}"></i></div>
        </button>
        <button type="button" class="x-action-btn x-action-share global-drop-action-btn forward" title="Share" aria-label="Share">
          <div class="x-action-icon-circle"><i class="fa-solid fa-arrow-up-from-bracket"></i></div>
        </button>
      </div>
    `;

    parentContainer.querySelector('.x-thread-parent-author-info')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.engine.openUserProfile(authorUid, {
        name: focused.authorName,
        handle: focused.authorHandle,
        photo: focused.authorPhoto
      });
    });

    const followBtn = parentContainer.querySelector('#globalDropThreadFollowBtn');
    if (followBtn && authorUid && !isSelf) {
      followBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const actorUid = this.engine.getUID();
        if (!actorUid || actorUid === 'guest') {
          if (window.showNotif) window.showNotif('Please sign in to follow nodes', 'warning');
          return;
        }
        const prev = isFollowingAuthor;
        const next = !prev;
        isFollowingAuthor = next;
        followBtn.classList.toggle('following', next);
        followBtn.textContent = next ? 'Following' : 'Follow';
        followBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
        followBtn.disabled = true;
        try {
          await this.engine._applyFollowMutation(actorUid, authorUid, next, focused.authorHandle || 'node');
          if (this.engine.currentMode === 'following') this.engine.filterAndRenderCachedDrops();
        } catch (_) {
          isFollowingAuthor = prev;
          followBtn.classList.toggle('following', prev);
          followBtn.textContent = prev ? 'Following' : 'Follow';
        } finally {
          followBtn.disabled = false;
        }
      });
    }

    parentContainer.querySelector('.global-drop-action-btn.discuss')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._setComposerExpanded?.(true);
      document.getElementById('globalDropReplyInput')?.focus();
    });

    parentContainer.querySelector('.global-drop-action-btn.signal')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isRootFocus) {
        this.engine.toggleSignal(this.rootDrop.id, parentContainer);
      } else {
        this.toggleReplyLike(focused, parentContainer.querySelector('#threadParentLikeBtn'));
      }
    });

    parentContainer.querySelector('.global-drop-action-btn.echo')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isRootFocus) this.engine.toggleEcho(this.rootDrop.id, parentContainer);
    });

    parentContainer.querySelector('.global-drop-action-btn.forward')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isRootFocus) this.engine.shareDropToChat(this.rootDrop);
      else this.shareReply(focused);
    });

    parentContainer.querySelector('.global-drop-action-btn.bookmark')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const bBtn = parentContainer.querySelector('.global-drop-action-btn.bookmark');
      const isNow = this.engine.toggleDropBookmark(focused.id);
      bBtn?.classList.toggle('active', isNow);
      bBtn?.setAttribute('aria-pressed', isNow ? 'true' : 'false');
      const bIcon = bBtn?.querySelector('i');
      if (bIcon) bIcon.className = isNow ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark';
      if (window.showNotif) window.showNotif(isNow ? 'Saved to Bookmarks' : 'Removed from Bookmarks', 'success');
    });

    parentContainer.querySelector('.global-drop-card-more-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isRootFocus) {
        this.engine.openDropOptionsMenu(this.rootDrop);
      } else {
        this.openReplyOptionsMenu(focused);
      }
    });

    const pVoiceBtn = parentContainer.querySelector('.global-drop-voice-play-btn');
    if (pVoiceBtn) {
      pVoiceBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.playVoiceAudio(pVoiceBtn, pVoiceBtn.getAttribute('data-url'));
      });
    }
    this.engine.bindPollActions(parentContainer, focused);
    this.engine.bindSpoilerActions(parentContainer, focused);
    this.engine.hydrateDropMedia(parentContainer);
    this._setupPinnedVideoObserver(parentContainer, focused);
  }

  _setupPinnedVideoObserver(parentContainer, focused) {
    const scrollable = document.getElementById('globalDropThreadScrollable');
    const videoCell = parentContainer.querySelector('.x-media-cell.is-video-cell');
    const video = videoCell?.querySelector('video');
    if (!scrollable || !videoCell || !video || typeof IntersectionObserver !== 'function') return;

    this._pinObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting && !video.paused && !video.ended) {
          this.pinVideoToBar(video, videoCell, focused);
        } else if (entry.isIntersecting && this._pinnedVideoEl === video) {
          this.unpinVideoBar();
        }
      }
    }, {
      root: scrollable,
      threshold: 0.15
    });
    this._pinObserver.observe(videoCell);
  }

  _teardownPinObserver() {
    if (this._pinObserver) {
      try { this._pinObserver.disconnect(); } catch (_) {}
      this._pinObserver = null;
    }
  }

  pinVideoToBar(video, videoCell, focused) {
    const bar = document.getElementById('globalDropThreadPinnedVideoBar');
    if (!bar || !video || this._pinnedVideoEl === video) return;

    this._pinnedVideoEl = video;
    this._pinnedVideoOriginalParent = video.parentNode;
    this._pinnedVideoAnchor = document.createComment('gd-pinned-video-anchor');
    if (this._pinnedVideoOriginalParent) {
      this._pinnedVideoOriginalParent.insertBefore(this._pinnedVideoAnchor, video);
    }

    const safeAuthor = this.engine.escapeHtml(focused?.authorName || 'Video Drop');
    bar.innerHTML = `
      <div class="x-thread-pinned-video-slot"></div>
      <div class="x-thread-pinned-video-meta">
        <span class="x-thread-pinned-video-author">${safeAuthor}</span>
        <span class="x-thread-pinned-video-hint">Tap to jump back to video</span>
      </div>
      <button type="button" class="x-thread-pinned-video-expand" aria-label="Expand video">
        <i class="fa-solid fa-up-right-and-down-left-from-center"></i>
      </button>
    `;
    const slot = bar.querySelector('.x-thread-pinned-video-slot');
    if (slot) {
      video.controls = false;
      slot.appendChild(video);
      video.play().catch(() => {});
    }
    bar.classList.add('is-active');
    bar.style.display = 'flex';
  }

  unpinVideoBar() {
    const bar = document.getElementById('globalDropThreadPinnedVideoBar');
    if (this._pinnedVideoEl && this._pinnedVideoOriginalParent) {
      try {
        this._pinnedVideoEl.controls = true;
        if (this._pinnedVideoAnchor && this._pinnedVideoAnchor.parentNode === this._pinnedVideoOriginalParent) {
          this._pinnedVideoOriginalParent.insertBefore(this._pinnedVideoEl, this._pinnedVideoAnchor);
          this._pinnedVideoAnchor.remove();
        } else {
          this._pinnedVideoOriginalParent.prepend(this._pinnedVideoEl);
        }
        if (!this._pinnedVideoEl.paused) {
          this._pinnedVideoEl.play().catch(() => {});
        }
      } catch (_) {}
    }
    this._pinnedVideoEl = null;
    this._pinnedVideoOriginalParent = null;
    this._pinnedVideoAnchor = null;
    if (bar) {
      bar.classList.remove('is-active');
      bar.style.display = 'none';
      bar.innerHTML = '';
    }
  }

  renderCurrentReplies() {
    const list = document.getElementById('globalDropRepliesList');
    if (!list || !this.rootDrop) return;

    const focused = this.getFocusedItem();
    const focusedId = focused?.id || this.rootDrop.id;
    const rawChildren = this.replyTree.childrenByParent.get(focusedId) || [];
    const sorted = sortThreadReplies(rawChildren, this.sortMode, this.engine.getUID(), this.replyTree);
    const parentHandle = this.engine.escapeHtml(focused?.authorHandle || this.rootDrop.authorHandle || 'node');

    if (!sorted.length) {
      list.innerHTML = `
        <div class="x-thread-empty">
          <i class="fa-regular fa-comment-dots"></i>
          <h3>Be the first to reply</h3>
          <p>Share your perspective or signal back to @${parentHandle}.</p>
        </div>
      `;
      return;
    }

    const blocked = this._getBlockedUidSet();
    const myUid = this.engine.getUID();
    const frag = document.createDocumentFragment();

    sorted.forEach((rep) => {
      const authorUid = rep.authorId || rep.userId || '';
      const isBlocked = Boolean(authorUid && blocked.has(String(authorUid)));
      const childReplies = this.replyTree.childrenByParent.get(rep.id) || [];

      if (rep.deleted || isBlocked) {
        const ph = document.createElement('div');
        ph.className = 'x-reply-placeholder';
        ph.innerHTML = `<i class="fa-regular fa-eye-slash"></i> <span>${isBlocked ? 'Reply from a blocked account' : 'This reply was deleted'}</span>`;
        if (childReplies.length > 0) {
          ph.style.cursor = 'pointer';
          ph.innerHTML += ` <span style="margin-left:auto;color:var(--x-green);font-style:normal;font-weight:700;">View ${childReplies.length} ${childReplies.length === 1 ? 'reply' : 'replies'}</span>`;
          ph.addEventListener('click', () => this.openLayer(this.rootDrop, rep.id));
        }
        frag.appendChild(ph);
        return;
      }

      const rTime = this.engine.formatRelativeTime(rep.createdAtMs || (rep.createdAt?.seconds ? rep.createdAt.seconds * 1000 : Date.now()));
      const rAuthor = this.engine.escapeHtml(rep.authorName || 'Transmitter');
      const rHandle = this.engine.escapeHtml(rep.authorHandle || 'node');
      const rAvatar = this.engine._sanitizeProfileMediaUrl(rep.authorPhoto, 'logo.jpg');
      const replyToHandle = this.engine.escapeHtml(rep.parentAuthorHandle || focused?.authorHandle || this.rootDrop.authorHandle || 'node');
      const subCount = Math.max(Number(rep.repliesCount || 0), childReplies.length);
      const likesCount = Math.max(Number(rep.likesCount || rep.signalsCount || 0), Array.isArray(rep.likedBy) ? rep.likedBy.length : (Array.isArray(rep.likes) ? rep.likes.length : 0));
      const isLiked = this._getReplyLikedState(rep, myUid);

      const mediaHtml = this.engine.buildMediaGridHtml(rep, { inFeed: false });
      const codeHtml = this.engine.buildCodeBoxHtml(rep.codeSnippet);
      const voiceHtml = rep.voiceUrl ? `
        <div class="x-drop-voice-player global-drop-voice-player">
          <button type="button" class="x-drop-voice-play-btn global-drop-voice-play-btn" data-url="${this.engine.escapeHtml(rep.voiceUrl)}">
            <i class="fa-solid fa-play"></i>
          </button>
          <div class="x-drop-voice-wave-bars global-drop-voice-wave-bars">
            ${Array.from({ length: 24 }).map((_, i) => `<div class="x-drop-voice-wave-bar" style="height: ${4 + (i % 7) * 3}px;"></div>`).join('')}
          </div>
          <span style="font-size: 11px; color: var(--x-text-secondary); font-family: var(--x-mono);">VOICE REPLY</span>
        </div>
      ` : '';

      const row = document.createElement('article');
      row.className = 'x-reply-row';
      row.dataset.replyId = rep.id;
      row.innerHTML = `
        <div class="x-drop-avatar-col">
          <div class="x-avatar-wrap">
            <img src="${rAvatar}" alt="${rAuthor}" class="x-drop-avatar" loading="lazy" onerror="this.src='logo.jpg'" />
          </div>
          ${subCount > 0 ? '<div class="x-thread-connector-line"></div>' : ''}
        </div>
        <div class="x-drop-main-col">
          <div class="x-drop-header">
            <div class="x-drop-author-info">
              <span class="x-drop-author-name">${rAuthor}</span>
              <i class="fa-solid fa-circle-check x-drop-verified"></i>
              <span class="x-drop-author-handle">@${rHandle}</span>
              <span class="x-drop-dot">&middot;</span>
              <span class="x-drop-time">${rTime}</span>
            </div>
          </div>
          <div class="x-reply-context-line">Replying to <span>@${replyToHandle}</span></div>
          ${rep.content ? `<div class="x-drop-text">${this.engine.formatDropText(rep.content)}</div>` : ''}
          ${mediaHtml}
          ${codeHtml}
          ${voiceHtml}
          <div class="x-action-row x-drop-actions">
            <button type="button" class="x-action-btn x-action-reply reply-to-reply" title="Reply" aria-label="Replies: ${subCount}">
              <div class="x-action-icon-circle"><i class="fa-regular fa-comment"></i></div>
              <span class="x-action-count x-reply-subcount">${subCount}</span>
            </button>
            <button type="button" class="x-action-btn x-action-like like-reply ${isLiked ? 'active liked' : ''}" title="Like" aria-pressed="${isLiked ? 'true' : 'false'}" aria-label="Likes: ${likesCount}">
              <div class="x-action-icon-circle"><i class="${isLiked ? 'fa-solid fa-heart' : 'fa-regular fa-heart'}"></i></div>
              <span class="x-action-count like-rep-count">${likesCount}</span>
            </button>
            <button type="button" class="x-action-btn x-action-share share-reply" title="Share" aria-label="Share reply">
              <div class="x-action-icon-circle"><i class="fa-solid fa-arrow-up-from-bracket"></i></div>
            </button>
          </div>
        </div>
      `;

      row.querySelector('.x-drop-avatar-col')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.openUserProfile(authorUid, { name: rep.authorName, handle: rep.authorHandle, photo: rep.authorPhoto });
      });
      row.querySelector('.x-drop-author-name')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.engine.openUserProfile(authorUid, { name: rep.authorName, handle: rep.authorHandle, photo: rep.authorPhoto });
      });
      row.querySelector('.reply-to-reply')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openLayer(this.rootDrop, rep.id);
      });
      row.querySelector('.like-reply')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleReplyLike(rep, e.currentTarget);
      });
      row.querySelector('.share-reply')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.shareReply(rep);
      });
      const rVoice = row.querySelector('.global-drop-voice-play-btn');
      if (rVoice) {
        rVoice.addEventListener('click', (e) => {
          e.stopPropagation();
          this.engine.playVoiceAudio(rVoice, rVoice.getAttribute('data-url'));
        });
      }

      row.addEventListener('click', (e) => {
        if (e.target.closest('button, a, video, audio, .x-media-cell, .x-drop-code-box')) return;
        this.openLayer(this.rootDrop, rep.id);
      });

      this.engine.bindSpoilerActions(row, rep);
      this.engine.hydrateDropMedia(row);
      frag.appendChild(row);
    });

    list.innerHTML = '';
    list.appendChild(frag);
  }

  async toggleReplyLike(reply, btn) {
    if (!reply || !reply.id || !this.rootDrop?.id) return;
    const myUid = this.engine.getUID();
    if (!myUid) {
      if (window.showNotif) window.showNotif('Please sign in to like replies', 'warning');
      return;
    }

    const wasLiked = btn ? (btn.classList.contains('active') || btn.classList.contains('liked')) : this._getReplyLikedState(reply, myUid);
    const nextLiked = !wasLiked;
    const cntEl = btn?.querySelector('.like-rep-count, .signal-count, .x-action-count');
    const curCount = cntEl ? (parseInt(cntEl.textContent || '0', 10) || 0) : (Number(reply.likesCount) || 0);
    const nextCount = nextLiked ? curCount + 1 : Math.max(0, curCount - 1);

    if (btn) {
      btn.classList.toggle('active', nextLiked);
      btn.classList.toggle('liked', nextLiked);
      btn.setAttribute('aria-pressed', nextLiked ? 'true' : 'false');
      const icon = btn.querySelector('i');
      if (icon) icon.className = nextLiked ? 'fa-solid fa-heart' : 'fa-regular fa-heart';
    }
    if (cntEl) cntEl.textContent = String(nextCount);
    const parentCount = document.getElementById('threadParentLikesCount');
    if (this.focusedId === reply.id && parentCount) {
      parentCount.textContent = String(nextCount);
    }

    const arr = Array.isArray(reply.likes) ? [...reply.likes] : [];
    if (nextLiked && !arr.includes(myUid)) arr.push(myUid);
    if (!nextLiked) {
      const idx = arr.indexOf(myUid);
      if (idx >= 0) arr.splice(idx, 1);
    }
    reply.likes = arr;
    reply.likedBy = arr;
    reply.likesCount = nextCount;
    this._saveLocalReplyLike(reply.id, nextLiked);

    if (!this.db) return;
    const repRef = doc(this.db, 'global_drops', this.rootDrop.id, 'replies', reply.id);
    try {
      await updateDoc(repRef, {
        likes: nextLiked ? arrayUnion(myUid) : arrayRemove(myUid),
        likesCount: nextLiked ? increment(1) : (curCount > 0 ? increment(-1) : 0)
      });
    } catch (err) {
      console.warn('[GLOBAL DROP THREAD] Reply like update fallback:', err?.message || err);
    }
  }

  shareReply(reply) {
    if (!reply || !this.rootDrop) return;
    let url = '';
    if (typeof this.buildNexPublicLink === 'function') {
      const baseLink = this.buildNexPublicLink({
        type: 'drop',
        id: this.rootDrop.id,
        name: reply.authorName || 'Global Drop Reply',
        handle: reply.authorHandle || '',
        text: reply.content || ''
      });
      const parsed = new URL(baseLink);
      parsed.searchParams.set('reply', reply.id);
      url = parsed.toString();
    } else if (typeof window !== 'undefined') {
      url = `${window.location.origin}${window.location.pathname}?t=drop&id=${encodeURIComponent(this.rootDrop.id)}&reply=${encodeURIComponent(reply.id)}`;
    }
    if (url && navigator.clipboard) {
      navigator.clipboard.writeText(url);
      if (window.showNotif) window.showNotif('Reply thread link copied!', 'success');
    }
  }

  openReplyOptionsMenu(reply) {
    if (!reply || !this.rootDrop) return;
    const myUid = this.engine.getUID();
    const isOwner = myUid && (reply.authorId === myUid || reply.userId === myUid);
    const ok = confirm(isOwner ? 'Delete this reply?' : 'Copy link to this reply?');
    if (!ok) return;
    if (!isOwner) {
      this.shareReply(reply);
      return;
    }
    if (!this.db) return;
    const repRef = doc(this.db, 'global_drops', this.rootDrop.id, 'replies', reply.id);
    updateDoc(repRef, {
      deleted: true,
      deletedAtMs: Date.now(),
      content: '[deleted]'
    }).catch(() => deleteDoc(repRef).catch(() => {}));
  }

  async submitReply() {
    const input = document.getElementById('globalDropReplyInput');
    const sendBtn = document.getElementById('globalDropReplySendBtn');
    const text = input?.value.trim() || '';
    if ((!text && !this.attachments.length) || !this.rootDrop) return;

    const uid = this.engine.getUID();
    if (!uid) {
      if (window.showNotif) window.showNotif('Please sign in to reply to drops', 'warning');
      return;
    }

    const focused = this.getFocusedItem() || this.rootDrop;
    const parentId = focused.id || this.rootDrop.id;
    const rootId = this.rootDrop.id;
    const depth = focused.id === rootId ? 1 : (Number(focused.depth || 1) + 1);

    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    }

    try {
      const uploadedMedia = [];
      let codeSnippet = null;
      let voiceUrl = null;

      for (const att of this.attachments) {
        if (att.kind === 'code' && att.code) {
          codeSnippet = { code: att.code, language: att.language || 'javascript' };
        } else if (att.kind === 'voice' && att.blob && this.uploadAnyMedia) {
          const vf = new File([att.blob], `reply_voice_${Date.now()}.webm`, { type: 'audio/webm' });
          const res = await this.uploadAnyMedia(vf, { folder: 'global_drops', uid, preferImageKit: false, preferCloudinary: true });
          const url = res?.url || res?.downloadUrl;
          if (url && !url.startsWith('blob:')) voiceUrl = url;
        } else if (att.kind === 'media' && att.file && this.uploadAnyMedia) {
          let uploadFile = att.file;
          let isVideo = Boolean(att.isVideo || this.engine._isVideoFile(uploadFile) || isVideoCandidate(uploadFile));
          if (isVideo || isGenericOrEmptyMime(uploadFile.type)) {
            try {
              const resolved = await resolveNormalizedVideoFile(uploadFile);
              if (resolved?.isVideo) {
                isVideo = true;
                att.isVideo = true;
                if (resolved.file) {
                  uploadFile = resolved.file;
                  att.file = resolved.file;
                }
              }
            } catch (_) {}
          }
          if (isVideo) {
            const durCheck = await validateVideoDuration(uploadFile, { maxSeconds: 180, label: 'Reply video' });
            if (!durCheck.ok) {
              throw new Error(durCheck.reason);
            }
          }
          const res = await this.uploadAnyMedia(uploadFile, {
            folder: 'global_drops',
            uid,
            preferImageKit: !isVideo,
            preferCloudinary: Boolean(isVideo)
          });
          const url = res?.url || res?.downloadUrl;
          if (url && !url.startsWith('blob:')) {
            uploadedMedia.push({
              url,
              type: isVideo ? 'video' : 'image',
              name: String(uploadFile.name || att.label || 'media').slice(0, 120)
            });
          }
        }
      }

      const now = Date.now();
      const basePayload = {
        authorId: uid,
        userId: uid,
        authorName: this.engine.getUsername(),
        authorHandle: this.engine.getHandle(),
        authorPhoto: this.engine.getAvatar(),
        content: text || (uploadedMedia.length ? '' : (codeSnippet ? 'Code snippet' : 'Voice reply')),
        createdAt: serverTimestamp(),
        createdAtMs: now
      };

      const extendedPayload = {
        ...basePayload,
        parentId,
        rootId,
        parentAuthorHandle: focused.authorHandle || this.rootDrop.authorHandle || 'node',
        depth,
        repliesCount: 0,
        likesCount: 0,
        likes: [],
        ...(uploadedMedia.length ? { mediaUrls: uploadedMedia.map((m) => m.url), mediaItems: uploadedMedia } : {}),
        ...(codeSnippet ? { codeSnippet } : {}),
        ...(voiceUrl ? { voiceUrl } : {})
      };

      const repliesCol = collection(this.db, 'global_drops', rootId, 'replies');
      let docRef = null;
      try {
        docRef = await addDoc(repliesCol, extendedPayload);
      } catch (ruleErr) {
        // Fallback if Firestore rules haven't been updated yet for extended reply keys
        const fallbackText = [
          basePayload.content,
          codeSnippet ? `\n[${codeSnippet.language}]\n${codeSnippet.code}` : '',
          uploadedMedia.map((m) => m.url).join('\n'),
          voiceUrl || ''
        ].filter(Boolean).join('\n');
        docRef = await addDoc(repliesCol, {
          ...basePayload,
          content: fallbackText.slice(0, 5000) || 'Reply'
        });
      }

      if (parentId === rootId) {
        await updateDoc(doc(this.db, 'global_drops', rootId), { repliesCount: increment(1) }).catch(() => {});
        this.rootDrop.repliesCount = Math.max(1, Number(this.rootDrop.repliesCount || 0) + 1);
      } else {
        await updateDoc(doc(this.db, 'global_drops', rootId, 'replies', parentId), { repliesCount: increment(1) }).catch(() => {});
        await updateDoc(doc(this.db, 'global_drops', rootId), { repliesCount: increment(1) }).catch(() => {});
      }

      if (docRef && !this.replyTree.byId.has(docRef.id)) {
        const localReply = { ...extendedPayload, id: docRef.id, createdAtMs: now };
        const nextAll = [...this.replyTree.all, localReply];
        this.replyTree = buildReplyTreeIndex(nextAll, rootId);
        this.renderFocusedLayer(null);
      }

      if (input) {
        input.value = '';
        input.style.height = 'auto';
      }
      this._clearAttachments();
      this._setComposerExpanded?.(false);
      if (window.showNotif) window.showNotif('Reply transmitted to thread', 'success');
      if (navigator.vibrate) navigator.vibrate(15);
    } catch (err) {
      console.error('[GLOBAL DROP THREAD] Submit reply error:', err);
      if (window.showNotif) window.showNotif('Failed to post reply: ' + (err?.message || 'error'), 'error');
    } finally {
      if (sendBtn) {
        sendBtn.innerHTML = '<span>Reply</span>';
      }
      this._syncReplySubmitState();
    }
  }
}
