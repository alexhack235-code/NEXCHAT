/**
 * =============================================================================
 * NEXCHAT - BEATBOX LOOP CHAIN ("Pass The Beat")
 * Module: src/js/beatbox-chain-engine.js
 * Global API: window.NexBeatChain
 * =============================================================================
 * Collaborative 4-second audio loop builder:
 * 1. openStartModal(): Record a 4s Beat Seed or pick 1 of 4 procedural Web Audio
 *    drum loops (+ optional live vocal layer on top) with circular Canvas ring.
 * 2. addLayerModal(chainId): Seamless loop playback of existing layers while
 *    recording the next collaborator's 4s layer, client-side OfflineAudioContext
 *    mixing into a single WAV Blob, uploadAnyMedia + Firestore beat_chains sync.
 * 3. renderBubble(chainData): Reactive collab card with contributor badges,
 *    round progress (e.g. 2 / 4 Layers), interactive Canvas waveform player,
 *    "+ Add Your 4s Layer" action, and "Collab Complete" (+40 XP) celebration.
 * =============================================================================
 */

(function (global) {
  'use strict';

  const LOOP_DURATION_SEC = 4.0;
  const LOOP_DURATION_MS = 4000;
  const MIX_SAMPLE_RATE = 24000;
  const TARGET_SAMPLES = Math.round(MIX_SAMPLE_RATE * LOOP_DURATION_SEC);
  const WAVEFORM_BARS = 44;
  const BPM = 120;
  const STEP_SEC = 0.125; // 32 sixteenth-note steps in 4.0s at 120 BPM
  const DEFAULT_MAX_LAYERS = 4;
  const COMPLETION_XP = 40;
  const FIRESTORE_COLLECTION = 'beat_chains';
  const CACHE_STORAGE_KEY = 'nex_beat_chains_cache_v1';
  const XP_AWARDED_STORAGE_KEY = 'nex_beat_chain_xp_v1';

  const DRUM_PRESETS = [
    {
      id: 'boombap',
      name: 'Boom-Bap 90s',
      tag: '120 BPM • Classic',
      icon: 'fa-drum',
      color: '#f59e0b'
    },
    {
      id: 'trap808',
      name: 'Cyber Trap 808',
      tag: '120 BPM • Sub 808',
      icon: 'fa-bolt',
      color: '#a855f7'
    },
    {
      id: 'afrobounce',
      name: 'Afro-Bounce',
      tag: '120 BPM • Perc',
      icon: 'fa-fire',
      color: '#00ff66'
    },
    {
      id: 'synthfunk',
      name: 'Neon Synthwave',
      tag: '120 BPM • Bass',
      icon: 'fa-wave-square',
      color: '#00f2ff'
    }
  ];

  // ===========================================================================
  // UTILITIES & IDENTITY
  // ===========================================================================
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildFallbackAvatar(name) {
    if (typeof global.getNeutralInitialsAvatar === 'function') {
      return global.getNeutralInitialsAvatar(name || 'User');
    }
    const clean = String(name || 'U').replace(/^@/, '').trim();
    const ch = (clean.charAt(0) || 'U').toUpperCase();
    return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="100%" height="100%" rx="48" fill="%231e293b"/><text x="50%" y="54%" font-family="system-ui,sans-serif" font-size="40" font-weight="700" fill="%2300ff66" text-anchor="middle" dominant-baseline="central">${encodeURIComponent(ch)}</text></svg>`;
  }

  function sanitizeAvatar(url, name) {
    const trimmed = typeof url === 'string' ? url.trim() : '';
    const isValid = trimmed &&
      !trimmed.startsWith('blob:') &&
      !trimmed.endsWith('logo.jpg') &&
      (/^https?:\/\//i.test(trimmed) || /^data:image\//i.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('./'));
    return isValid ? trimmed : buildFallbackAvatar(name);
  }

  function getIdentity() {
    let storedUser = null;
    try {
      const raw = localStorage.getItem('nexchat_user');
      if (raw) storedUser = JSON.parse(raw);
    } catch (_) {}

    const secondaryUid = (global.isSecondaryProjectConfigured && global.secondaryDb && global.secondaryDb !== global.db)
      ? global.secondaryAuth?.currentUser?.uid
      : null;
    if (global.isSecondaryProjectConfigured && !secondaryUid) {
      global.ensureSecondaryAuth?.().catch?.(() => {});
    }
    const uid =
      secondaryUid ||
      global.myUID ||
      global.auth?.currentUser?.uid ||
      global.firebaseAuth?.currentUser?.uid ||
      storedUser?.uid ||
      localStorage.getItem('myUID') ||
      'u_local';

    const name =
      global.myUsername ||
      global.currentUserName ||
      global.auth?.currentUser?.displayName ||
      storedUser?.username ||
      storedUser?.displayName ||
      'Operative';

    const avatar = sanitizeAvatar(
      global.myProfilePic || global.auth?.currentUser?.photoURL || storedUser?.photoURL || '',
      name
    );

    return { uid: String(uid), name: String(name), avatar };
  }

  function getActiveChatContext() {
    const chatId =
      global.currentChatUser ||
      global.currentGroupId ||
      global.currentChatUserId ||
      global.NexGroupChatSuite?.currentGroupId ||
      'beat_lobby';
    const chatType = global.currentChatType || (global.currentGroupId ? 'group' : 'direct');
    return { chatId: String(chatId), chatType: String(chatType) };
  }

  function pickNextTurn(chatId, contributorUids) {
    const used = new Set((contributorUids || []).map(String));
    const grp = global._currentGroupData;
    if (grp && (!chatId || global._currentGroupId === chatId || global.currentChatUser === chatId)) {
      const members = Array.isArray(grp.members) ? grp.members : [];
      const memberDetails = grp.memberDetails || grp.membersMap || {};
      for (let i = 0; i < members.length; i++) {
        const entry = members[i];
        const mUid = typeof entry === 'string' ? entry : (entry?.uid || entry?.id);
        if (mUid && !used.has(String(mUid))) {
          const detail = memberDetails[mUid] || (typeof entry === 'object' ? entry : null);
          const mName = detail?.username || detail?.displayName || detail?.name || `Member`;
          return { uid: String(mUid), name: String(mName) };
        }
      }
      // Round-robin wrap if all group members already recorded
      if (members.length > 0) {
        const idx = used.size % members.length;
        const entry = members[idx];
        const mUid = typeof entry === 'string' ? entry : (entry?.uid || entry?.id);
        if (mUid) {
          const detail = memberDetails[mUid] || (typeof entry === 'object' ? entry : null);
          return { uid: String(mUid), name: String(detail?.username || detail?.name || 'Member') };
        }
      }
    }
    return { uid: null, name: 'Open Floor' };
  }

  function notify(message, type = 'info', duration = 2600) {
    if (typeof global.showNotif === 'function') {
      global.showNotif(message, type, duration);
      return;
    }
    try {
      const existing = document.getElementById('nexBeatChainToast');
      if (existing) existing.remove();
      const toast = document.createElement('div');
      toast.id = 'nexBeatChainToast';
      toast.className = `nex-bc-toast is-${type}`;
      toast.textContent = message;
      document.body.appendChild(toast);
      setTimeout(() => {
        if (toast.parentNode) toast.remove();
      }, duration);
    } catch (_) {}
  }

  function formatSec(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  // ===========================================================================
  // WEB AUDIO ENGINE: PROCEDURAL DRUM SYNTHESIS, DECODING, MIXING & WAV
  // ===========================================================================
  function createNoiseBuffer(ctx, durationSec = 0.5) {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function trigKick(ctx, dest, t, startHz = 135, endHz = 44, dur = 0.24, vol = 0.88) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t + dur * 0.65);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function trigSnare(ctx, dest, noiseBuf, t, toneHz = 185, filterHz = 1400, dur = 0.16, vol = 0.58) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(filterHz, t);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(vol, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(dest);
    src.start(t);
    src.stop(t + dur + 0.01);

    const osc = ctx.createOscillator();
    const tGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(toneHz, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.08);
    tGain.gain.setValueAtTime(vol * 0.72, t);
    tGain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(tGain);
    tGain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  function trigClap(ctx, dest, noiseBuf, t, vol = 0.6) {
    const offsets = [0, 0.011, 0.022];
    for (let i = 0; i < offsets.length; i++) {
      const start = t + offsets[i];
      const isTail = i === offsets.length - 1;
      const d = isTail ? 0.16 : 0.025;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, start);
      bp.Q.setValueAtTime(1.4, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(isTail ? vol : vol * 0.7, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + d);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      src.start(start);
      src.stop(start + d + 0.01);
    }
  }

  function trigHat(ctx, dest, noiseBuf, t, dur = 0.045, hpHz = 6800, vol = 0.25) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(hpHz, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(dest);
    src.start(t);
    src.stop(t + dur + 0.01);
  }

  function trigPerc(ctx, dest, t, freq = 640, dur = 0.075, vol = 0.34) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.65, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  function trigBass(ctx, dest, t, freq = 65.41, dur = 0.22, vol = 0.35) {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, t);
    lp.frequency.exponentialRampToValueAtTime(140, t + dur);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function base64ToArrayBuffer(dataUrl) {
    const parts = String(dataUrl).split(',');
    const b64 = parts[1] || '';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
      reader.readAsDataURL(blob);
    });
  }

  // ===========================================================================
  // MAIN ENGINE CLASS
  // ===========================================================================
  class NexBeatChainEngine {
    constructor() {
      this.audioCtx = null;
      this.presetBufferCache = new Map();
      this.decodedBufferCache = new Map();
      this.chainsCache = this.loadCache();
      this.awardedXpSet = this.loadAwardedXpSet();
      this.activePlayback = null; // { chainId, source, audioEl, gainNode, analyser, freqData, startedAt, offsetSec, loop, rafId, onTick, onStop }
      this.activeModalCleanup = null;
      this.init();
    }

    init() {
      this.injectStyles();
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.injectHubAction());
      } else {
        this.injectHubAction();
      }
      global.addEventListener('nexchat:beat_chain_updated', (e) => {
        const data = e?.detail;
        if (data?.chainId) {
          this.chainsCache[data.chainId] = data;
          this.saveCache();
        }
      });
    }

    getAudioContext() {
      if (!this.audioCtx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (AudioCtx) {
          this.audioCtx = new AudioCtx();
        }
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }

    loadCache() {
      try {
        const raw = localStorage.getItem(CACHE_STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch (_) {
        return {};
      }
    }

    saveCache() {
      try {
        const keys = Object.keys(this.chainsCache);
        if (keys.length > 24) {
          // Prune oldest entries to respect localStorage quota
          keys.sort((a, b) => (this.chainsCache[a]?.updatedAt || 0) - (this.chainsCache[b]?.updatedAt || 0));
          for (let i = 0; i < keys.length - 24; i++) {
            delete this.chainsCache[keys[i]];
          }
        }
        localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(this.chainsCache));
      } catch (_) {}
    }

    loadAwardedXpSet() {
      try {
        const raw = localStorage.getItem(XP_AWARDED_STORAGE_KEY);
        return new Set(raw ? JSON.parse(raw) : []);
      } catch (_) {
        return new Set();
      }
    }

    saveAwardedXpSet() {
      try {
        localStorage.setItem(XP_AWARDED_STORAGE_KEY, JSON.stringify(Array.from(this.awardedXpSet)));
      } catch (_) {}
    }

    // -------------------------------------------------------------------------
    // PROCEDURAL DRUM LOOP GENERATOR (4 Built-in 4.0s Web Audio Loops)
    // -------------------------------------------------------------------------
    async synthesizeDrumLoopBuffer(presetId) {
      if (this.presetBufferCache.has(presetId)) {
        return this.presetBufferCache.get(presetId);
      }
      const OfflineCtx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
      if (!OfflineCtx) throw new Error('OfflineAudioContext unavailable');

      const offCtx = new OfflineCtx(1, TARGET_SAMPLES, MIX_SAMPLE_RATE);
      const comp = offCtx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.14;
      comp.connect(offCtx.destination);

      const noiseBuf = createNoiseBuffer(offCtx, 0.5);

      for (let step = 0; step < 32; step++) {
        const t = step * STEP_SEC;
        const barStep = step % 16;

        if (presetId === 'boombap') {
          const swing = (step % 2 === 1) ? 0.014 : 0;
          if (barStep === 0 || barStep === 3 || barStep === 7 || barStep === 10 || (step === 30)) {
            trigKick(offCtx, comp, t + swing, 138, 46, 0.22, 0.9);
          }
          if (barStep === 4 || barStep === 12) {
            trigSnare(offCtx, comp, noiseBuf, t, 190, 1200, 0.16, 0.62);
          }
          if (step % 2 === 0) {
            trigHat(offCtx, comp, noiseBuf, t + swing, step % 4 === 2 ? 0.075 : 0.04, 6500, step % 4 === 0 ? 0.25 : 0.16);
          }
        } else if (presetId === 'trap808') {
          if (barStep === 0 || barStep === 6 || barStep === 10 || (step === 28)) {
            trigKick(offCtx, comp, t, 108, 37, 0.36, 0.94);
          }
          if (barStep === 4 || barStep === 12) {
            trigClap(offCtx, comp, noiseBuf, t, 0.65);
          }
          // Trap rolling hi-hats
          trigHat(offCtx, comp, noiseBuf, t, 0.036, 7600, barStep % 2 === 0 ? 0.24 : 0.14);
          if (barStep === 11 || barStep === 14 || barStep === 15) {
            trigHat(offCtx, comp, noiseBuf, t + STEP_SEC * 0.5, 0.028, 8200, 0.18);
          }
        } else if (presetId === 'afrobounce') {
          if (barStep === 0 || barStep === 3 || barStep === 6 || barStep === 10 || barStep === 13) {
            trigKick(offCtx, comp, t, 128, 48, 0.2, 0.86);
          }
          if (barStep === 3 || barStep === 7 || barStep === 11 || barStep === 14) {
            trigPerc(offCtx, comp, t, barStep % 2 === 1 ? 740 : 560, 0.075, 0.36);
          }
          if (barStep === 4 || barStep === 12) {
            trigSnare(offCtx, comp, noiseBuf, t, 210, 1800, 0.12, 0.44);
          }
          trigHat(offCtx, comp, noiseBuf, t, 0.04, 5200, barStep % 2 === 1 ? 0.22 : 0.1);
        } else {
          // synthfunk (Neon Synthwave)
          if (barStep % 4 === 0) {
            trigKick(offCtx, comp, t, 145, 48, 0.22, 0.88);
          }
          if (barStep === 4 || barStep === 12) {
            trigSnare(offCtx, comp, noiseBuf, t, 175, 1100, 0.24, 0.58);
          }
          if (barStep % 2 === 1) {
            trigHat(offCtx, comp, noiseBuf, t, 0.06, 7200, 0.2);
          }
          const bassNotes = [65.41, 65.41, 77.78, 87.31, 98.0, 87.31, 77.78, 58.27];
          if (barStep % 2 === 0) {
            const note = bassNotes[(step >> 1) % bassNotes.length];
            trigBass(offCtx, comp, t, note, 0.18, 0.34);
          }
        }
      }

      const rendered = await offCtx.startRendering();
      this.presetBufferCache.set(presetId, rendered);
      return rendered;
    }

    async decodeAudioUrl(url) {
      if (!url) throw new Error('Missing audio URL');
      if (this.decodedBufferCache.has(url)) {
        return this.decodedBufferCache.get(url);
      }
      const ctx = this.getAudioContext();
      if (!ctx) throw new Error('Web Audio API unavailable');

      let arrayBuffer;
      if (String(url).startsWith('data:')) {
        arrayBuffer = base64ToArrayBuffer(url);
      } else {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status} loading audio`);
        arrayBuffer = await resp.arrayBuffer();
      }
      const decoded = await ctx.decodeAudioData(arrayBuffer);
      this.decodedBufferCache.set(url, decoded);
      return decoded;
    }

    async mixAudioBuffers(buffers) {
      const validBuffers = (buffers || []).filter(Boolean);
      if (validBuffers.length === 0) {
        throw new Error('No audio buffers available to mix');
      }
      const OfflineCtx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
      if (!OfflineCtx) throw new Error('OfflineAudioContext unavailable');

      const offCtx = new OfflineCtx(1, TARGET_SAMPLES, MIX_SAMPLE_RATE);
      const compressor = offCtx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;
      compressor.connect(offCtx.destination);

      const perLayerGain = Math.min(0.95, 1.12 / Math.sqrt(validBuffers.length));

      for (let i = 0; i < validBuffers.length; i++) {
        const buf = validBuffers[i];
        const src = offCtx.createBufferSource();
        src.buffer = buf;

        const gainNode = offCtx.createGain();
        const clipDur = Math.min(LOOP_DURATION_SEC, Math.max(0.05, buf.duration || LOOP_DURATION_SEC));
        const fadeOutStart = Math.max(0.02, clipDur - 0.018);

        gainNode.gain.setValueAtTime(0.001, 0);
        gainNode.gain.linearRampToValueAtTime(perLayerGain, 0.012);
        gainNode.gain.setValueAtTime(perLayerGain, fadeOutStart);
        gainNode.gain.linearRampToValueAtTime(0.001, clipDur);

        src.connect(gainNode);
        gainNode.connect(compressor);
        src.start(0, 0, clipDur);
      }

      return await offCtx.startRendering();
    }

    computeWaveformPeaks(audioBuffer, barCount = WAVEFORM_BARS) {
      const data = audioBuffer.getChannelData(0);
      const total = data.length;
      const step = Math.max(1, Math.floor(total / barCount));
      const peaks = new Array(barCount);
      let maxVal = 0.001;

      for (let i = 0; i < barCount; i++) {
        const start = i * step;
        const end = Math.min(total, start + step);
        let peak = 0;
        for (let j = start; j < end; j++) {
          const abs = Math.abs(data[j]);
          if (abs > peak) peak = abs;
        }
        peaks[i] = peak;
        if (peak > maxVal) maxVal = peak;
      }

      for (let i = 0; i < barCount; i++) {
        const norm = Math.max(0.12, Math.min(1, peaks[i] / maxVal));
        peaks[i] = Math.round(norm * 100) / 100;
      }
      return peaks;
    }

    encodeWavBlob(audioBuffer, fileName = `beat_chain_${Date.now()}.wav`) {
      const samples = audioBuffer.getChannelData(0);
      const sampleRate = audioBuffer.sampleRate || MIX_SAMPLE_RATE;
      const numSamples = samples.length;
      const byteLength = 44 + numSamples * 2;
      const buffer = new ArrayBuffer(byteLength);
      const view = new DataView(buffer);

      const writeStr = (offset, str) => {
        for (let i = 0; i < str.length; i++) {
          view.setUint8(offset + i, str.charCodeAt(i));
        }
      };

      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + numSamples * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true); // PCM chunk size
      view.setUint16(20, 1, true);  // PCM format
      view.setUint16(22, 1, true);  // Mono
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);  // Block align
      view.setUint16(34, 16, true); // Bits per sample
      writeStr(36, 'data');
      view.setUint32(40, numSamples * 2, true);

      let offset = 44;
      for (let i = 0; i < numSamples; i++) {
        const clamped = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF, true);
        offset += 2;
      }

      const blob = new Blob([buffer], { type: 'audio/wav' });
      try {
        if (typeof File === 'function') {
          return new File([blob], fileName, { type: 'audio/wav' });
        }
      } catch (_) {}
      return blob;
    }

    async uploadAudioBlob(wavBlob, uid) {
      if (typeof global.uploadAnyMedia === 'function') {
        try {
          const res = await global.uploadAnyMedia(wavBlob, {
            folder: 'beat-chains',
            uid: uid || getIdentity().uid
          });
          if (res && (res.url || res.downloadUrl)) {
            return res.url || res.downloadUrl;
          }
        } catch (err) {
          console.warn('[NexBeatChain] uploadAnyMedia notice, using DataURL fallback:', err?.message || err);
        }
      }
      try {
        return await blobToDataUrl(wavBlob);
      } catch (_) {
        return URL.createObjectURL(wavBlob);
      }
    }

    // -------------------------------------------------------------------------
    // FIRESTORE & CACHE SYNC (beat_chains/{chainId})
    // -------------------------------------------------------------------------
    getFirestoreHandles() {
      const nf = global.nexSecondaryFirestore || global.nexFirestore;
      const db = global.secondaryDb || nf?.db || global.db;
      const docFn = global.doc || nf?.doc;
      const getDocFn = global.getDoc || nf?.getDoc;
      const setDocFn = global.setDoc || nf?.setDoc;
      const updateDocFn = global.updateDoc || nf?.updateDoc;
      const onSnapshotFn = global.onSnapshot || nf?.onSnapshot;
      const serverTimestampFn = global.serverTimestamp || nf?.serverTimestamp;
      if (!db || !docFn) return null;
      return { db, docFn, getDocFn, setDocFn, updateDocFn, onSnapshotFn, serverTimestampFn };
    }

    buildFirestoreSafePayload(chainData) {
      const clone = JSON.parse(JSON.stringify(chainData));
      // Keep Firestore document comfortably below the 1 MiB limit when in offline DataURL fallback
      if (JSON.stringify(clone).length > 820000 && Array.isArray(clone.layers)) {
        clone.layers = clone.layers.map((layer) => {
          if (layer.audioUrl && String(layer.audioUrl).startsWith('data:')) {
            return Object.assign({}, layer, { audioUrl: '' });
          }
          return layer;
        });
      }
      return clone;
    }

    async persistChain(chainData) {
      if (!chainData?.chainId) return;
      await global.ensureSecondaryAuth?.();
      this.chainsCache[chainData.chainId] = chainData;
      this.saveCache();

      global.dispatchEvent(new CustomEvent('nexchat:beat_chain_updated', { detail: chainData }));

      const fs = this.getFirestoreHandles();
      if (fs && typeof fs.setDocFn === 'function') {
        try {
          const ref = fs.docFn(fs.db, FIRESTORE_COLLECTION, chainData.chainId);
          const payload = this.buildFirestoreSafePayload(chainData);
          if (typeof fs.serverTimestampFn === 'function') {
            payload.serverUpdatedAt = fs.serverTimestampFn();
          }
          await fs.setDocFn(ref, payload, { merge: true });
        } catch (err) {
          console.warn('[NexBeatChain] Firestore sync notice:', err?.message || err);
        }
      }
    }

    async fetchLatestChain(chainId) {
      const cached = this.chainsCache[chainId] || null;
      const fs = this.getFirestoreHandles();
      if (fs && typeof fs.getDocFn === 'function') {
        try {
          const snap = await fs.getDocFn(fs.docFn(fs.db, FIRESTORE_COLLECTION, chainId));
          if (snap && snap.exists()) {
            const remote = snap.data();
            const merged = this.mergeRemoteAndLocal(remote, cached);
            this.chainsCache[chainId] = merged;
            this.saveCache();
            return merged;
          }
        } catch (err) {
          console.warn('[NexBeatChain] Firestore read notice:', err?.message || err);
        }
      }
      return cached;
    }

    mergeRemoteAndLocal(remote, local) {
      if (!remote) return local;
      if (!local) return remote;
      const rLayers = Array.isArray(remote.layers) ? remote.layers : [];
      const lLayers = Array.isArray(local.layers) ? local.layers : [];
      const layers = rLayers.map((rl, idx) => {
        if (!rl.audioUrl && lLayers[idx]?.audioUrl) {
          return Object.assign({}, rl, { audioUrl: lLayers[idx].audioUrl });
        }
        return rl;
      });
      return Object.assign({}, local, remote, { layers });
    }

    subscribeChain(chainId, callback) {
      const fs = this.getFirestoreHandles();
      if (!fs || typeof fs.onSnapshotFn !== 'function') return () => {};
      try {
        const ref = fs.docFn(fs.db, FIRESTORE_COLLECTION, chainId);
        return fs.onSnapshotFn(ref, (snap) => {
          if (snap && snap.exists()) {
            const data = this.mergeRemoteAndLocal(snap.data(), this.chainsCache[chainId]);
            this.chainsCache[chainId] = data;
            this.saveCache();
            callback(data);
          }
        }, () => {});
      } catch (_) {
        return () => {};
      }
    }

    dispatchToChat(chainData) {
      const attachmentPayload = {
        fileType: 'beat_chain',
        isBeatChain: true,
        chainId: chainData.chainId,
        chainData: chainData
      };

      if (typeof global.dispatchRichAttachment === 'function') {
        try {
          global.dispatchRichAttachment(attachmentPayload);
          return;
        } catch (err) {
          console.warn('[NexBeatChain] dispatchRichAttachment notice:', err?.message);
        }
      }

      const { chatId, chatType } = getActiveChatContext();
      if (chatType === 'group' && typeof global.sendGroupMessage === 'function' && chatId !== 'beat_lobby') {
        global.sendGroupMessage(chatId, '', attachmentPayload).catch(() => {});
        return;
      }

      if (typeof global.appendLocalSentMessage === 'function') {
        const msgId = global.appendLocalSentMessage('', attachmentPayload, false, 'sent');
        if (typeof global.sendSupabaseMessage === 'function' && chatId !== 'beat_lobby') {
          global.sendSupabaseMessage({
            from: getIdentity().uid,
            to: chatId,
            text: '',
            attachment: attachmentPayload,
            chatType
          }).catch(() => {});
        }
        if (msgId) return;
      }

      // Direct DOM fallback when invoked outside an active chat integration
      const area = document.getElementById('messages-area');
      if (area) {
        const wrap = document.createElement('div');
        wrap.className = 'message-wrapper sent';
        wrap.style.cssText = 'display:flex;justify-content:flex-end;margin:8px 0;';
        const bubble = document.createElement('div');
        bubble.className = 'message-bubble sent is-drop-message';
        bubble.style.cssText = 'background:transparent;border:none;box-shadow:none;padding:2px;max-width:100%;';
        bubble.appendChild(this.renderBubble(chainData));
        wrap.appendChild(bubble);
        area.appendChild(wrap);
        area.scrollTop = area.scrollHeight;
      }
    }

    awardCompletionXp(chainData) {
      if (!chainData?.chainId || chainData.status !== 'locked') return;
      if (this.awardedXpSet.has(chainData.chainId)) return;

      this.awardedXpSet.add(chainData.chainId);
      this.saveAwardedXpSet();

      const identity = getIdentity();
      const targetGroupId = chainData.chatId || global.currentChatUser || global.currentGroupId || global.NexGroupChatSuite?.currentGroupId;

      if (global.NexGroupChatSuite && typeof global.NexGroupChatSuite.addSynergyXp === 'function') {
        try {
          if (!global.NexGroupChatSuite.currentGroupId && targetGroupId) {
            global.NexGroupChatSuite.currentGroupId = targetGroupId;
          }
          global.NexGroupChatSuite.addSynergyXp(targetGroupId || 'beat_chain_global', COMPLETION_XP, identity.name);
        } catch (err) {
          console.warn('[NexBeatChain] XP award notice:', err?.message);
        }
      }
    }

    // -------------------------------------------------------------------------
    // SHARED PLAYBACK ENGINE FOR BUBBLES & PREVIEW
    // -------------------------------------------------------------------------
    stopPlayback() {
      if (!this.activePlayback) return;
      const cur = this.activePlayback;
      this.activePlayback = null;
      if (cur.rafId) cancelAnimationFrame(cur.rafId);
      try { cur.source?.stop(); } catch (_) {}
      try { cur.source?.disconnect(); } catch (_) {}
      try { cur.audioEl?.pause(); } catch (_) {}
      if (typeof cur.onStop === 'function') cur.onStop();
    }

    async toggleChainPlayback(chainId, url, callbacks = {}) {
      if (this.activePlayback && this.activePlayback.chainId === chainId) {
        this.stopPlayback();
        return false;
      }
      this.stopPlayback();

      const ctx = this.getAudioContext();
      if (ctx) {
        try {
          const buffer = await this.decodeAudioUrl(url);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.loop = callbacks.loop !== false;

          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          analyser.smoothingTimeConstant = 0.78;
          const freqData = new Uint8Array(analyser.frequencyBinCount);

          const gainNode = ctx.createGain();
          gainNode.gain.value = 1.0;

          source.connect(analyser);
          analyser.connect(gainNode);
          gainNode.connect(ctx.destination);

          const startOffset = Math.max(0, Math.min(LOOP_DURATION_SEC - 0.05, callbacks.offsetSec || 0));
          const startedAt = ctx.currentTime - startOffset;

          const playbackState = {
            chainId,
            source,
            analyser,
            freqData,
            startedAt,
            duration: buffer.duration || LOOP_DURATION_SEC,
            loop: source.loop,
            rafId: null,
            onTick: callbacks.onTick,
            onStop: callbacks.onStop
          };
          this.activePlayback = playbackState;

          source.onended = () => {
            if (this.activePlayback === playbackState && !playbackState.loop) {
              this.stopPlayback();
            }
          };

          source.start(0, startOffset);

          const tick = () => {
            if (this.activePlayback !== playbackState) return;
            const elapsed = ctx.currentTime - playbackState.startedAt;
            const dur = playbackState.duration || LOOP_DURATION_SEC;
            const pos = playbackState.loop ? (elapsed % dur) : Math.min(dur, elapsed);
            analyser.getByteFrequencyData(freqData);
            if (typeof playbackState.onTick === 'function') {
              playbackState.onTick(pos / dur, pos, freqData);
            }
            playbackState.rafId = requestAnimationFrame(tick);
          };
          playbackState.rafId = requestAnimationFrame(tick);
          return true;
        } catch (err) {
          console.warn('[NexBeatChain] Web Audio playback fallback to HTMLAudio:', err?.message);
        }
      }

      // HTMLAudio fallback
      const audioEl = new Audio(url);
      audioEl.loop = callbacks.loop !== false;
      const playbackState = {
        chainId,
        audioEl,
        duration: LOOP_DURATION_SEC,
        loop: audioEl.loop,
        rafId: null,
        onTick: callbacks.onTick,
        onStop: callbacks.onStop
      };
      this.activePlayback = playbackState;
      audioEl.onended = () => {
        if (!playbackState.loop && this.activePlayback === playbackState) {
          this.stopPlayback();
        }
      };
      await audioEl.play();
      const tickHtml = () => {
        if (this.activePlayback !== playbackState) return;
        const dur = audioEl.duration || LOOP_DURATION_SEC;
        const pos = audioEl.currentTime || 0;
        if (typeof playbackState.onTick === 'function') {
          playbackState.onTick(pos / dur, pos, null);
        }
        playbackState.rafId = requestAnimationFrame(tickHtml);
      };
      playbackState.rafId = requestAnimationFrame(tickHtml);
      return true;
    }

    // -------------------------------------------------------------------------
    // SHARED CIRCULAR CANVAS COUNTDOWN RING + MEDIARECORDER CONTROLLER
    // -------------------------------------------------------------------------
    createRecorderSession(options) {
      const {
        canvas,
        timerEl,
        statusEl,
        recordBtn,
        previewBtn,
        accentColor = '#00ff66',
        getBackingBuffer,
        onCaptured
      } = options;

      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      const size = 168;
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      const c2d = canvas.getContext('2d');
      c2d.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Pre-allocate gradient & frequency array to guarantee 0 per-frame GC churn
      const arcGradient = c2d.createLinearGradient(0, 0, size, size);
      arcGradient.addColorStop(0, accentColor);
      arcGradient.addColorStop(1, '#00f2ff');

      let isRecording = false;
      let isPreviewing = false;
      let stream = null;
      let mediaRecorder = null;
      let chunks = [];
      let backingSource = null;
      let analyser = null;
      let freqData = null;
      let stopTimeoutId = null;
      let rafId = null;
      let startTs = 0;

      const drawRing = (progress, rmsNorm, label, subLabel) => {
        const cx = size * 0.5;
        const cy = size * 0.5;
        const radius = 64;

        c2d.clearRect(0, 0, size, size);

        // Background track ring
        c2d.beginPath();
        c2d.arc(cx, cy, radius, 0, Math.PI * 2);
        c2d.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        c2d.lineWidth = 8;
        c2d.stroke();

        // Radial audio bars inside ring (pure scalar math, zero allocations)
        const barCount = 28;
        for (let i = 0; i < barCount; i++) {
          const angle = (i / barCount) * Math.PI * 2 - Math.PI * 0.5;
          const binVal = freqData ? (freqData[i % freqData.length] / 255) : rmsNorm;
          const barLen = 4 + binVal * 14;
          const r1 = radius - 12 - barLen;
          const r2 = radius - 11;
          c2d.beginPath();
          c2d.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
          c2d.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
          c2d.lineWidth = 2.4;
          c2d.lineCap = 'round';
          c2d.strokeStyle = isRecording ? '#fb7185' : accentColor;
          c2d.stroke();
        }

        // Countdown progress arc
        if (progress > 0.002) {
          c2d.beginPath();
          c2d.arc(cx, cy, radius, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * Math.min(1, progress));
          c2d.strokeStyle = isRecording ? '#f43f5e' : arcGradient;
          c2d.lineWidth = 8;
          c2d.lineCap = 'round';
          c2d.stroke();
        }

        // Center text
        c2d.textAlign = 'center';
        c2d.textBaseline = 'middle';
        c2d.fillStyle = '#f8fafc';
        c2d.font = '800 22px system-ui, -apple-system, sans-serif';
        c2d.fillText(label, cx, cy - 6);
        c2d.fillStyle = isRecording ? '#fda4af' : '#94a3b8';
        c2d.font = '700 10px system-ui, sans-serif';
        c2d.fillText(subLabel, cx, cy + 15);
      };

      const stopBackingLoop = () => {
        if (backingSource) {
          try { backingSource.stop(); } catch (_) {}
          try { backingSource.disconnect(); } catch (_) {}
          backingSource = null;
        }
        isPreviewing = false;
        if (previewBtn) {
          previewBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Listen Loop</span>';
        }
      };

      const defaultRecordBtnHtml = recordBtn ? recordBtn.innerHTML : '';

      const cleanupRecordingHardware = () => {
        clearTimeout(stopTimeoutId);
        stopTimeoutId = null;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        stopBackingLoop();
        if (stream) {
          stream.getTracks().forEach((tr) => {
            try { tr.stop(); } catch (_) {}
          });
          stream = null;
        }
        isRecording = false;
        if (recordBtn) {
          recordBtn.classList.remove('is-recording');
          recordBtn.disabled = false;
          recordBtn.innerHTML = defaultRecordBtnHtml;
        }
      };

      const startBackingPreview = async () => {
        if (isRecording) return;
        if (isPreviewing) {
          stopBackingLoop();
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = null;
          }
          drawRing(0, 0, '4.0s', 'READY');
          return;
        }

        const ctx = this.getAudioContext();
        const backingBuf = typeof getBackingBuffer === 'function' ? await getBackingBuffer() : null;
        if (!ctx || !backingBuf) {
          notify('No backing loop selected yet', 'info', 1600);
          return;
        }

        this.stopPlayback();
        const src = ctx.createBufferSource();
        src.buffer = backingBuf;
        src.loop = true;

        analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        freqData = new Uint8Array(analyser.frequencyBinCount);

        src.connect(analyser);
        analyser.connect(ctx.destination);
        src.start(0, 0);
        backingSource = src;
        isPreviewing = true;
        startTs = performance.now();

        if (previewBtn) {
          previewBtn.innerHTML = '<i class="fa-solid fa-stop"></i> <span>Stop Loop</span>';
        }

        const tickPreview = () => {
          if (!isPreviewing || !canvas.isConnected) {
            stopBackingLoop();
            return;
          }
          analyser.getByteFrequencyData(freqData);
          const loopPct = ((performance.now() - startTs) % LOOP_DURATION_MS) / LOOP_DURATION_MS;
          const rem = (LOOP_DURATION_SEC * (1 - loopPct)).toFixed(1);
          drawRing(loopPct, 0.25, `${rem}s`, 'LOOPING');
          rafId = requestAnimationFrame(tickPreview);
        };
        rafId = requestAnimationFrame(tickPreview);
      };

      const stopRecordingEarly = () => {
        if (!isRecording) return;
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          try { mediaRecorder.stop(); } catch (_) {}
        }
        cleanupRecordingHardware();
      };

      const startRecording = async () => {
        if (isRecording) {
          stopRecordingEarly();
          return;
        }
        if (typeof global.MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
          notify('Microphone recording is unavailable in this browser. Pick a drum loop seed instead!', 'error', 3200);
          return;
        }

        stopBackingLoop();
        this.stopPlayback();
        const ctx = this.getAudioContext();

        try {
          if (statusEl) statusEl.textContent = 'Requesting microphone...';
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true
            }
          });

          const backingBuf = typeof getBackingBuffer === 'function' ? await getBackingBuffer() : null;

          if (ctx) {
            analyser = ctx.createAnalyser();
            analyser.fftSize = 64;
            analyser.smoothingTimeConstant = 0.8;
            freqData = new Uint8Array(analyser.frequencyBinCount);
            const micSource = ctx.createMediaStreamSource(stream);
            micSource.connect(analyser);
            // Never connect micSource to ctx.destination (avoids acoustic feedback)
          }

          const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : (MediaRecorder.isTypeSupported('audio/webm')
              ? 'audio/webm'
              : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : ''));

          mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
          chunks = [];
          mediaRecorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };
          mediaRecorder.onstop = async () => {
            const rawType = mediaRecorder?.mimeType || 'audio/webm';
            const rawBlob = new Blob(chunks, { type: rawType });
            cleanupRecordingHardware();
            drawRing(1, 0, '4.0s', 'MIXING');
            if (statusEl) statusEl.textContent = 'Decoding & aligning 4.0s layer...';

            try {
              const arrayBuf = await rawBlob.arrayBuffer();
              const audioCtx = this.getAudioContext();
              const decodedBuffer = await audioCtx.decodeAudioData(arrayBuf);
              if (typeof onCaptured === 'function') {
                await onCaptured({ rawBlob, decodedBuffer });
              }
            } catch (decErr) {
              console.warn('[NexBeatChain] Decode notice:', decErr);
              notify('Could not decode recorded audio. Please try again.', 'error');
              drawRing(0, 0, '4.0s', 'READY');
              if (statusEl) statusEl.textContent = 'Tap Record to capture your 4s layer';
            }
          };

          // Start backing loop at exact beat 1 synchronized with MediaRecorder
          if (ctx && backingBuf) {
            const src = ctx.createBufferSource();
            src.buffer = backingBuf;
            src.loop = true;
            const bgGain = ctx.createGain();
            bgGain.gain.value = 0.85;
            src.connect(bgGain);
            bgGain.connect(ctx.destination);
            src.start(0, 0);
            backingSource = src;
          }

          isRecording = true;
          startTs = performance.now();
          mediaRecorder.start(100);

          if (recordBtn) {
            recordBtn.classList.add('is-recording');
            recordBtn.innerHTML = '<i class="fa-solid fa-stop"></i> <span>Stop Early</span>';
          }
          if (statusEl) {
            statusEl.textContent = backingBuf ? 'Recording vocals over beat loop...' : 'Recording 4-second beatbox seed...';
          }

          const tickRecord = (now) => {
            if (!isRecording || !canvas.isConnected) return;
            const elapsed = now - startTs;
            const pct = Math.min(1, elapsed / LOOP_DURATION_MS);
            const rem = Math.max(0, (LOOP_DURATION_MS - elapsed) / 1000).toFixed(1);
            if (analyser && freqData) {
              analyser.getByteFrequencyData(freqData);
            }
            if (timerEl) timerEl.textContent = `${rem}s left`;
            drawRing(pct, 0.35, `${rem}s`, 'REC LIVE');
            if (elapsed < LOOP_DURATION_MS) {
              rafId = requestAnimationFrame(tickRecord);
            }
          };
          rafId = requestAnimationFrame(tickRecord);

          stopTimeoutId = setTimeout(() => {
            if (mediaRecorder && mediaRecorder.state === 'recording') {
              try { mediaRecorder.stop(); } catch (_) {}
            }
          }, LOOP_DURATION_MS);
        } catch (err) {
          console.warn('[NexBeatChain] Mic error:', err?.message || err);
          cleanupRecordingHardware();
          drawRing(0, 0, '4.0s', 'READY');
          if (statusEl) statusEl.textContent = 'Mic blocked — use a built-in drum loop or grant mic access';
          notify('Microphone access denied or unavailable', 'error');
        }
      };

      drawRing(0, 0, '4.0s', 'READY');

      const stopPreview = () => {
        if (!isPreviewing) return;
        stopBackingLoop();
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        drawRing(0, 0, '4.0s', 'READY');
      };

      return {
        startRecording,
        stopRecordingEarly,
        startBackingPreview,
        stopPreview,
        destroy: () => {
          cleanupRecordingHardware();
          if (rafId) cancelAnimationFrame(rafId);
        }
      };
    }

    // -------------------------------------------------------------------------
    // 1. START MODAL: RECORD BEAT SEED OR PICK 1 OF 4 DRUM LOOPS + VOCAL LAYER
    // -------------------------------------------------------------------------
    openStartModal() {
      this.closeActiveModal();

      const modal = document.createElement('div');
      modal.id = 'nexBeatChainStartModal';
      modal.className = 'nex-bc-modal-backdrop open';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Start Beatbox Loop Chain');
      modal.style.display = 'flex';
      modal.innerHTML = `
        <div class="nex-bc-modal">
          <div class="nex-bc-modal-header">
            <div class="nex-bc-title-group">
              <div class="nex-bc-icon-badge"><i class="fa-solid fa-compact-disc"></i></div>
              <div>
                <h3>Pass The Beat</h3>
                <p>Start a 4-second collaborative loop chain</p>
              </div>
            </div>
            <button type="button" class="nex-bc-close-btn" id="nexBcStartClose" aria-label="Close">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <div class="nex-bc-modal-body">
            <div class="nex-bc-field-row">
              <div class="nex-bc-field" style="flex:1;">
                <label>Chain Vibe Title</label>
                <input type="text" id="nexBcTitleInput" class="nex-bc-input" maxlength="42" placeholder="Midnight Cypher" value="Pass The Beat" />
              </div>
              <div class="nex-bc-field" style="width:105px;">
                <label>Max Layers</label>
                <select id="nexBcMaxLayersSelect" class="nex-bc-select">
                  <option value="2">2 Layers</option>
                  <option value="3">3 Layers</option>
                  <option value="4" selected>4 Layers</option>
                  <option value="6">6 Layers</option>
                </select>
              </div>
            </div>

            <div class="nex-bc-section-label">
              <span>1. Pick Built-in Drum Loop (Optional Backing)</span>
              <button type="button" class="nex-bc-chip-clear active" data-preset="mic">Pure Mic Only</button>
            </div>
            <div class="nex-bc-preset-grid" id="nexBcPresetGrid">
              ${DRUM_PRESETS.map((p) => `
                <button type="button" class="nex-bc-preset-btn" data-preset="${p.id}" style="--bc-accent:${p.color};">
                  <i class="fa-solid ${p.icon}"></i>
                  <div>
                    <strong>${escapeHtml(p.name)}</strong>
                    <small>${escapeHtml(p.tag)}</small>
                  </div>
                </button>
              `).join('')}
            </div>

            <div class="nex-bc-recorder-stage">
              <canvas id="nexBcStartRingCanvas" class="nex-bc-ring-canvas"></canvas>
              <div id="nexBcStartStatus" class="nex-bc-status-text">Record a 4s beatbox seed or pick a drum loop & layer vocals!</div>
              <div class="nex-bc-controls-row">
                <button type="button" id="nexBcStartPreviewLoopBtn" class="nex-bc-btn-ghost" style="display:none;">
                  <i class="fa-solid fa-play"></i> <span>Listen Loop</span>
                </button>
                <button type="button" id="nexBcStartRecordBtn" class="nex-bc-btn-record">
                  <i class="fa-solid fa-microphone"></i> <span>Record 4s Seed</span>
                </button>
                <button type="button" id="nexBcStartLoopOnlyBtn" class="nex-bc-btn-secondary" style="display:none;" title="Use chosen drum loop as Beat Seed without mic">
                  <i class="fa-solid fa-bolt"></i> <span>Use Loop Seed</span>
                </button>
              </div>
            </div>

            <div id="nexBcStartSeedReady" class="nex-bc-ready-box" style="display:none;">
              <div class="nex-bc-ready-info">
                <i class="fa-solid fa-circle-check" style="color:#00ff66;"></i>
                <span id="nexBcStartReadyLabel">4.0s Beat Seed mixed & ready!</span>
              </div>
              <div class="nex-bc-ready-actions">
                <button type="button" id="nexBcStartAuditionBtn" class="nex-bc-btn-ghost">
                  <i class="fa-solid fa-play"></i> <span>Audition</span>
                </button>
                <button type="button" id="nexBcStartLaunchBtn" class="nex-bc-btn-primary">
                  <i class="fa-solid fa-paper-plane"></i> <span>Drop Beat Seed</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      `;

      document.body.appendChild(modal);

      let selectedPreset = 'mic';
      let preparedWavBlob = null;
      let preparedWavePeaks = null;
      let previewObjUrl = null;
      let isSubmitting = false;
      let recorderCtrl = null;

      const statusEl = modal.querySelector('#nexBcStartStatus');
      const recordBtn = modal.querySelector('#nexBcStartRecordBtn');
      const previewLoopBtn = modal.querySelector('#nexBcStartPreviewLoopBtn');
      const loopOnlyBtn = modal.querySelector('#nexBcStartLoopOnlyBtn');
      const readyBox = modal.querySelector('#nexBcStartSeedReady');
      const readyLabel = modal.querySelector('#nexBcStartReadyLabel');
      const auditionBtn = modal.querySelector('#nexBcStartAuditionBtn');
      const launchBtn = modal.querySelector('#nexBcStartLaunchBtn');
      const ringCanvas = modal.querySelector('#nexBcStartRingCanvas');

      const updatePresetSelection = (presetId) => {
        if (recorderCtrl) recorderCtrl.stopPreview();
        selectedPreset = presetId;
        modal.querySelectorAll('.nex-bc-preset-btn, .nex-bc-chip-clear').forEach((b) => {
          b.classList.toggle('active', b.dataset.preset === presetId);
        });
        const hasLoop = presetId !== 'mic';
        previewLoopBtn.style.display = hasLoop ? 'inline-flex' : 'none';
        loopOnlyBtn.style.display = hasLoop ? 'inline-flex' : 'none';
        recordBtn.innerHTML = hasLoop
          ? '<i class="fa-solid fa-microphone"></i> <span>Layer Vocals (4s)</span>'
          : '<i class="fa-solid fa-microphone"></i> <span>Record 4s Seed</span>';
      };

      modal.querySelectorAll('.nex-bc-preset-btn, .nex-bc-chip-clear').forEach((btn) => {
        btn.addEventListener('click', () => {
          updatePresetSelection(btn.dataset.preset || 'mic');
        });
      });

      const prepareSeedFromBuffer = async (buffersToMix, labelText) => {
        const mixedBuffer = await this.mixAudioBuffers(buffersToMix);
        preparedWavePeaks = this.computeWaveformPeaks(mixedBuffer);
        preparedWavBlob = this.encodeWavBlob(mixedBuffer, `beat_seed_${Date.now()}.wav`);
        if (previewObjUrl) {
          try { URL.revokeObjectURL(previewObjUrl); } catch (_) {}
        }
        previewObjUrl = URL.createObjectURL(preparedWavBlob);
        readyLabel.textContent = labelText;
        readyBox.style.display = 'flex';
        statusEl.textContent = 'Seed locked at 120 BPM • Audition or drop into chat!';
        recordBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> <span>Re-record</span>';
      };

      recorderCtrl = this.createRecorderSession({
        canvas: ringCanvas,
        statusEl,
        recordBtn,
        previewBtn: previewLoopBtn,
        accentColor: '#00ff66',
        getBackingBuffer: async () => (
          selectedPreset !== 'mic' ? await this.synthesizeDrumLoopBuffer(selectedPreset) : null
        ),
        onCaptured: async ({ decodedBuffer }) => {
          const buffers = [];
          if (selectedPreset !== 'mic') {
            buffers.push(await this.synthesizeDrumLoopBuffer(selectedPreset));
          }
          buffers.push(decodedBuffer);
          await prepareSeedFromBuffer(
            buffers,
            selectedPreset !== 'mic' ? 'Drum Loop + Vocal Seed ready!' : '4.0s Vocal Beat Seed ready!'
          );
        }
      });

      previewLoopBtn.addEventListener('click', () => recorderCtrl.startBackingPreview());
      recordBtn.addEventListener('click', () => recorderCtrl.startRecording());

      loopOnlyBtn.addEventListener('click', async () => {
        if (selectedPreset === 'mic') return;
        try {
          statusEl.textContent = 'Synthesizing procedural 4.0s drum loop...';
          const drumBuf = await this.synthesizeDrumLoopBuffer(selectedPreset);
          await prepareSeedFromBuffer([drumBuf], 'Procedural 4.0s Drum Seed ready!');
        } catch (err) {
          notify('Failed to synthesize loop: ' + (err?.message || err), 'error');
        }
      });

      auditionBtn.addEventListener('click', async () => {
        if (!previewObjUrl) return;
        const playing = await this.toggleChainPlayback('__seed_preview__', previewObjUrl, {
          loop: true,
          onStop: () => {
            auditionBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Audition</span>';
          }
        });
        auditionBtn.innerHTML = playing
          ? '<i class="fa-solid fa-pause"></i> <span>Pause</span>'
          : '<i class="fa-solid fa-play"></i> <span>Audition</span>';
      });

      launchBtn.addEventListener('click', async () => {
        if (!preparedWavBlob || isSubmitting) return;
        isSubmitting = true;
        launchBtn.disabled = true;
        launchBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Uploading...</span>';

        try {
          this.stopPlayback();
          await global.ensureSecondaryAuth?.();
          const identity = getIdentity();
          const { chatId, chatType } = getActiveChatContext();
          const maxLayers = Math.max(2, Math.min(8, parseInt(modal.querySelector('#nexBcMaxLayersSelect').value, 10) || DEFAULT_MAX_LAYERS));
          const title = (modal.querySelector('#nexBcTitleInput').value || '').trim() || 'Pass The Beat';

          const seedAudioUrl = await this.uploadAudioBlob(preparedWavBlob, identity.uid);
          const chainId = `beat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const nextTurn = pickNextTurn(chatId, [identity.uid]);

          const chainData = {
            chainId,
            chatId,
            chatType,
            title,
            bpm: BPM,
            durationSec: LOOP_DURATION_SEC,
            drumPreset: selectedPreset !== 'mic' ? selectedPreset : null,
            maxLayers,
            layers: [
              {
                index: 0,
                uid: identity.uid,
                name: identity.name,
                avatar: identity.avatar,
                audioUrl: seedAudioUrl,
                waveform: preparedWavePeaks,
                drumPreset: selectedPreset !== 'mic' ? selectedPreset : null,
                createdAt: Date.now()
              }
            ],
            mixedAudioUrl: seedAudioUrl,
            mixedWaveform: preparedWavePeaks,
            currentTurn: nextTurn.uid,
            currentTurnName: nextTurn.name,
            status: 'open',
            creatorUid: identity.uid,
            creatorName: identity.name,
            createdAt: Date.now(),
            updatedAt: Date.now()
          };

          await this.persistChain(chainData);
          this.dispatchToChat(chainData);
          this.closeActiveModal();
          if (typeof global.playCyberSfx === 'function') global.playCyberSfx('affirm');
          notify('Beat Seed dropped! Pass the mic to the chat!', 'success');
        } catch (err) {
          console.error('[NexBeatChain] Launch error:', err);
          launchBtn.disabled = false;
          launchBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> <span>Drop Beat Seed</span>';
          isSubmitting = false;
          notify('Failed to launch Beat Chain: ' + (err?.message || err), 'error');
        }
      });

      const closeFn = () => {
        this.stopPlayback();
        recorderCtrl.destroy();
        if (previewObjUrl) {
          try { URL.revokeObjectURL(previewObjUrl); } catch (_) {}
        }
        modal.remove();
      };

      this.activeModalCleanup = closeFn;
      modal.querySelector('#nexBcStartClose').addEventListener('click', () => this.closeActiveModal());
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeActiveModal();
      });
    }

    // -------------------------------------------------------------------------
    // 2. COLLABORATOR LAYERING MODAL: LOOP PLAYBACK + 4s RECORD + OFFLINE MIX
    // -------------------------------------------------------------------------
    async addLayerModal(chainId) {
      if (!chainId) return;
      this.closeActiveModal();
      this.stopPlayback();

      const chain = await this.fetchLatestChain(chainId);
      if (!chain) {
        notify('Beat Chain not found or expired', 'error');
        return;
      }
      const existingLayers = Array.isArray(chain.layers) ? chain.layers : [];
      const maxLayers = chain.maxLayers || DEFAULT_MAX_LAYERS;
      if (chain.status === 'locked' || existingLayers.length >= maxLayers) {
        notify('This Beatbox Loop Chain is already complete!', 'info');
        return;
      }

      this.injectStyles();
      const layerNum = existingLayers.length + 1;
      const modal = document.createElement('div');
      modal.id = 'nexBeatChainLayerModal';
      modal.className = 'nex-bc-modal-backdrop open';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Add Beat Layer');
      modal.style.display = 'flex';
      modal.innerHTML = `
        <div class="nex-bc-modal">
          <div class="nex-bc-modal-header">
            <div class="nex-bc-title-group">
              <div class="nex-bc-icon-badge" style="color:#00f2ff;border-color:rgba(0,242,255,0.4);"><i class="fa-solid fa-layer-group"></i></div>
              <div>
                <h3>Add Layer #${layerNum} of ${maxLayers}</h3>
                <p>${escapeHtml(chain.title || 'Pass The Beat')} • Plays existing beat in a loop</p>
              </div>
            </div>
            <button type="button" class="nex-bc-close-btn" id="nexBcLayerClose" aria-label="Close">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <div class="nex-bc-modal-body">
            <div class="nex-bc-prev-layers-strip">
              ${existingLayers.map((l, idx) => `
                <div class="nex-bc-mini-contrib">
                  <img src="${escapeHtml(sanitizeAvatar(l.avatar, l.name))}" alt="${escapeHtml(l.name)}" />
                  <span>#${idx + 1} ${escapeHtml(l.name || 'Member')}</span>
                </div>
              `).join('')}
            </div>

            <div class="nex-bc-recorder-stage">
              <canvas id="nexBcLayerRingCanvas" class="nex-bc-ring-canvas"></canvas>
              <div id="nexBcLayerStatus" class="nex-bc-status-text">Preview the loop, then record your 4-second layer on top!</div>
              <div class="nex-bc-controls-row">
                <button type="button" id="nexBcLayerPreviewBtn" class="nex-bc-btn-ghost">
                  <i class="fa-solid fa-play"></i> <span>Listen Loop</span>
                </button>
                <button type="button" id="nexBcLayerRecordBtn" class="nex-bc-btn-record">
                  <i class="fa-solid fa-microphone"></i> <span>Record Layer #${layerNum}</span>
                </button>
              </div>
            </div>

            <div id="nexBcLayerReady" class="nex-bc-ready-box" style="display:none;">
              <div class="nex-bc-ready-info">
                <i class="fa-solid fa-wand-magic-sparkles" style="color:#00f2ff;"></i>
                <span>All ${layerNum} layers mixed cleanly!</span>
              </div>
              <div class="nex-bc-ready-actions">
                <button type="button" id="nexBcLayerAuditionBtn" class="nex-bc-btn-ghost">
                  <i class="fa-solid fa-play"></i> <span>Audition Mix</span>
                </button>
                <button type="button" id="nexBcLayerSubmitBtn" class="nex-bc-btn-primary">
                  <i class="fa-solid fa-check"></i> <span>Lock & Pass Beat</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      `;

      document.body.appendChild(modal);

      let cachedPrevMixBuf = null;
      let newLayerBuffer = null;
      let mixedBlob = null;
      let mixedPeaks = null;
      let newLayerBlob = null;
      let newLayerPeaks = null;
      let previewMixUrl = null;
      let isSubmitting = false;

      const statusEl = modal.querySelector('#nexBcLayerStatus');
      const previewBtn = modal.querySelector('#nexBcLayerPreviewBtn');
      const recordBtn = modal.querySelector('#nexBcLayerRecordBtn');
      const readyBox = modal.querySelector('#nexBcLayerReady');
      const auditionBtn = modal.querySelector('#nexBcLayerAuditionBtn');
      const submitBtn = modal.querySelector('#nexBcLayerSubmitBtn');
      const ringCanvas = modal.querySelector('#nexBcLayerRingCanvas');

      const loadAllPreviousLayerBuffers = async () => {
        const urls = existingLayers.map((l) => l.audioUrl).filter(Boolean);
        if (urls.length === existingLayers.length && urls.length > 0) {
          const results = await Promise.allSettled(urls.map((u) => this.decodeAudioUrl(u)));
          const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
          if (ok.length === urls.length) return ok;
        }
        if (chain.mixedAudioUrl) {
          return [await this.decodeAudioUrl(chain.mixedAudioUrl)];
        }
        return [];
      };

      const getBackingLoopBuffer = async () => {
        if (cachedPrevMixBuf) return cachedPrevMixBuf;
        if (chain.mixedAudioUrl) {
          cachedPrevMixBuf = await this.decodeAudioUrl(chain.mixedAudioUrl);
          return cachedPrevMixBuf;
        }
        const prevBufs = await loadAllPreviousLayerBuffers();
        if (prevBufs.length > 0) {
          cachedPrevMixBuf = await this.mixAudioBuffers(prevBufs);
          return cachedPrevMixBuf;
        }
        return null;
      };

      const recorderCtrl = this.createRecorderSession({
        canvas: ringCanvas,
        statusEl,
        recordBtn,
        previewBtn,
        accentColor: '#00f2ff',
        getBackingBuffer: getBackingLoopBuffer,
        onCaptured: async ({ decodedBuffer }) => {
          newLayerBuffer = decodedBuffer;
          const prevBuffers = await loadAllPreviousLayerBuffers();
          const allBuffers = [...prevBuffers, newLayerBuffer];

          // Mix all AudioBuffer layers client-side using OfflineAudioContext
          const mixedAudioBuffer = await this.mixAudioBuffers(allBuffers);
          mixedPeaks = this.computeWaveformPeaks(mixedAudioBuffer);
          mixedBlob = this.encodeWavBlob(mixedAudioBuffer, `beat_mix_${chainId}_L${layerNum}.wav`);

          const soloNormalized = await this.mixAudioBuffers([newLayerBuffer]);
          newLayerPeaks = this.computeWaveformPeaks(soloNormalized);
          newLayerBlob = this.encodeWavBlob(soloNormalized, `beat_layer_${chainId}_L${layerNum}.wav`);

          if (previewMixUrl) {
            try { URL.revokeObjectURL(previewMixUrl); } catch (_) {}
          }
          previewMixUrl = URL.createObjectURL(mixedBlob);
          readyBox.style.display = 'flex';
          statusEl.textContent = `Layer #${layerNum} mixed with ${prevBuffers.length} previous layer(s)!`;
          recordBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> <span>Re-record</span>';
        }
      });

      previewBtn.addEventListener('click', () => recorderCtrl.startBackingPreview());
      recordBtn.addEventListener('click', () => recorderCtrl.startRecording());

      auditionBtn.addEventListener('click', async () => {
        if (!previewMixUrl) return;
        const playing = await this.toggleChainPlayback('__layer_preview__', previewMixUrl, {
          loop: true,
          onStop: () => {
            auditionBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Audition Mix</span>';
          }
        });
        auditionBtn.innerHTML = playing
          ? '<i class="fa-solid fa-pause"></i> <span>Pause</span>'
          : '<i class="fa-solid fa-play"></i> <span>Audition Mix</span>';
      });

      submitBtn.addEventListener('click', async () => {
        if (!mixedBlob || isSubmitting) return;
        isSubmitting = true;
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Uploading Mix...</span>';

        try {
          this.stopPlayback();
          const latest = (await this.fetchLatestChain(chainId)) || chain;
          const currentLayers = Array.isArray(latest.layers) ? latest.layers.slice() : [];
          if (latest.status === 'locked' || currentLayers.length >= maxLayers) {
            notify('Another member just locked the final layer!', 'info');
            this.closeActiveModal();
            return;
          }

          await global.ensureSecondaryAuth?.();
          const identity = getIdentity();
          const [uploadedMixUrl, uploadedLayerUrl] = await Promise.all([
            this.uploadAudioBlob(mixedBlob, identity.uid),
            this.uploadAudioBlob(newLayerBlob || mixedBlob, identity.uid)
          ]);

          const newLayerObj = {
            index: currentLayers.length,
            uid: identity.uid,
            name: identity.name,
            avatar: identity.avatar,
            audioUrl: uploadedLayerUrl,
            waveform: newLayerPeaks || mixedPeaks,
            createdAt: Date.now()
          };

          const updatedLayers = [...currentLayers, newLayerObj];
          const isComplete = updatedLayers.length >= maxLayers;
          const nextTurn = isComplete
            ? { uid: null, name: null }
            : pickNextTurn(latest.chatId, updatedLayers.map((l) => l.uid));

          const updatedChain = Object.assign({}, latest, {
            layers: updatedLayers,
            mixedAudioUrl: uploadedMixUrl,
            mixedWaveform: mixedPeaks,
            currentTurn: nextTurn.uid,
            currentTurnName: nextTurn.name,
            status: isComplete ? 'locked' : 'open',
            updatedAt: Date.now()
          });

          await this.persistChain(updatedChain);

          if (isComplete) {
            this.awardCompletionXp(updatedChain);
            if (global.NexGroupChatSuite?.playHypeSound) {
              global.NexGroupChatSuite.playHypeSound('victory');
            }
            notify(`Collab Complete! +${COMPLETION_XP} Synergy XP awarded!`, 'success', 3200);
          } else {
            if (typeof global.playCyberSfx === 'function') global.playCyberSfx('affirm');
            notify(`Layer #${updatedLayers.length} locked! Passed the beat!`, 'success');
          }

          this.closeActiveModal();
        } catch (err) {
          console.error('[NexBeatChain] Layer submit error:', err);
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<i class="fa-solid fa-check"></i> <span>Lock & Pass Beat</span>';
          isSubmitting = false;
          notify('Failed to upload layer: ' + (err?.message || err), 'error');
        }
      });

      const closeFn = () => {
        this.stopPlayback();
        recorderCtrl.destroy();
        if (previewMixUrl) {
          try { URL.revokeObjectURL(previewMixUrl); } catch (_) {}
        }
        modal.remove();
      };

      this.activeModalCleanup = closeFn;
      modal.querySelector('#nexBcLayerClose').addEventListener('click', () => this.closeActiveModal());
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeActiveModal();
      });
    }

    closeActiveModal() {
      if (typeof this.activeModalCleanup === 'function') {
        const fn = this.activeModalCleanup;
        this.activeModalCleanup = null;
        fn();
      }
    }

    // -------------------------------------------------------------------------
    // 3. INTERACTIVE COLLAB CHAT BUBBLE (renderBubble)
    // -------------------------------------------------------------------------
    renderBubble(inputData) {
      const initialData = (inputData && inputData.chainData) ? inputData.chainData : (inputData || {});
      const chainId = initialData.chainId || `beat_${Date.now()}`;
      let chainState = this.mergeRemoteAndLocal(initialData, this.chainsCache[chainId]) || initialData;
      this.chainsCache[chainId] = chainState;

      const card = document.createElement('div');
      card.className = 'nex-bc-card';
      card.dataset.chainId = chainId;

      let loopEnabled = true;
      let currentProgress = 0;
      let waveCanvas = null;
      let waveWrap = null;
      let waveCtx = null;
      let waveW = 240;
      let waveH = 40;
      let cachedPlayedGrad = null;
      let playBtn = null;
      let timeReadout = null;
      let lastRenderedSig = '';

      const syncCanvasSize = () => {
        if (!waveCanvas || !waveWrap) return;
        const measured = waveWrap.clientWidth || 180;
        if (Math.abs(measured - waveW) > 3 || !waveCtx) {
          const dpr = Math.min(global.devicePixelRatio || 1, 2);
          waveW = Math.max(120, measured);
          waveH = 40;
          waveCanvas.width = waveW * dpr;
          waveCanvas.height = waveH * dpr;
          waveCtx = waveCanvas.getContext('2d');
          waveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          cachedPlayedGrad = null;
        }
      };

      const drawWaveform = (progress, freqData = null) => {
        if (!waveCanvas || !waveCtx) return;
        const peaks = Array.isArray(chainState.mixedWaveform) && chainState.mixedWaveform.length > 0
          ? chainState.mixedWaveform
          : [0.3, 0.7, 0.5, 0.9, 0.4, 0.8, 0.6, 0.75, 0.35, 0.85, 0.55, 0.92, 0.45, 0.78, 0.5, 0.88];
        const count = peaks.length;

        waveCtx.clearRect(0, 0, waveW, waveH);

        if (!cachedPlayedGrad) {
          cachedPlayedGrad = waveCtx.createLinearGradient(0, 0, waveW, 0);
          cachedPlayedGrad.addColorStop(0, '#00ff66');
          cachedPlayedGrad.addColorStop(1, '#00f2ff');
        }

        const slotW = waveW / count;
        const barW = Math.max(2, slotW - 1.5);
        const centerY = waveH * 0.5;

        for (let i = 0; i < count; i++) {
          const barPct = i / count;
          const liveBoost = freqData ? (freqData[i % freqData.length] / 255) * 0.35 : 0;
          const amp = Math.min(1, peaks[i] + liveBoost);
          const barH = Math.max(5, amp * (waveH - 8));
          const x = i * slotW;
          const y = centerY - barH * 0.5;

          waveCtx.fillStyle = barPct <= progress ? cachedPlayedGrad : 'rgba(148, 163, 184, 0.32)';
          waveCtx.fillRect(x, y, barW, barH);
        }

        if (progress > 0.005) {
          const headX = Math.max(1, Math.min(waveW - 2, progress * waveW));
          waveCtx.fillStyle = '#ffffff';
          waveCtx.fillRect(headX, 2, 2, waveH - 4);
        }
      };

      const startOrTogglePlay = async (offsetSec = 0) => {
        if (!chainState.mixedAudioUrl) {
          notify('Audio mix is not available for this Beat Chain', 'info');
          return;
        }
        const playing = await this.toggleChainPlayback(chainId, chainState.mixedAudioUrl, {
          loop: loopEnabled,
          offsetSec,
          onTick: (pct, posSec, freqData) => {
            if (!card.isConnected) {
              this.stopPlayback();
              return;
            }
            currentProgress = pct;
            drawWaveform(pct, freqData);
            if (timeReadout) timeReadout.textContent = `${formatSec(posSec)} / 0:04`;
          },
          onStop: () => {
            currentProgress = 0;
            card.classList.remove('is-playing');
            if (playBtn) playBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
            if (timeReadout) timeReadout.textContent = '0:00 / 0:04';
            drawWaveform(0, null);
          }
        });
        card.classList.toggle('is-playing', playing);
        if (playBtn) {
          playBtn.innerHTML = `<i class="fa-solid ${playing ? 'fa-pause' : 'fa-play'}"></i>`;
        }
      };

      const renderContents = () => {
        const layers = Array.isArray(chainState.layers) ? chainState.layers : [];
        const maxLayers = chainState.maxLayers || DEFAULT_MAX_LAYERS;
        const isLocked = chainState.status === 'locked' || layers.length >= maxLayers;
        const isPlaying = this.activePlayback && this.activePlayback.chainId === chainId;

        const sig = `${layers.length}|${maxLayers}|${chainState.status || ''}|${chainState.mixedAudioUrl || ''}|${chainState.currentTurn || ''}|${chainState.title || ''}|${isPlaying ? 1 : 0}`;
        if (sig === lastRenderedSig) return;
        lastRenderedSig = sig;

        if (isLocked) {
          this.awardCompletionXp(Object.assign({}, chainState, { status: 'locked' }));
        }

        const slotItems = [];
        for (let i = 0; i < maxLayers; i++) {
          const layer = layers[i];
          if (layer) {
            const av = sanitizeAvatar(layer.avatar, layer.name);
            slotItems.push(`
              <div class="nex-bc-slot is-filled" title="Layer #${i + 1}: ${escapeHtml(layer.name || 'Operative')}">
                <div class="nex-bc-slot-ring">
                  <img src="${escapeHtml(av)}" alt="${escapeHtml(layer.name || 'Member')}" />
                  <span class="nex-bc-slot-num">#${i + 1}</span>
                </div>
                <span class="nex-bc-slot-name">${escapeHtml((layer.name || 'User').split(' ')[0])}</span>
              </div>
            `);
          } else {
            slotItems.push(`
              <div class="nex-bc-slot is-open" title="Open Layer #${i + 1}">
                <div class="nex-bc-slot-empty"><i class="fa-solid fa-plus"></i></div>
                <span class="nex-bc-slot-name">Open</span>
              </div>
            `);
          }
        }

        const statusBadgeHtml = isLocked
          ? `<span class="nex-bc-badge-complete"><i class="fa-solid fa-trophy"></i> Collab Complete</span>`
          : `<span class="nex-bc-badge-open">${layers.length} / ${maxLayers} Layers</span>`;

        const actionFooterHtml = isLocked
          ? `
            <div class="nex-bc-footer is-complete">
              <span class="nex-bc-xp-pill"><i class="fa-solid fa-bolt"></i> +${COMPLETION_XP} Group XP</span>
              <button type="button" class="nex-bc-download-btn" title="Download Mixed WAV">
                <i class="fa-solid fa-download"></i> <span>Save Mix</span>
              </button>
            </div>
          `
          : `
            <div class="nex-bc-footer">
              <span class="nex-bc-turn-hint">
                <i class="fa-solid fa-arrow-turn-down"></i>
                ${chainState.currentTurnName ? `Next: ${escapeHtml(chainState.currentTurnName)}` : 'Open Turn'}
              </span>
              <button type="button" class="nex-bc-add-layer-btn">
                <i class="fa-solid fa-plus"></i> Add Your 4s Layer
              </button>
            </div>
          `;

        card.classList.toggle('is-locked', isLocked);
        card.classList.toggle('is-playing', Boolean(isPlaying));

        card.innerHTML = `
          <div class="nex-bc-card-header">
            <div class="nex-bc-card-title">
              <i class="fa-solid fa-compact-disc nex-bc-disc-icon"></i>
              <div>
                <strong>${escapeHtml(chainState.title || 'Pass The Beat')}</strong>
                <small>${chainState.bpm || BPM} BPM • ${chainState.durationSec || LOOP_DURATION_SEC}s Loop</small>
              </div>
            </div>
            ${statusBadgeHtml}
          </div>

          <div class="nex-bc-slots-row">
            ${slotItems.join('')}
          </div>

          <div class="nex-bc-player-bar">
            <button type="button" class="nex-bc-play-btn" aria-label="Play or Pause Beat Chain">
              <i class="fa-solid ${isPlaying ? 'fa-pause' : 'fa-play'}"></i>
            </button>
            <div class="nex-bc-wave-wrap">
              <canvas class="nex-bc-wave-canvas"></canvas>
            </div>
            <span class="nex-bc-time-readout">0:00 / 0:04</span>
            <button type="button" class="nex-bc-loop-btn ${loopEnabled ? 'active' : ''}" title="Toggle Loop">
              <i class="fa-solid fa-repeat"></i>
            </button>
          </div>

          ${actionFooterHtml}
        `;

        // Setup waveform canvas once per render
        waveCanvas = card.querySelector('.nex-bc-wave-canvas');
        waveWrap = card.querySelector('.nex-bc-wave-wrap');
        if (waveCanvas && waveWrap) {
          waveCtx = null;
          syncCanvasSize();
          drawWaveform(currentProgress, null);

          waveCanvas.addEventListener('pointerdown', async (e) => {
            e.stopPropagation();
            const rect = waveCanvas.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            currentProgress = ratio;
            drawWaveform(ratio, null);
            if (this.activePlayback && this.activePlayback.chainId === chainId) {
              this.stopPlayback();
              await startOrTogglePlay(ratio * LOOP_DURATION_SEC);
            }
          });
        }

        playBtn = card.querySelector('.nex-bc-play-btn');
        timeReadout = card.querySelector('.nex-bc-time-readout');
        const loopBtn = card.querySelector('.nex-bc-loop-btn');
        const addBtn = card.querySelector('.nex-bc-add-layer-btn');
        const dlBtn = card.querySelector('.nex-bc-download-btn');

        if (playBtn) {
          playBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            startOrTogglePlay(0);
          });
        }

        if (loopBtn) {
          loopBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            loopEnabled = !loopEnabled;
            loopBtn.classList.toggle('active', loopEnabled);
            if (this.activePlayback && this.activePlayback.chainId === chainId) {
              this.activePlayback.loop = loopEnabled;
              if (this.activePlayback.source) this.activePlayback.source.loop = loopEnabled;
              if (this.activePlayback.audioEl) this.activePlayback.audioEl.loop = loopEnabled;
            }
          });
        }

        if (addBtn) {
          addBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.addLayerModal(chainId);
          });
        }

        if (dlBtn) {
          dlBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!chainState.mixedAudioUrl) return;
            const a = document.createElement('a');
            a.href = chainState.mixedAudioUrl;
            a.download = `${(chainState.title || 'beat_chain').replace(/[^a-zA-Z0-9_-]/g, '_')}.wav`;
            document.body.appendChild(a);
            a.click();
            a.remove();
          });
        }
      };

      renderContents();

      // Live updates from Firestore + local custom events, auto-cleaning up once unmounted
      let unsubFs = null;
      const onLocalUpdate = (ev) => {
        if (!card.isConnected) {
          cleanupListeners();
          return;
        }
        const incoming = ev?.detail;
        if (incoming && incoming.chainId === chainId) {
          chainState = this.mergeRemoteAndLocal(incoming, chainState);
          renderContents();
        }
      };

      const cleanupListeners = () => {
        global.removeEventListener('nexchat:beat_chain_updated', onLocalUpdate);
        if (typeof unsubFs === 'function') {
          try { unsubFs(); } catch (_) {}
          unsubFs = null;
        }
      };

      global.addEventListener('nexchat:beat_chain_updated', onLocalUpdate);
      unsubFs = this.subscribeChain(chainId, (updated) => {
        if (!card.isConnected) {
          cleanupListeners();
          return;
        }
        chainState = updated;
        renderContents();
      });

      // Defer one resize redraw so mounted container width is exact
      requestAnimationFrame(() => {
        if (card.isConnected) {
          syncCanvasSize();
          drawWaveform(currentProgress, null);
        }
      });

      return card;
    }

    // -------------------------------------------------------------------------
    // ATTACHMENT HUB QUICK LAUNCH & SCOPED FALLBACK STYLES
    // -------------------------------------------------------------------------
    injectHubAction() {
      const hub = document.getElementById('attachmentPopupHub');
      if (hub && !document.getElementById('hubActionBeatChain')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'attach-hub-item';
        btn.id = 'hubActionBeatChain';
        btn.innerHTML = `
          <div class="attach-hub-icon" style="color: #00ff66;"><i class="fa-solid fa-compact-disc"></i></div>
          <span>Pass The Beat</span>
        `;
        btn.addEventListener('click', () => {
          hub.style.display = 'none';
          this.openStartModal();
        });
        hub.appendChild(btn);
      }
    }

    injectStyles() {
      if (document.getElementById('nex-beat-chain-styles')) return;
      const style = document.createElement('style');
      style.id = 'nex-beat-chain-styles';
      style.textContent = `
        .nex-bc-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 100040;
          background: rgba(4, 8, 18, 0.88);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 12px;
          box-sizing: border-box;
        }
        .nex-bc-modal {
          width: 100%;
          max-width: 440px;
          max-height: 92vh;
          overflow-y: auto;
          background: linear-gradient(165deg, #0f172a 0%, #090d16 100%);
          border: 1px solid rgba(0, 255, 102, 0.28);
          border-radius: 18px;
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.65), 0 0 28px rgba(0, 242, 255, 0.12);
          color: #f8fafc;
          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          box-sizing: border-box;
        }
        .nex-bc-modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 14px 16px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        }
        .nex-bc-title-group {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }
        .nex-bc-title-group h3 {
          margin: 0;
          font-size: 15px;
          font-weight: 800;
          color: #ffffff;
        }
        .nex-bc-title-group p {
          margin: 2px 0 0;
          font-size: 11.5px;
          color: #94a3b8;
        }
        .nex-bc-icon-badge {
          width: 36px;
          height: 36px;
          border-radius: 10px;
          background: rgba(0, 255, 102, 0.14);
          border: 1px solid rgba(0, 255, 102, 0.38);
          color: #00ff66;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 16px;
          flex-shrink: 0;
        }
        .nex-bc-close-btn {
          width: 32px;
          height: 32px;
          border-radius: 9px;
          background: rgba(255, 255, 255, 0.07);
          border: 1px solid rgba(255, 255, 255, 0.12);
          color: #cbd5e1;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .nex-bc-modal-body {
          padding: 14px 16px 18px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .nex-bc-field-row {
          display: flex;
          gap: 10px;
          align-items: flex-end;
        }
        .nex-bc-field label {
          display: block;
          font-size: 11px;
          font-weight: 700;
          color: #94a3b8;
          text-transform: uppercase;
          margin-bottom: 4px;
        }
        .nex-bc-input, .nex-bc-select {
          width: 100%;
          box-sizing: border-box;
          background: rgba(15, 23, 42, 0.9);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 9px;
          color: #f8fafc;
          padding: 8px 10px;
          font-size: 12.5px;
          outline: none;
        }
        .nex-bc-section-label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 11px;
          font-weight: 700;
          color: #cbd5e1;
          text-transform: uppercase;
        }
        .nex-bc-chip-clear {
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #cbd5e1;
          border-radius: 999px;
          padding: 3px 9px;
          font-size: 10.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .nex-bc-chip-clear.active {
          background: rgba(244, 63, 94, 0.18);
          border-color: #f43f5e;
          color: #fda4af;
        }
        .nex-bc-preset-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }
        .nex-bc-preset-btn {
          display: flex;
          align-items: center;
          gap: 8px;
          text-align: left;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 10px;
          padding: 8px 10px;
          color: #f8fafc;
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease;
        }
        .nex-bc-preset-btn i {
          color: var(--bc-accent, #00ff66);
          font-size: 15px;
          flex-shrink: 0;
        }
        .nex-bc-preset-btn strong {
          display: block;
          font-size: 11.5px;
          line-height: 1.2;
        }
        .nex-bc-preset-btn small {
          display: block;
          font-size: 10px;
          color: #94a3b8;
        }
        .nex-bc-preset-btn.active {
          background: rgba(0, 255, 102, 0.12);
          border-color: var(--bc-accent, #00ff66);
          box-shadow: 0 0 14px rgba(0, 255, 102, 0.14);
        }
        .nex-bc-recorder-stage {
          background: rgba(2, 6, 23, 0.65);
          border: 1px solid rgba(255, 255, 255, 0.08);
          border-radius: 14px;
          padding: 14px 12px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
        }
        .nex-bc-ring-canvas {
          width: 168px;
          height: 168px;
          display: block;
        }
        .nex-bc-status-text {
          font-size: 12px;
          color: #cbd5e1;
          text-align: center;
          line-height: 1.35;
        }
        .nex-bc-controls-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: center;
          gap: 8px;
        }
        .nex-bc-btn-record, .nex-bc-btn-primary, .nex-bc-btn-secondary, .nex-bc-btn-ghost {
          border-radius: 10px;
          padding: 8px 13px;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          border: none;
          white-space: nowrap;
        }
        .nex-bc-btn-record {
          background: linear-gradient(135deg, #f43f5e, #e11d48);
          color: #ffffff;
          box-shadow: 0 4px 16px rgba(244, 63, 94, 0.35);
        }
        .nex-bc-btn-record.is-recording {
          animation: nexBcPulse 1s infinite;
        }
        .nex-bc-btn-primary {
          background: linear-gradient(135deg, #00ff66, #00d4ff);
          color: #050a14;
          font-weight: 800;
        }
        .nex-bc-btn-secondary {
          background: rgba(0, 242, 255, 0.14);
          border: 1px solid rgba(0, 242, 255, 0.35);
          color: #00f2ff;
        }
        .nex-bc-btn-ghost {
          background: rgba(255, 255, 255, 0.07);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #e2e8f0;
        }
        .nex-bc-ready-box {
          background: rgba(0, 255, 102, 0.08);
          border: 1px solid rgba(0, 255, 102, 0.3);
          border-radius: 12px;
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .nex-bc-ready-info {
          display: flex;
          align-items: center;
          gap: 7px;
          font-size: 12px;
          font-weight: 700;
          color: #e2e8f0;
        }
        .nex-bc-ready-actions {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 8px;
        }
        .nex-bc-prev-layers-strip {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .nex-bc-mini-contrib {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 999px;
          padding: 3px 8px 3px 4px;
          font-size: 11px;
          color: #e2e8f0;
        }
        .nex-bc-mini-contrib img {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          object-fit: cover;
        }

        /* Interactive Chat Bubble Card */
        .nex-bc-card {
          width: 100%;
          max-width: 332px;
          min-width: 248px;
          box-sizing: border-box;
          background: linear-gradient(155deg, rgba(15, 23, 42, 0.96) 0%, rgba(9, 14, 28, 0.98) 100%);
          border: 1px solid rgba(0, 242, 255, 0.3);
          border-radius: 16px;
          padding: 12px;
          color: #f8fafc;
          box-shadow: 0 8px 26px rgba(0, 0, 0, 0.42);
          display: flex;
          flex-direction: column;
          gap: 10px;
          font-family: system-ui, -apple-system, sans-serif;
        }
        .nex-bc-card.is-locked {
          border-color: rgba(250, 204, 21, 0.48);
          box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45), 0 0 18px rgba(250, 204, 21, 0.12);
        }
        .nex-bc-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .nex-bc-card-title {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
        }
        .nex-bc-disc-icon {
          font-size: 20px;
          color: #00ff66;
          flex-shrink: 0;
        }
        .nex-bc-card.is-playing .nex-bc-disc-icon {
          animation: nexBcSpin 2s linear infinite;
          color: #00f2ff;
        }
        .nex-bc-card-title strong {
          display: block;
          font-size: 13px;
          font-weight: 800;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .nex-bc-card-title small {
          display: block;
          font-size: 10.5px;
          color: #94a3b8;
        }
        .nex-bc-badge-open, .nex-bc-badge-complete {
          font-size: 10.5px;
          font-weight: 800;
          padding: 3px 8px;
          border-radius: 999px;
          white-space: nowrap;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .nex-bc-badge-open {
          background: rgba(0, 242, 255, 0.14);
          border: 1px solid rgba(0, 242, 255, 0.35);
          color: #00f2ff;
        }
        .nex-bc-badge-complete {
          background: rgba(250, 204, 21, 0.16);
          border: 1px solid rgba(250, 204, 21, 0.48);
          color: #facc15;
        }
        .nex-bc-slots-row {
          display: flex;
          align-items: flex-start;
          gap: 8px;
          overflow-x: auto;
          padding-bottom: 2px;
        }
        .nex-bc-slot {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 3px;
          min-width: 44px;
        }
        .nex-bc-slot-ring {
          position: relative;
          width: 34px;
          height: 34px;
          border-radius: 50%;
          padding: 1.5px;
          background: linear-gradient(135deg, #00ff66, #00f2ff);
        }
        .nex-bc-slot-ring img {
          width: 100%;
          height: 100%;
          border-radius: 50%;
          object-fit: cover;
          display: block;
        }
        .nex-bc-slot-num {
          position: absolute;
          bottom: -3px;
          right: -4px;
          background: #0f172a;
          border: 1px solid #00ff66;
          color: #00ff66;
          font-size: 8.5px;
          font-weight: 800;
          padding: 0 3px;
          border-radius: 6px;
        }
        .nex-bc-slot-empty {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: 1.5px dashed rgba(148, 163, 184, 0.45);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #64748b;
          font-size: 11px;
        }
        .nex-bc-slot-name {
          font-size: 9.5px;
          color: #cbd5e1;
          max-width: 48px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .nex-bc-player-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 12px;
          padding: 6px 8px;
        }
        .nex-bc-play-btn {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background: linear-gradient(135deg, #00ff66, #00d4ff);
          color: #050a14;
          border: none;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 12px;
          flex-shrink: 0;
        }
        .nex-bc-wave-wrap {
          flex: 1 1 auto;
          min-width: 72px;
          height: 40px;
          display: flex;
          align-items: center;
        }
        .nex-bc-wave-canvas {
          width: 100%;
          height: 40px;
          display: block;
          cursor: pointer;
        }
        .nex-bc-time-readout {
          font-size: 10px;
          font-weight: 700;
          color: #cbd5e1;
          white-space: nowrap;
          flex-shrink: 0;
          font-variant-numeric: tabular-nums;
        }
        .nex-bc-loop-btn {
          width: 26px;
          height: 26px;
          border-radius: 8px;
          background: transparent;
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #64748b;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 11px;
          flex-shrink: 0;
        }
        .nex-bc-loop-btn.active {
          color: #00f2ff;
          border-color: rgba(0, 242, 255, 0.45);
          background: rgba(0, 242, 255, 0.12);
        }
        .nex-bc-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .nex-bc-turn-hint {
          font-size: 11px;
          color: #94a3b8;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .nex-bc-add-layer-btn {
          background: linear-gradient(135deg, #00ff66, #00d4ff);
          color: #050a14;
          border: none;
          border-radius: 10px;
          padding: 7px 12px;
          font-size: 11.5px;
          font-weight: 800;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          white-space: nowrap;
          margin-left: auto;
        }
        .nex-bc-xp-pill {
          background: rgba(0, 255, 102, 0.14);
          border: 1px solid rgba(0, 255, 102, 0.35);
          color: #00ff66;
          font-size: 11px;
          font-weight: 800;
          padding: 4px 9px;
          border-radius: 999px;
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .nex-bc-download-btn {
          background: rgba(255, 255, 255, 0.08);
          border: 1px solid rgba(255, 255, 255, 0.16);
          color: #f8fafc;
          border-radius: 9px;
          padding: 6px 10px;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          margin-left: auto;
        }
        .nex-bc-toast {
          position: fixed;
          bottom: 84px;
          left: 50%;
          transform: translateX(-50%);
          z-index: 100090;
          background: #0f172a;
          border: 1px solid #00f2ff;
          color: #f8fafc;
          padding: 9px 15px;
          border-radius: 999px;
          font-size: 12.5px;
          font-weight: 700;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
        }
        .nex-bc-toast.is-error { border-color: #f43f5e; color: #fecdd3; }
        .nex-bc-toast.is-success { border-color: #00ff66; color: #bbf7d0; }
        @keyframes nexBcSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes nexBcPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(244, 63, 94, 0.55); }
          50% { box-shadow: 0 0 0 8px rgba(244, 63, 94, 0); }
        }
      `;
      document.head.appendChild(style);
    }
  }

  global.NexBeatChain = new NexBeatChainEngine();
})(typeof window !== 'undefined' ? window : globalThis);
