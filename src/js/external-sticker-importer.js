/**
 * external-sticker-importer.js
 * WhatsApp (.wastickers / .zip / .webp / folder) & Telegram (t.me/addstickers/... + folder)
 * sticker pack importer integrated with NexChatStickerDB (window.nexStickerStore).
 */
(() => {
  'use strict';

  const ALLOWED_IMAGE_EXTS = new Set(['webp', 'png', 'jpg', 'jpeg', 'gif', 'avif']);
  const ALLOWED_VIDEO_EXTS = new Set(['webm', 'mp4']);
  const MAX_SINGLE_STICKER_BYTES = 3 * 1024 * 1024;
  const MAX_ARCHIVE_ENTRIES = 250;
  const MAX_TOTAL_ARCHIVE_BYTES = 64 * 1024 * 1024;
  const MAX_TITLE_TXT_BYTES = 16 * 1024;
  const TELEGRAM_CONCURRENCY = 4;

  const MIME_BY_EXT = {
    webp: 'image/webp',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    avif: 'image/avif',
    webm: 'video/webm',
    mp4: 'video/mp4',
  };

  function getUidKey() {
    try {
      const uid =
        window.myUID ||
        window.firebaseAuth?.currentUser?.uid ||
        window.auth?.currentUser?.uid ||
        localStorage.getItem('myUID') ||
        localStorage.getItem('auth_uid') ||
        'anon';
      return `nex_tg_bot_token_${uid}`;
    } catch {
      return 'nex_tg_bot_token_anon';
    }
  }

  async function getAuthHeaders(baseHeaders = {}) {
    const headers = { ...baseHeaders };
    try {
      const authObj = window.auth || window.firebaseAuth;
      if (authObj) {
        if (!authObj.currentUser && typeof authObj.authStateReady === 'function') {
          await Promise.race([
            authObj.authStateReady().catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 1200))
          ]);
        }
        const token = await authObj.currentUser?.getIdToken?.();
        if (token) headers['Authorization'] = `Bearer ${token}`;
      }
    } catch {}
    return headers;
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function getExt(name) {
    const clean = String(name || '').split('?')[0].split('#')[0];
    const dot = clean.lastIndexOf('.');
    return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
  }

  function baseName(path) {
    const clean = String(path || '').replace(/\\/g, '/').split('/').pop() || 'sticker';
    return clean.replace(/\.[^/.]+$/, '').slice(0, 48) || 'sticker';
  }

  function bytesToDataUrl(uint8, mimeType) {
    return new Promise((resolve, reject) => {
      try {
        const blob = new Blob([uint8], { type: mimeType || 'image/webp' });
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('Failed to encode sticker blob'));
        reader.readAsDataURL(blob);
      } catch (err) {
        reject(err);
      }
    });
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Failed to read sticker file'));
      reader.readAsDataURL(file);
    });
  }

  function makeStickerId(source, packName, index, name) {
    const slug = String(packName || name || 'pack')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24) || 'pack';
    return `ext_${source}_${slug}_${index}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  async function saveToStickerStore(record) {
    const store = window.nexStickerStore;
    if (!store || typeof store.saveCustomSticker !== 'function') {
      throw new Error('Sticker store is not ready yet. Wait a second and try again.');
    }
    return await store.saveCustomSticker(record);
  }

  /**
   * Minimal pure-JS ZIP Central Directory reader supporting compression method 0 (Store)
   * and method 8 (Deflate-Raw via Web Streams DecompressionStream).
   * Works cleanly on WhatsApp `.wastickers` and `.zip` sticker packs offline in-browser.
   */
  async function extractZipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);

    // Locate End of Central Directory (PK\x05\x06) scanning backwards within 64KB + 22B
    const minOffset = Math.max(0, bytes.length - 65557);
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 0x05 &&
        bytes[i + 3] === 0x06
      ) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) {
      throw new Error('Invalid .wastickers / .zip archive (missing End of Central Directory)');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    if (cdOffset >= bytes.length) {
      throw new Error('Corrupted ZIP central directory offset');
    }

    const decoder = new TextDecoder('utf-8');
    const entries = [];
    let ptr = cdOffset;

    for (let n = 0; n < totalEntries && entries.length < MAX_ARCHIVE_ENTRIES && ptr + 46 <= bytes.length; n++) {
      const sig = view.getUint32(ptr, true);
      if (sig !== 0x02014b50) break;

      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const uncompSize = view.getUint32(ptr + 24, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);

      const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + nameLen);
      const fileName = decoder.decode(nameBytes);
      ptr += 46 + nameLen + extraLen + commentLen;

      if (!fileName || fileName.endsWith('/') || fileName.startsWith('__MACOSX/')) {
        continue;
      }

      const isTitleTxt = /(^|\/)title\.txt$/i.test(fileName);
      const isTray = /(^|\/)tray\.(png|webp|jpg)$/i.test(fileName);
      const ext = getExt(fileName);
      const isAllowedSticker = !isTray && (ALLOWED_IMAGE_EXTS.has(ext) || ALLOWED_VIDEO_EXTS.has(ext));
      if (!isTitleTxt && !isAllowedSticker) {
        continue;
      }

      if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        continue;
      }

      const lfhUncompSize = view.getUint32(localHeaderOffset + 22, true);
      const declaredSize = Math.max(uncompSize, lfhUncompSize);
      const maxAllowedSize = isTitleTxt ? MAX_TITLE_TXT_BYTES : MAX_SINGLE_STICKER_BYTES;

      if (declaredSize > maxAllowedSize || compSize > maxAllowedSize * 2) {
        if (isAllowedSticker) {
          entries.push({ fileName, method, compressed: null, maxAllowedSize, oversized: true });
        }
        continue;
      }

      const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const dataEnd = dataStart + compSize;
      if (dataEnd > bytes.length) continue;

      const compressed = bytes.subarray(dataStart, dataEnd);
      entries.push({ fileName, method, compressed, maxAllowedSize, oversized: false });
    }

    async function inflateBounded(compressed, maxBytes) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('This browser does not support DecompressionStream("deflate-raw") for compressed .wastickers');
      }
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([compressed]).stream().pipeThrough(ds);
      const reader = stream.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            total += value.byteLength;
            if (total > maxBytes) {
              await reader.cancel().catch(() => {});
              return null;
            }
            chunks.push(value);
          }
        }
      } finally {
        try { reader.releaseLock(); } catch {}
      }
      const out = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return out;
    }

    const output = [];
    let totalExtractedBytes = 0;
    for (const entry of entries) {
      if (entry.oversized) {
        output.push({ name: entry.fileName, bytes: null, oversized: true });
        continue;
      }
      let raw;
      if (entry.method === 0) {
        if (entry.compressed.byteLength > entry.maxAllowedSize) {
          output.push({ name: entry.fileName, bytes: null, oversized: true });
          continue;
        }
        raw = entry.compressed;
      } else if (entry.method === 8) {
        raw = await inflateBounded(entry.compressed, entry.maxAllowedSize);
        if (!raw) {
          output.push({ name: entry.fileName, bytes: null, oversized: true });
          continue;
        }
      } else {
        continue;
      }
      totalExtractedBytes += raw.byteLength;
      if (totalExtractedBytes > MAX_TOTAL_ARCHIVE_BYTES) {
        break;
      }
      output.push({ name: entry.fileName, bytes: raw, oversized: false });
    }
    return output;
  }

  class ExternalStickerImporter {
    constructor() {
      this._busy = false;
      this._abortController = null;
      this._initialized = false;
      this._refreshRetryTimer = null;
      this._refreshRetryCount = 0;
    }

    init() {
      if (this._initialized) return;
      this._initialized = true;
      this._bindUI();
      this.refreshUI();
      try {
        const onStoreEvent = () => {
          if (!this._busy) this.refreshUI();
        };
        window.addEventListener('nex:stickers-updated', onStoreEvent);
        window.addEventListener('nex:sticker-store-ready', onStoreEvent);
      } catch {}
    }

    _el(id) {
      return document.getElementById(id);
    }

    _bindUI() {
      const waZipInput = this._el('waStickerArchiveInput');
      const waZipBtn = this._el('waPickArchiveBtn');
      const waFolderInput = this._el('waStickerFolderInput');
      const waFolderBtn = this._el('waPickFolderBtn');
      const waDropZone = this._el('waStickerDropZone');

      const tgPackInput = this._el('tgStickerPackInput');
      const tgTokenInput = this._el('tgBotTokenInput');
      const tgToggleTokenBtn = this._el('tgToggleTokenVisibilityBtn');
      const tgImportBtn = this._el('tgImportPackBtn');
      const tgFolderInput = this._el('tgStickerFolderInput');
      const tgFolderBtn = this._el('tgPickFolderBtn');
      const cancelBtn = this._el('extStickerCancelBtn');
      const clearImportedBtn = this._el('extStickerClearBtn');
      const openMyStickersBtn = this._el('extStickerOpenStoreBtn');

      if (tgTokenInput) {
        try {
          const savedToken = localStorage.getItem(getUidKey()) || '';
          if (savedToken) tgTokenInput.value = savedToken;
        } catch {}
        tgTokenInput.addEventListener('change', () => {
          try {
            const val = tgTokenInput.value.trim();
            if (val) localStorage.setItem(getUidKey(), val);
            else localStorage.removeItem(getUidKey());
          } catch {}
        });
      }

      if (tgToggleTokenBtn && tgTokenInput) {
        tgToggleTokenBtn.addEventListener('click', () => {
          const isPw = tgTokenInput.type === 'password';
          tgTokenInput.type = isPw ? 'text' : 'password';
          tgToggleTokenBtn.innerHTML = isPw
            ? '<i class="fa-solid fa-eye-slash"></i>'
            : '<i class="fa-solid fa-eye"></i>';
        });
      }

      if (waZipBtn && waZipInput) {
        waZipBtn.addEventListener('click', () => waZipInput.click());
        waZipInput.addEventListener('change', async (e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) await this.importLocalFiles(files, 'whatsapp');
        });
      }

      if (waFolderBtn && waFolderInput) {
        waFolderBtn.addEventListener('click', () => waFolderInput.click());
        waFolderInput.addEventListener('change', async (e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) await this.importLocalFiles(files, 'whatsapp');
        });
      }

      if (waDropZone) {
        waDropZone.addEventListener('dragover', (e) => {
          e.preventDefault();
          waDropZone.classList.add('dragover');
        });
        waDropZone.addEventListener('dragleave', () => {
          waDropZone.classList.remove('dragover');
        });
        waDropZone.addEventListener('drop', async (e) => {
          e.preventDefault();
          waDropZone.classList.remove('dragover');
          const files = Array.from(e.dataTransfer?.files || []);
          if (files.length) await this.importLocalFiles(files, 'whatsapp');
        });
      }

      if (tgImportBtn) {
        tgImportBtn.addEventListener('click', async () => {
          const packUrlOrName = tgPackInput?.value?.trim() || '';
          const botToken = tgTokenInput?.value?.trim() || '';
          await this.importTelegramPack(packUrlOrName, botToken);
        });
      }

      if (tgPackInput) {
        tgPackInput.addEventListener('keydown', async (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const botToken = tgTokenInput?.value?.trim() || '';
            await this.importTelegramPack(tgPackInput.value.trim(), botToken);
          }
        });
      }

      if (tgFolderBtn && tgFolderInput) {
        tgFolderBtn.addEventListener('click', () => tgFolderInput.click());
        tgFolderInput.addEventListener('change', async (e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) await this.importLocalFiles(files, 'telegram');
        });
      }

      if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
          if (this._abortController) {
            this._abortController.abort();
          }
        });
      }

      if (clearImportedBtn) {
        clearImportedBtn.addEventListener('click', async () => {
          await this.clearImportedStickers();
        });
      }

      if (openMyStickersBtn) {
        openMyStickersBtn.addEventListener('click', () => {
          const settingsCloseBtn = document.getElementById('closeSettingsBtn');
          if (settingsCloseBtn) settingsCloseBtn.click();
          if (window.nexStickerStore?.openStoreModal) {
            window.nexStickerStore.openStoreModal('my_stickers');
          }
        });
      }
    }

    _setStatus(message, progressPct = null, tone = 'info', active = false) {
      const box = this._el('extStickerProgressCard');
      const label = this._el('extStickerStatusText');
      const fill = this._el('extStickerProgressFill');
      const pct = this._el('extStickerProgressPct');
      const cancelBtn = this._el('extStickerCancelBtn');

      if (box) {
        box.style.display = 'block';
        box.dataset.tone = tone;
      }
      if (label) label.textContent = message;
      if (fill && typeof progressPct === 'number') {
        const clamped = Math.max(0, Math.min(100, Math.round(progressPct)));
        fill.style.width = `${clamped}%`;
        if (pct) pct.textContent = `${clamped}%`;
      } else if (pct && progressPct === null) {
        pct.textContent = '';
      }
      if (cancelBtn) cancelBtn.style.display = active ? 'inline-flex' : 'none';
    }

    async importLocalFiles(files, source = 'whatsapp') {
      if (this._busy) {
        this._setStatus('Another sticker import is already running. Please wait or cancel it.', null, 'warn', true);
        return { imported: 0, skipped: 0 };
      }

      this._busy = true;
      this._abortController = new AbortController();
      const signal = this._abortController.signal;
      let imported = 0;
      let skipped = 0;

      try {
        const candidates = [];
        let detectedPackName = source === 'telegram' ? 'Telegram Export' : 'WhatsApp Pack';

        this._setStatus(`Scanning ${files.length} selected file(s)...`, 5, 'info', true);

        for (const file of files) {
          if (signal.aborted) break;
          const ext = getExt(file.name);
          if (ext === 'wastickers' || ext === 'zip') {
            this._setStatus(`Unpacking archive ${file.name}...`, 15, 'info', true);
            const buf = await file.arrayBuffer();
            const entries = await extractZipEntries(buf);
            let titleFromArchive = '';
            const titleEntry = entries.find((e) => !e.oversized && e.bytes && /(^|\/)title\.txt$/i.test(e.name));
            if (titleEntry) {
              try {
                titleFromArchive = new TextDecoder('utf-8').decode(titleEntry.bytes).trim();
              } catch {}
            }
            const archivePackName = titleFromArchive || baseName(file.name);
            for (const entry of entries) {
              if (entry.oversized || !entry.bytes) {
                skipped++;
                continue;
              }
              const eExt = getExt(entry.name);
              const isTray = /(^|\/)tray\.(png|webp|jpg)$/i.test(entry.name);
              if (isTray) continue;
              if (ALLOWED_IMAGE_EXTS.has(eExt) || ALLOWED_VIDEO_EXTS.has(eExt)) {
                candidates.push({
                  kind: 'bytes',
                  bytes: entry.bytes,
                  name: baseName(entry.name),
                  ext: eExt,
                  packName: archivePackName,
                });
              }
            }
          } else if (ALLOWED_IMAGE_EXTS.has(ext) || ALLOWED_VIDEO_EXTS.has(ext)) {
            const rel = file.webkitRelativePath || '';
            const folderPack = rel.includes('/') ? rel.split('/')[0] : detectedPackName;
            candidates.push({
              kind: 'file',
              file,
              name: baseName(file.name),
              ext,
              packName: folderPack,
            });
          } else {
            skipped++;
          }
        }

        if (!candidates.length) {
          this._setStatus(
            'No supported sticker files found (.wastickers, .zip, .webp, .png, .gif, .webm, .mp4).',
            0,
            'warn',
            false
          );
          return { imported: 0, skipped };
        }

        for (let i = 0; i < candidates.length; i++) {
          if (signal.aborted) break;
          const item = candidates[i];
          const pct = 20 + Math.round(((i + 1) / candidates.length) * 80);
          this._setStatus(
            `Importing ${source === 'telegram' ? 'Telegram' : 'WhatsApp'} sticker ${i + 1} of ${candidates.length}...`,
            pct,
            'info',
            true
          );

          try {
            const mimeType = MIME_BY_EXT[item.ext] || 'image/webp';
            const isVideoSticker = ALLOWED_VIDEO_EXTS.has(item.ext);
            const rawSize = item.kind === 'bytes' ? item.bytes.byteLength : item.file.size;
            if (rawSize > MAX_SINGLE_STICKER_BYTES) {
              skipped++;
              continue;
            }
            const dataUrl =
              item.kind === 'bytes'
                ? await bytesToDataUrl(item.bytes, mimeType)
                : await fileToDataUrl(item.file);

            if (!dataUrl || !dataUrl.startsWith('data:')) {
              skipped++;
              continue;
            }

            await saveToStickerStore({
              id: makeStickerId(source, item.packName, i, item.name),
              name: item.name,
              pack: 'my_stickers',
              source,
              packName: item.packName,
              dataUrl,
              isVideoSticker,
              mimeType,
              createdAt: Date.now() + i,
            });
            imported++;
          } catch {
            skipped++;
          }
        }

        if (signal.aborted) {
          this._setStatus(`Import cancelled. Saved ${imported} sticker(s) before stopping.`, 100, 'warn', false);
        } else {
          this._setStatus(
            `Imported ${imported} sticker(s) into My Stickers${skipped ? ` (${skipped} skipped)` : ''}.`,
            100,
            'success',
            false
          );
        }

        await this.refreshUI();
        if (window.nexStickerStore?.activePack === 'my_stickers') {
          window.nexStickerStore.renderPack('my_stickers');
        }
        return { imported, skipped };
      } catch (err) {
        this._setStatus(err?.message || 'Failed to import sticker files.', 0, 'error', false);
        return { imported, skipped };
      } finally {
        this._busy = false;
        this._abortController = null;
      }
    }

    async importTelegramPack(packUrlOrName, botTokenOverride = '') {
      if (this._busy) {
        this._setStatus('Another sticker import is already running. Please wait or cancel it.', null, 'warn', true);
        return { imported: 0, skipped: 0 };
      }

      const raw = String(packUrlOrName || '').trim();
      if (!raw) {
        this._setStatus('Paste a Telegram pack link (e.g. https://t.me/addstickers/Animals) or pack short name.', 0, 'warn', false);
        return { imported: 0, skipped: 0 };
      }

      if (botTokenOverride) {
        try {
          localStorage.setItem(getUidKey(), botTokenOverride);
        } catch {}
      }

      const headers = await getAuthHeaders();
      const effectiveToken = botTokenOverride || (() => {
        try {
          return localStorage.getItem(getUidKey()) || '';
        } catch {
          return '';
        }
      })();
      if (effectiveToken) {
        headers['x-telegram-bot-token'] = effectiveToken;
      }

      this._busy = true;
      this._abortController = new AbortController();
      const signal = this._abortController.signal;
      let imported = 0;
      let skipped = 0;

      try {
        this._setStatus('Fetching Telegram sticker pack manifest...', 10, 'info', true);

        const metaRes = await fetch(`/api/telegram-stickers?set=${encodeURIComponent(raw)}`, {
          headers,
          signal,
        });
        const meta = await metaRes.json().catch(() => null);

        if (!metaRes.ok || !meta?.ok) {
          const hint = meta?.needsBotToken
            ? ' Enter a free @BotFather token above (stored locally in your browser) or export the pack to a folder and use "Import Telegram Folder".'
            : '';
          throw new Error((meta?.error || `Telegram lookup failed (${metaRes.status})`) + hint);
        }

        const stickers = Array.isArray(meta.stickers) ? meta.stickers : [];
        if (!stickers.length) {
          throw new Error(`No downloadable stickers were found in "${meta.title || meta.name}".`);
        }

        const packTitle = meta.title || meta.name || 'Telegram Pack';
        let completed = 0;

        for (let offset = 0; offset < stickers.length; offset += TELEGRAM_CONCURRENCY) {
          if (signal.aborted) break;
          const batch = stickers.slice(offset, offset + TELEGRAM_CONCURRENCY);

          await Promise.all(
            batch.map(async (item) => {
              if (signal.aborted) return;
              try {
                const targetFileId = item.fetch_file_id || item.file_id;
                const fileRes = await fetch(
                  `/api/telegram-stickers?fileId=${encodeURIComponent(targetFileId)}`,
                  { headers, signal }
                );
                const fileData = await fileRes.json().catch(() => null);
                if (!fileRes.ok || !fileData?.ok || !fileData?.dataUrl) {
                  skipped++;
                  return;
                }

                await saveToStickerStore({
                  id: makeStickerId('telegram', meta.name || packTitle, item.index, item.emoji || 'sticker'),
                  name: item.emoji ? `${packTitle} ${item.emoji}` : `${packTitle} #${item.index + 1}`,
                  pack: 'my_stickers',
                  source: 'telegram',
                  packName: packTitle,
                  emoji: item.emoji || '',
                  dataUrl: fileData.dataUrl,
                  isVideoSticker: Boolean(fileData.isVideoSticker),
                  mimeType: fileData.mimeType || 'image/webp',
                  createdAt: Date.now() + item.index,
                });
                imported++;
              } catch {
                if (!signal.aborted) skipped++;
              } finally {
                completed++;
                const pct = 15 + Math.round((completed / stickers.length) * 85);
                this._setStatus(
                  `Downloading "${packTitle}" (${completed}/${stickers.length})...`,
                  pct,
                  'info',
                  true
                );
              }
            })
          );
        }

        if (signal.aborted) {
          this._setStatus(`Cancelled Telegram import. Saved ${imported} sticker(s).`, 100, 'warn', false);
        } else {
          this._setStatus(
            `Imported ${imported} sticker(s) from "${packTitle}" into My Stickers${skipped ? ` (${skipped} skipped)` : ''}.`,
            100,
            'success',
            false
          );
        }

        await this.refreshUI();
        if (window.nexStickerStore?.activePack === 'my_stickers') {
          window.nexStickerStore.renderPack('my_stickers');
        }
        return { imported, skipped, packTitle };
      } catch (err) {
        if (err?.name === 'AbortError') {
          this._setStatus('Telegram import cancelled.', 0, 'warn', false);
        } else {
          this._setStatus(err?.message || 'Telegram sticker import failed.', 0, 'error', false);
        }
        return { imported, skipped };
      } finally {
        this._busy = false;
        this._abortController = null;
      }
    }

    async clearImportedStickers() {
      const store = window.nexStickerStore;
      if (!store?.getCustomStickers || !store?.deleteCustomSticker) return;
      const all = await store.getCustomStickers();
      const imported = all.filter((s) => s.source === 'whatsapp' || s.source === 'telegram');
      if (!imported.length) return;
      for (const s of imported) {
        await store.deleteCustomSticker(s.id);
      }
      this._setStatus(`Removed ${imported.length} imported sticker(s).`, 100, 'info', false);
      await this.refreshUI();
      if (store.activePack === 'my_stickers') {
        store.renderPack('my_stickers');
      }
    }

    async refreshUI() {
      const store = window.nexStickerStore;
      const grid = this._el('extStickerLibraryGrid');
      const countEl = this._el('extStickerCountBadge');
      const clearBtn = this._el('extStickerClearBtn');
      if (!store?.getCustomStickers) {
        if (!this._refreshRetryTimer && this._refreshRetryCount < 20) {
          this._refreshRetryCount++;
          this._refreshRetryTimer = setTimeout(() => {
            this._refreshRetryTimer = null;
            this.refreshUI();
          }, 250);
        }
        return;
      }
      if (this._refreshRetryTimer) {
        clearTimeout(this._refreshRetryTimer);
        this._refreshRetryTimer = null;
      }
      this._refreshRetryCount = 0;

      let custom = [];
      try {
        custom = await store.getCustomStickers();
      } catch {
        return;
      }

      const imported = custom
        .filter((s) => s.source === 'whatsapp' || s.source === 'telegram')
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      const waCount = imported.filter((s) => s.source === 'whatsapp').length;
      const tgCount = imported.filter((s) => s.source === 'telegram').length;

      if (countEl) {
        countEl.textContent = imported.length
          ? `${imported.length} imported (WA: ${waCount} • TG: ${tgCount})`
          : '0 imported';
      }
      if (clearBtn) {
        clearBtn.style.display = imported.length ? 'inline-flex' : 'none';
      }
      if (!grid) return;

      if (!imported.length) {
        grid.innerHTML =
          '<div class="ext-sticker-empty"><i class="fa-regular fa-face-smile"></i> No WhatsApp or Telegram stickers imported yet.</div>';
        return;
      }

      const preview = imported.slice(0, 36);
      grid.innerHTML = preview
        .map((s) => {
          const isVid = Boolean(s.isVideoSticker || String(s.dataUrl || '').startsWith('data:video/'));
          const mediaHtml = isVid
            ? `<video src="${escapeHtml(s.dataUrl)}" muted loop autoplay playsinline></video>`
            : `<img src="${escapeHtml(s.dataUrl)}" alt="${escapeHtml(s.name || 'Sticker')}" loading="lazy" />`;
          const badge = s.source === 'whatsapp' ? 'WA' : 'TG';
          const badgeClass = s.source === 'whatsapp' ? 'wa' : 'tg';
          return `
            <div class="ext-sticker-thumb" title="${escapeHtml((s.packName || '') + ' • ' + (s.name || ''))}">
              ${mediaHtml}
              <span class="ext-sticker-src ${badgeClass}">${badge}</span>
              <button type="button" class="ext-sticker-del" data-del-id="${escapeHtml(s.id)}" title="Delete sticker">&times;</button>
            </div>
          `;
        })
        .join('');

      grid.querySelectorAll('.ext-sticker-del').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const id = btn.dataset.delId;
          if (id && window.nexStickerStore?.deleteCustomSticker) {
            await window.nexStickerStore.deleteCustomSticker(id);
            await this.refreshUI();
            if (window.nexStickerStore.activePack === 'my_stickers') {
              window.nexStickerStore.renderPack('my_stickers');
            }
          }
        });
      });
    }
  }

  window.nexExternalStickerImporter = new ExternalStickerImporter();

  const boot = () => window.nexExternalStickerImporter?.init();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
