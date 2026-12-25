/**
 * NEXCHAT Local-First Scheduled Messages Engine (src/js/nex-local-scheduler.js)
 * -----------------------------------------------------------------------------
 * Option A architecture: scheduled messages live strictly on the sender's device
 * (IndexedDB with localStorage fallback). ZERO bytes are uploaded to the relay
 * server until `sendAt` arrives — preventing conflict with the 168h (7-day)
 * temporary server relay deletion clock even for messages scheduled 1+ months out.
 *
 * When `sendAt` fires:
 * - Dispatches through normal direct/group send pipeline (starting the 168h relay TTL).
 * - If offline/closed at `sendAt`, queues safely and fires immediately on next online/focus.
 * - Android Capacitor builds can register a native WorkManager/AlarmManager hook via
 *   `NexLocalScheduler.registerNativeAlarmHook(fn)`.
 */
(function (global) {
  'use strict';
  if (global.__nexLocalSchedulerLoaded && global.NexLocalScheduler) {
    return;
  }
  global.__nexLocalSchedulerLoaded = true;

  const DB_NAME = 'NEXCHATLocalSchedulerDB';
  const DB_VERSION = 1;
  const STORE_NAME = 'scheduled_messages';
  const LS_KEY = 'nex_scheduled_messages_v1';
  const CHECK_INTERVAL_MS = 15000;

  let _dbPromise = null;
  let _items = [];
  let _timer = null;
  let _flushing = false;
  let _nativeAlarmHook = null;
  let _modalEl = null;

  function openDb() {
    if (_dbPromise) return _dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    _dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return _dbPromise;
  }

  function loadFallbackLs() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveFallbackLs(items) {
    try {
      const compact = items.slice(0, 200).map((it) => ({
        id: it.id,
        chatId: it.chatId,
        chatName: it.chatName || '',
        chatType: it.chatType || 'direct',
        text: it.text || '',
        sendAt: it.sendAt,
        createdAt: it.createdAt,
        status: it.status || 'pending'
      }));
      localStorage.setItem(LS_KEY, JSON.stringify(compact));
    } catch (_) {}
  }

  async function persistItem(item) {
    const db = await openDb();
    if (db) {
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(item);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch (_) {}
    }
    saveFallbackLs(_items);
  }

  async function removeItem(id) {
    const db = await openDb();
    if (db) {
      try {
        await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      } catch (_) {}
    }
    saveFallbackLs(_items);
  }

  async function loadAll() {
    const db = await openDb();
    if (db) {
      try {
        const rows = await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve([]);
        });
        if (rows.length > 0) {
          _items = rows.sort((a, b) => (a.sendAt || 0) - (b.sendAt || 0));
          return _items;
        }
      } catch (_) {}
    }
    _items = loadFallbackLs().sort((a, b) => (a.sendAt || 0) - (b.sendAt || 0));
    return _items;
  }

  function formatCountdown(sendAtMs) {
    const diff = Number(sendAtMs || 0) - Date.now();
    if (diff <= 0) return 'Sending when online...';
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `In ${Math.max(1, mins)}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `In ${hrs}h ${mins % 60}m`;
    const days = Math.floor(hrs / 24);
    return `In ${days}d ${hrs % 24}h`;
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function dispatchScheduledItem(item) {
    if (!item || !item.chatId) return false;
    const isGroup = item.chatType === 'group';
    if (isGroup && typeof global.sendGroupMessage === 'function') {
      await global.sendGroupMessage(item.chatId, item.text || '', item.attachment || null);
      return true;
    }
    if (typeof global.dispatchScheduledDirectMessage === 'function') {
      return await global.dispatchScheduledDirectMessage(item);
    }
    // Fallback: route cleanly via active Firestore send helper if exposed
    if (typeof global.db === 'object' && global.db && typeof global.addDoc === 'function' && typeof global.collection === 'function') {
      const uid = global.auth?.currentUser?.uid || global.myUID;
      if (!uid) return false;
      const ttlMs = Number(global.NEX_EPHEMERAL_GATEWAY_TTL_MS || (7 * 86400000));
      await global.addDoc(global.collection(global.db, 'messages'), {
        from: uid,
        to: item.chatId,
        senderId: uid,
        text: item.text || '',
        attachment: item.attachment || null,
        time: typeof global.serverTimestamp === 'function' ? global.serverTimestamp() : new Date(),
        gatewayExpiresAtMs: Date.now() + ttlMs,
        ephemeralRelay: true,
        read: false,
        status: 'sent',
        type: item.attachment ? 'media' : 'text',
        clientMsgId: `sched_${item.id}`
      });
      return true;
    }
    return false;
  }

  async function checkDueMessages() {
    if (_flushing || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    _flushing = true;
    try {
      const now = Date.now();
      const due = _items.filter((it) => it && it.status === 'pending' && Number(it.sendAt) <= now);
      for (const item of due) {
        try {
          const ok = await dispatchScheduledItem(item);
          if (ok) {
            _items = _items.filter((x) => x.id !== item.id);
            await removeItem(item.id);
            global.showNotif?.(`Scheduled message sent to ${item.chatName || 'chat'}`, 'success', 2600);
            refreshModalIfOpen();
          }
        } catch (err) {
          console.warn('[SCHEDULER] Dispatch deferred:', err?.message || err);
        }
      }
    } finally {
      _flushing = false;
    }
  }

  async function schedule({ chatId, chatName = '', chatType = 'direct', text = '', attachment = null, sendAt }) {
    const targetTime = typeof sendAt === 'number' ? sendAt : Date.parse(String(sendAt || ''));
    if (!chatId) throw new Error('Select a chat before scheduling a message.');
    if (!Number.isFinite(targetTime) || targetTime <= Date.now() + 10000) {
      throw new Error('Pick a future time at least 1 minute from now.');
    }
    if (!String(text || '').trim() && !attachment) {
      throw new Error('Enter a message to schedule.');
    }
    const item = {
      id: `sch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      chatId: String(chatId),
      chatName: String(chatName || chatId).slice(0, 80),
      chatType: chatType === 'group' ? 'group' : 'direct',
      text: String(text || '').slice(0, 10000),
      attachment: attachment || null,
      sendAt: Math.round(targetTime),
      createdAt: Date.now(),
      status: 'pending'
    };
    _items.push(item);
    _items.sort((a, b) => a.sendAt - b.sendAt);
    await persistItem(item);
    if (typeof _nativeAlarmHook === 'function') {
      try { _nativeAlarmHook(item); } catch (_) {}
    }
    refreshModalIfOpen();
    global.showNotif?.(`Scheduled locally (${formatCountdown(item.sendAt)}). Never uploaded until send time.`, 'success', 3200);
    return item;
  }

  async function cancel(id) {
    _items = _items.filter((x) => x.id !== id);
    await removeItem(id);
    refreshModalIfOpen();
  }

  async function sendNow(id) {
    const item = _items.find((x) => x.id === id);
    if (!item) return false;
    item.sendAt = Date.now() - 1000;
    await checkDueMessages();
    return true;
  }

  function list(chatId = null) {
    return chatId ? _items.filter((x) => x.chatId === String(chatId)) : [..._items];
  }

  function ensureModal() {
    if (_modalEl && document.body.contains(_modalEl)) return _modalEl;
    const modal = document.createElement('div');
    modal.id = 'nexLocalSchedulerModal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:98000;display:none;align-items:center;justify-content:center;background:rgba(4,7,10,0.78);backdrop-filter:blur(8px);padding:16px;';
    modal.innerHTML = `
      <div style="width:min(440px,100%);max-height:85dvh;display:flex;flex-direction:column;background:#0f1614;border:1px solid rgba(0,240,118,0.22);border-radius:16px;color:#f8fafc;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,0.65);">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div>
            <div style="font-weight:700;font-size:15px;">Scheduled Messages</div>
            <div style="font-size:11px;color:#7fe1af;">Stored on this device only — uploaded at send time</div>
          </div>
          <button type="button" id="nexSchedCloseBtn" style="background:transparent;border:0;color:#94a3b8;font-size:20px;cursor:pointer;padding:4px 8px;">&times;</button>
        </div>
        <div style="padding:14px 16px;display:flex;flex-direction:column;gap:10px;border-bottom:1px solid rgba(255,255,255,0.06);">
          <textarea id="nexSchedTextInput" rows="2" placeholder="Message text to send later..." style="width:100%;box-sizing:border-box;background:#0a0f0d;border:1px solid rgba(255,255,255,0.12);border-radius:10px;color:#f8fafc;padding:9px 11px;font-size:13px;resize:none;"></textarea>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input id="nexSchedDateTimeInput" type="datetime-local" style="flex:1;min-width:190px;background:#0a0f0d;border:1px solid rgba(255,255,255,0.12);border-radius:10px;color:#f8fafc;padding:8px 10px;font-size:12.5px;" />
            <button type="button" id="nexSchedSaveBtn" style="padding:8px 14px;border-radius:10px;border:0;background:#00f076;color:#031209;font-weight:700;font-size:12.5px;cursor:pointer;">Schedule</button>
          </div>
          <div id="nexSchedError" style="font-size:11.5px;color:#f87171;display:none;"></div>
        </div>
        <div id="nexSchedListBody" style="padding:12px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;min-height:100px;"></div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#nexSchedCloseBtn')?.addEventListener('click', () => { modal.style.display = 'none'; });
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
    modal.querySelector('#nexSchedSaveBtn')?.addEventListener('click', async () => {
      const errEl = modal.querySelector('#nexSchedError');
      const textEl = modal.querySelector('#nexSchedTextInput');
      const dtEl = modal.querySelector('#nexSchedDateTimeInput');
      errEl.style.display = 'none';
      try {
        const cid = global.currentChatUser || global.currentChatUserId;
        const cname = document.getElementById('activeChatName')?.textContent?.trim() || cid;
        const ctype = global.currentChatType || 'direct';
        await schedule({ chatId: cid, chatName: cname, chatType: ctype, text: textEl.value, sendAt: dtEl.value });
        textEl.value = '';
      } catch (err) {
        errEl.textContent = err.message || 'Could not schedule message';
        errEl.style.display = 'block';
      }
    });
    _modalEl = modal;
    return modal;
  }

  function refreshModalIfOpen() {
    if (!_modalEl || _modalEl.style.display === 'none') return;
    const body = _modalEl.querySelector('#nexSchedListBody');
    if (!body) return;
    if (!_items.length) {
      body.innerHTML = '<div style="text-align:center;color:#64748b;font-size:12.5px;padding:18px 8px;">No scheduled messages on this device.</div>';
      return;
    }
    body.innerHTML = _items.map((it) => `
      <div style="background:#0a0f0d;border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="font-size:12px;font-weight:700;color:#e2e8f0;">${escapeHtml(it.chatName || it.chatId)}</span>
          <span style="font-size:11px;color:#7fe1af;">${escapeHtml(formatCountdown(it.sendAt))}</span>
        </div>
        <div style="font-size:12.5px;color:#cbd5e1;word-break:break-word;">${escapeHtml(it.text || '[Attachment]')}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#64748b;">
          <span>${new Date(it.sendAt).toLocaleString()}</span>
          <span style="display:flex;gap:8px;">
            <button type="button" data-sched-send="${escapeHtml(it.id)}" style="background:rgba(0,240,118,0.12);border:1px solid rgba(0,240,118,0.28);color:#7fe1af;border-radius:6px;padding:3px 8px;font-size:10.5px;cursor:pointer;">Send now</button>
            <button type="button" data-sched-del="${escapeHtml(it.id)}" style="background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.28);color:#fca5a5;border-radius:6px;padding:3px 8px;font-size:10.5px;cursor:pointer;">Cancel</button>
          </span>
        </div>
      </div>
    `).join('');
    body.querySelectorAll('[data-sched-send]').forEach((btn) => {
      btn.addEventListener('click', () => sendNow(btn.getAttribute('data-sched-send')));
    });
    body.querySelectorAll('[data-sched-del]').forEach((btn) => {
      btn.addEventListener('click', () => cancel(btn.getAttribute('data-sched-del')));
    });
  }

  function openManager() {
    const modal = ensureModal();
    const dtEl = modal.querySelector('#nexSchedDateTimeInput');
    if (dtEl && !dtEl.value) {
      const def = new Date(Date.now() + 60 * 60 * 1000);
      const pad = (n) => String(n).padStart(2, '0');
      dtEl.value = `${def.getFullYear()}-${pad(def.getMonth() + 1)}-${pad(def.getDate())}T${pad(def.getHours())}:${pad(def.getMinutes())}`;
    }
    modal.style.display = 'flex';
    refreshModalIfOpen();
  }

  let _started = false;
  let _listenersBound = false;

  function start() {
    if (_started && _timer) return;
    _started = true;
    loadAll().then(() => checkDueMessages());
    if (global.__nexLocalSchedulerTimer) {
      clearInterval(global.__nexLocalSchedulerTimer);
      global.__nexLocalSchedulerTimer = null;
    }
    if (_timer) clearInterval(_timer);
    _timer = setInterval(checkDueMessages, CHECK_INTERVAL_MS);
    global.__nexLocalSchedulerTimer = _timer;
    if (typeof window !== 'undefined' && !_listenersBound) {
      _listenersBound = true;
      window.addEventListener('online', checkDueMessages);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) checkDueMessages();
      });
    }
  }

  const api = {
    schedule,
    list,
    cancel,
    sendNow,
    checkDueMessages,
    openManager,
    formatCountdown,
    registerNativeAlarmHook: (fn) => { _nativeAlarmHook = typeof fn === 'function' ? fn : null; }
  };

  global.NexLocalScheduler = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
      start();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
