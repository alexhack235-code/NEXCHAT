/**
 * NEXCHAT - CAPTION ROULETTE (Co-Op Meme Factory)
 * ============================================================================
 * Feature #3: Real-time multiplayer meme captioning & voting game in chat.
 *
 * Capabilities:
 * - 20 zero-CDN procedural HTML5 Canvas 2D meme templates (0 KB external images)
 * - openStartModal(): pick or shuffle templates + launch 60s blind round in
 *   Firestore `meme_rounds/{roundId}` and dispatch interactive card to chat
 * - renderBubble(roundData): live Firestore `onSnapshot` reactive card:
 *     Phase 1 ('open'): 60s countdown + blind secret caption input + Host Reveal
 *     Phase 2 ('reveal'): stacked selectable captions over Canvas preview + 15s vote
 *     Phase 3 ('done'): winning caption + @winner badge drawn directly onto <canvas>
 *       in classic outlined Impact typography, +50 XP via NexGroupChatSuite, and
 *       1-tap Download Meme PNG (`canvas.toDataURL('image/png')`)
 */

(function () {
  'use strict';

  const CACHE_KEY = 'nex_caption_roulette_rounds';
  const XP_AWARDED_KEY = 'nex_caption_roulette_xp_awarded';
  const SYNC_CHANNEL_NAME = 'nex_caption_roulette_sync';
  const LOGICAL_W = 640;
  const LOGICAL_H = 440;
  const DEFAULT_ROUND_SECONDS = 60;
  const VOTE_DURATION_SECONDS = 15;

  // ===========================================================================
  // UTILITY HELPERS
  // ===========================================================================

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeFieldKey(uid) {
    const clean = String(uid || 'anon').replace(/[^A-Za-z0-9_-]/g, '_');
    return clean || 'anon';
  }

  function getStableGuestSuffix() {
    try {
      let id = localStorage.getItem('nex_cr_guest_id');
      if (!id) {
        id = Math.random().toString(36).slice(2, 8);
        localStorage.setItem('nex_cr_guest_id', id);
      }
      return id;
    } catch (_) {
      return 'local';
    }
  }

  function getMyUid() {
    if (window.isSecondaryProjectConfigured && window.secondaryDb && window.secondaryDb !== window.db) {
      if (window.secondaryAuth?.currentUser?.uid) return String(window.secondaryAuth.currentUser.uid);
      window.ensureSecondaryAuth?.().catch?.(() => {});
    }
    if (window.myUID) return String(window.myUID);
    if (window.firebaseAuth && window.firebaseAuth.currentUser && window.firebaseAuth.currentUser.uid) {
      return String(window.firebaseAuth.currentUser.uid);
    }
    if (window.auth && window.auth.currentUser && window.auth.currentUser.uid) {
      return String(window.auth.currentUser.uid);
    }
    try {
      const lsUid = localStorage.getItem('myUID') || localStorage.getItem('auth_uid');
      if (lsUid) return String(lsUid);
      const u = JSON.parse(localStorage.getItem('nexchat_user') || 'null');
      if (u && u.uid) return String(u.uid);
    } catch (_) {}
    return 'guest_' + getStableGuestSuffix();
  }

  function getMyName() {
    const raw =
      window.myUsername ||
      window.currentUsername ||
      window.currentUserName ||
      (window.firebaseAuth && window.firebaseAuth.currentUser && window.firebaseAuth.currentUser.displayName) ||
      (window.auth && window.auth.currentUser && window.auth.currentUser.displayName) ||
      (function () {
        try {
          return (
            localStorage.getItem('myUsername') ||
            localStorage.getItem('auth_name') ||
            localStorage.getItem('auth_username') ||
            ''
          );
        } catch (_) {
          return '';
        }
      })() ||
      'Operative';
    return String(raw).trim().replace(/^@/, '') || 'Operative';
  }

  function getActiveChatId() {
    return String(
      window.currentChatUser ||
      window.currentChatUserId ||
      window.currentGroupId ||
      (function () {
        try { return localStorage.getItem('selected_chat_id') || ''; } catch (_) { return ''; }
      })() ||
      'global_room'
    );
  }

  function notify(msg, type = 'info', duration = 2600) {
    if (typeof window.showNotif === 'function') {
      window.showNotif(msg, type, duration);
    } else {
      console.log(`[CaptionRoulette:${type}] ${msg}`);
    }
  }

  function toMillis(val) {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val.toDate === 'function') return val.toDate().getTime();
    const parsed = new Date(val).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function phaseRank(state) {
    if (state === 'done') return 3;
    if (state === 'reveal') return 2;
    return 1;
  }

  // ===========================================================================
  // PROCEDURAL WEB AUDIO SYNTHESIZER (ZERO EXTERNAL ASSETS)
  // ===========================================================================

  let _audioCtx = null;
  function playTone(kind) {
    try {
      if (kind === 'victory' && window.NexGroupChatSuite && typeof window.NexGroupChatSuite.playHypeSound === 'function') {
        window.NexGroupChatSuite.playHypeSound('victory');
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!_audioCtx) _audioCtx = new AudioCtx();
      if (_audioCtx.state === 'suspended') {
        _audioCtx.resume().catch(() => {});
      }
      const now = _audioCtx.currentTime;
      const seq =
        kind === 'victory'
          ? [392.0, 523.25, 659.25, 783.99]
          : kind === 'reveal'
            ? [329.63, 440.0, 587.33]
            : kind === 'vote'
              ? [659.25, 880.0]
              : [440.0, 554.37];

      seq.forEach((freq, i) => {
        const osc = _audioCtx.createOscillator();
        const gain = _audioCtx.createGain();
        osc.type = kind === 'victory' ? 'triangle' : 'sine';
        const t = now + i * 0.065;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.14, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(gain);
        gain.connect(_audioCtx.destination);
        osc.start(t);
        osc.stop(t + 0.2);
      });
    } catch (_) {}
  }

  // ===========================================================================
  // PROCEDURAL CANVAS DRAWING PRIMITIVES (0 KB EXTERNAL IMAGES)
  // ===========================================================================

  function rr(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function fillGradientBg(ctx, w, h, c1, c2, vertical = true) {
    const g = vertical ? ctx.createLinearGradient(0, 0, 0, h) : ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function drawStarburst(ctx, cx, cy, spikes, outerR, innerR, color) {
    ctx.save();
    ctx.beginPath();
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.moveTo(cx, cy - outerR);
    for (let i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
      rot += step;
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function drawPanelTag(ctx, x, y, text, bg = 'rgba(0,0,0,0.72)', fg = '#ffffff') {
    ctx.save();
    ctx.font = '800 15px "Segoe UI", Arial, sans-serif';
    const padX = 10;
    const metrics = ctx.measureText(text);
    const bw = metrics.width + padX * 2;
    const bh = 26;
    rr(ctx, x, y, bw, bh, 7);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + padX, y + bh / 2 + 0.5);
    ctx.restore();
  }

  function drawCartoonFace(ctx, cx, cy, r, opts = {}) {
    const skin = opts.skin || '#fde68a';
    const outline = opts.outline || '#0f172a';
    const brow = opts.brow || 'neutral'; // 'neutral' | 'angry' | 'sad' | 'raised' | 'smug'
    const mouth = opts.mouth || 'smile'; // 'smile' | 'smirk' | 'frown' | 'open' | 'o' | 'flat' | 'scream'
    const eyes = opts.eyes || 'normal'; // 'normal' | 'wide' | 'squint' | 'shades' | 'laser' | 'closed' | 'side'

    ctx.save();
    // Head
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.lineWidth = Math.max(3, r * 0.08);
    ctx.strokeStyle = outline;
    ctx.stroke();

    const eyeY = cy - r * 0.14;
    const eyeDX = r * 0.34;
    const eyeR = r * 0.14;

    // Eyes
    if (eyes === 'shades') {
      ctx.fillStyle = '#090d16';
      rr(ctx, cx - eyeDX - eyeR * 1.4, eyeY - eyeR * 0.9, eyeR * 2.5, eyeR * 1.8, 4);
      ctx.fill();
      rr(ctx, cx + eyeDX - eyeR * 1.1, eyeY - eyeR * 0.9, eyeR * 2.5, eyeR * 1.8, 4);
      ctx.fill();
      ctx.fillRect(cx - eyeR * 0.4, eyeY - eyeR * 0.4, eyeR * 0.8, 4);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - eyeDX - eyeR * 0.7, eyeY - eyeR * 0.3);
      ctx.lineTo(cx - eyeDX + eyeR * 0.3, eyeY + eyeR * 0.3);
      ctx.moveTo(cx + eyeDX - eyeR * 0.5, eyeY - eyeR * 0.3);
      ctx.lineTo(cx + eyeDX + eyeR * 0.5, eyeY + eyeR * 0.3);
      ctx.stroke();
    } else if (eyes === 'closed') {
      ctx.strokeStyle = outline;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      [-1, 1].forEach(side => {
        ctx.beginPath();
        ctx.arc(cx + side * eyeDX, eyeY, eyeR * 0.9, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      });
    } else if (eyes === 'squint') {
      ctx.strokeStyle = outline;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      [-1, 1].forEach(side => {
        const ex = cx + side * eyeDX;
        ctx.beginPath();
        ctx.moveTo(ex - eyeR, eyeY);
        ctx.lineTo(ex + eyeR, eyeY);
        ctx.stroke();
      });
    } else {
      [-1, 1].forEach(side => {
        const ex = cx + side * eyeDX;
        const rad = eyes === 'wide' ? eyeR * 1.35 : eyeR;
        ctx.beginPath();
        ctx.arc(ex, eyeY, rad, 0, Math.PI * 2);
        ctx.fillStyle = eyes === 'laser' ? '#ef4444' : '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = outline;
        ctx.stroke();

        const pxOffset = eyes === 'side' ? rad * 0.42 : 0;
        ctx.beginPath();
        ctx.arc(ex + pxOffset, eyeY, rad * (eyes === 'wide' ? 0.35 : 0.48), 0, Math.PI * 2);
        ctx.fillStyle = eyes === 'laser' ? '#fef08a' : '#0f172a';
        ctx.fill();

        if (eyes === 'laser') {
          ctx.save();
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(ex, eyeY);
          ctx.lineTo(ex + side * r * 1.5, eyeY + r * 0.9);
          ctx.stroke();
          ctx.restore();
        }
      });
    }

    // Brows
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(3, r * 0.08);
    ctx.lineCap = 'round';
    if (brow === 'angry') {
      ctx.beginPath();
      ctx.moveTo(cx - eyeDX - eyeR, eyeY - eyeR * 1.7);
      ctx.lineTo(cx - eyeDX + eyeR, eyeY - eyeR * 0.9);
      ctx.moveTo(cx + eyeDX + eyeR, eyeY - eyeR * 1.7);
      ctx.lineTo(cx + eyeDX - eyeR, eyeY - eyeR * 0.9);
      ctx.stroke();
    } else if (brow === 'sad') {
      ctx.beginPath();
      ctx.moveTo(cx - eyeDX - eyeR, eyeY - eyeR * 1.0);
      ctx.lineTo(cx - eyeDX + eyeR, eyeY - eyeR * 1.7);
      ctx.moveTo(cx + eyeDX + eyeR, eyeY - eyeR * 1.0);
      ctx.lineTo(cx + eyeDX - eyeR, eyeY - eyeR * 1.7);
      ctx.stroke();
    } else if (brow === 'raised') {
      ctx.beginPath();
      ctx.arc(cx - eyeDX, eyeY - eyeR * 1.5, eyeR, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + eyeDX - eyeR, eyeY - eyeR * 1.4);
      ctx.lineTo(cx + eyeDX + eyeR, eyeY - eyeR * 1.4);
      ctx.stroke();
    }

    // Mouth
    const my = cy + r * 0.38;
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(3, r * 0.08);
    if (mouth === 'smile') {
      ctx.beginPath();
      ctx.arc(cx, my - r * 0.08, r * 0.32, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else if (mouth === 'smirk') {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.24, my + r * 0.05);
      ctx.quadraticCurveTo(cx + r * 0.08, my + r * 0.14, cx + r * 0.32, my - r * 0.1);
      ctx.stroke();
    } else if (mouth === 'frown') {
      ctx.beginPath();
      ctx.arc(cx, my + r * 0.25, r * 0.28, 1.18 * Math.PI, 1.82 * Math.PI);
      ctx.stroke();
    } else if (mouth === 'o') {
      ctx.beginPath();
      ctx.ellipse(cx, my + r * 0.04, r * 0.15, r * 0.22, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#7f1d1d';
      ctx.fill();
      ctx.stroke();
    } else if (mouth === 'scream' || mouth === 'open') {
      ctx.beginPath();
      ctx.ellipse(cx, my + r * 0.02, r * 0.34, r * 0.22, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#991b1b';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f87171';
      ctx.beginPath();
      ctx.ellipse(cx, my + r * 0.14, r * 0.16, r * 0.08, 0, 0, Math.PI);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.24, my);
      ctx.lineTo(cx + r * 0.24, my);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawSweatDrop(ctx, x, y, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.quadraticCurveTo(11, 2, 10, 8);
    ctx.arc(0, 8, 10, 0, Math.PI);
    ctx.quadraticCurveTo(-11, 2, 0, -14);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(-3, 7, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ===========================================================================
  // 20 ZERO-CDN PROCEDURAL MEME TEMPLATES (640 x 440 LOGICAL CANVAS)
  // ===========================================================================

  const MEME_TEMPLATES = [
    {
      id: 'drake_choice',
      title: 'Nah / Yeah Choice',
      category: 'Reaction Split',
      hint: 'Use "top | bottom" or a classic contrast',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        // Top Panel (Nope)
        fillGradientBg(ctx, w, h / 2, '#2d132c', '#801336', false);
        // Bottom Panel (Yep)
        ctx.save();
        ctx.translate(0, h / 2);
        fillGradientBg(ctx, w, h / 2, '#064e3b', '#047857', false);
        ctx.restore();

        // Divider
        ctx.fillStyle = '#050811';
        ctx.fillRect(0, h / 2 - 4, w, 8);
        ctx.fillRect(265, 0, 6, h);

        // Top Character (Waving Away)
        ctx.fillStyle = '#f97316';
        rr(ctx, 50, 125, 130, 95, 28);
        ctx.fill();
        drawCartoonFace(ctx, 115, 92, 46, { skin: '#d97706', brow: 'angry', eyes: 'squint', mouth: 'frown' });
        // Reject Hand
        ctx.fillStyle = '#d97706';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 3;
        rr(ctx, 182, 92, 44, 56, 12);
        ctx.fill();
        ctx.stroke();
        drawPanelTag(ctx, 290, 96, 'NAH...', 'rgba(239,68,68,0.85)');

        // Bottom Character (Approving Point)
        ctx.fillStyle = '#f59e0b';
        rr(ctx, 50, 345, 130, 95, 28);
        ctx.fill();
        drawCartoonFace(ctx, 115, 312, 46, { skin: '#d97706', eyes: 'shades', mouth: 'smile' });
        // Pointing Finger
        ctx.fillStyle = '#d97706';
        rr(ctx, 178, 324, 56, 20, 10);
        ctx.fill();
        ctx.stroke();
        drawPanelTag(ctx, 290, 314, 'YEAH!', 'rgba(16,185,129,0.9)');
      }
    },
    {
      id: 'galaxy_brain',
      title: '4-Tier Galaxy Brain',
      category: 'Brain Tiers',
      hint: 'Escalate a simple idea into cosmic madness',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#050816', '#1e1b4b', true);
        const tiers = [
          { label: 'SMALL BRAIN', glow: '#64748b', brainR: 12, rays: 0 },
          { label: 'LIT SYNAPSE', glow: '#38bdf8', brainR: 22, rays: 6 },
          { label: 'LASER GENIUS', glow: '#c084fc', brainR: 30, rays: 12 },
          { label: 'COSMIC ASCENDED', glow: '#00ff66', brainR: 38, rays: 20 }
        ];
        const rowH = h / 4;
        tiers.forEach((t, idx) => {
          const y0 = idx * rowH;
          ctx.fillStyle = idx % 2 === 0 ? 'rgba(15,23,42,0.75)' : 'rgba(30,41,59,0.65)';
          ctx.fillRect(0, y0, w, rowH - 3);
          ctx.fillStyle = t.glow;
          ctx.fillRect(0, y0 + rowH - 3, w, 3);

          const bx = 510, by = y0 + rowH / 2;
          if (t.rays > 0) {
            ctx.save();
            ctx.strokeStyle = t.glow;
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = 2.5;
            for (let r = 0; r < t.rays; r++) {
              const ang = (Math.PI * 2 * r) / t.rays;
              ctx.beginPath();
              ctx.moveTo(bx + Math.cos(ang) * 14, by + Math.sin(ang) * 14);
              ctx.lineTo(bx + Math.cos(ang) * 72, by + Math.sin(ang) * 48);
              ctx.stroke();
            }
            ctx.restore();
          }
          // Head silhouette
          ctx.beginPath();
          ctx.arc(bx, by, 38, 0, Math.PI * 2);
          ctx.fillStyle = '#0f172a';
          ctx.fill();
          ctx.strokeStyle = t.glow;
          ctx.lineWidth = 3;
          ctx.stroke();
          // Glowing brain
          const radG = ctx.createRadialGradient(bx, by - 4, 2, bx, by - 4, t.brainR);
          radG.addColorStop(0, '#ffffff');
          radG.addColorStop(0.5, t.glow);
          radG.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = radG;
          ctx.beginPath();
          ctx.arc(bx, by - 4, t.brainR, 0, Math.PI * 2);
          ctx.fill();

          drawPanelTag(ctx, 22, by - 13, `${idx + 1}. ${t.label}`, 'rgba(15,23,42,0.85)', t.glow);
        });
      }
    },
    {
      id: 'this_is_fine',
      title: 'Everything Is Fine',
      category: 'Classic Chaos',
      hint: 'When chaos erupts and you stay chill',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#450a0a', '#7c2d12', true);
        // Back flames
        for (let i = 0; i < 14; i++) {
          const fx = i * 52;
          const fh = 150 + (i % 3) * 55;
          ctx.beginPath();
          ctx.moveTo(fx - 20, h);
          ctx.quadraticCurveTo(fx + 10, h - fh, fx + 28, h - fh + 30);
          ctx.quadraticCurveTo(fx + 50, h - fh * 0.5, fx + 65, h);
          ctx.fillStyle = i % 2 === 0 ? '#f97316' : '#facc15';
          ctx.globalAlpha = 0.82;
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        // Table
        ctx.fillStyle = '#78350f';
        ctx.fillRect(0, 325, w, 115);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 4;
        ctx.strokeRect(-4, 325, w + 8, 118);

        // Pup/Bot Body + Bowler Hat
        ctx.fillStyle = '#f59e0b';
        rr(ctx, 210, 220, 120, 115, 32);
        ctx.fill();
        ctx.stroke();
        drawCartoonFace(ctx, 270, 200, 56, { skin: '#fbbf24', eyes: 'normal', mouth: 'smile' });
        // Hat
        ctx.fillStyle = '#1e293b';
        rr(ctx, 214, 144, 112, 16, 8);
        ctx.fill();
        rr(ctx, 232, 108, 76, 40, 16);
        ctx.fill();
        // Coffee Mug
        ctx.fillStyle = '#ffffff';
        rr(ctx, 338, 272, 46, 52, 6);
        ctx.fill();
        ctx.stroke();
        // Speech Bubble
        ctx.fillStyle = '#ffffff';
        rr(ctx, 392, 150, 195, 58, 18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.font = '900 22px Impact, "Arial Black", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('THIS IS FINE.', 490, 187);
      }
    },
    {
      id: 'screaming_cat',
      title: 'Screaming at Cyber Cat',
      category: 'Argument',
      hint: 'Accusation on left, unbothered cat on right',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        // Left chaotic scream panel
        fillGradientBg(ctx, w / 2, h, '#7f1d1d', '#dc2626', true);
        // Right calm dinner panel
        ctx.save();
        ctx.translate(w / 2, 0);
        fillGradientBg(ctx, w / 2, h, '#0f172a', '#1e293b', true);
        ctx.restore();
        ctx.fillStyle = '#000';
        ctx.fillRect(w / 2 - 4, 0, 8, h);

        // Left screaming character
        ctx.fillStyle = '#f87171';
        rr(ctx, 62, 275, 130, 165, 24);
        ctx.fill();
        drawCartoonFace(ctx, 130, 215, 56, { skin: '#fed7aa', brow: 'angry', eyes: 'wide', mouth: 'scream' });
        // Pointing arm
        ctx.fillStyle = '#fed7aa';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 3;
        rr(ctx, 178, 255, 105, 24, 12);
        ctx.fill();
        ctx.stroke();

        // Right smug cat at dinner table
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(435, 170); ctx.lineTo(455, 118); ctx.lineTo(485, 158);
        ctx.lineTo(525, 158); ctx.lineTo(555, 118); ctx.lineTo(575, 170);
        ctx.closePath();
        ctx.fill();
        drawCartoonFace(ctx, 505, 218, 62, { skin: '#f8fafc', eyes: 'squint', mouth: 'flat' });
        // Table & Salad
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(w / 2 + 4, 320, w / 2 - 4, 120);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(505, 345, 76, 22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.ellipse(505, 338, 48, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    {
      id: 'two_buttons',
      title: 'Sweating Two Buttons',
      category: 'Hard Choice',
      hint: 'Two impossible choices, maximum sweat',
      captionPlacement: 'bottom',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#1e293b', '#0f172a', true);
        // Angled red console
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.moveTo(40, 260); ctx.lineTo(600, 190); ctx.lineTo(620, 440); ctx.lineTo(20, 440);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 4;
        ctx.stroke();

        // Two red buttons
        [
          { x: 185, y: 270, lbl: 'CHOICE A' },
          { x: 430, y: 245, lbl: 'CHOICE B' }
        ].forEach(b => {
          ctx.fillStyle = '#7f1d1d';
          ctx.beginPath();
          ctx.ellipse(b.x, b.y + 18, 72, 26, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.ellipse(b.x, b.y, 68, 24, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fca5a5';
          ctx.lineWidth = 2;
          ctx.stroke();
          drawPanelTag(ctx, b.x - 44, b.y + 34, b.lbl, '#0f172a', '#fde047');
        });

        // Stressed sweating face peeking top-right
        drawCartoonFace(ctx, 515, 118, 56, { skin: '#fed7aa', brow: 'sad', eyes: 'wide', mouth: 'frown' });
        drawSweatDrop(ctx, 446, 98, 1.1);
        drawSweatDrop(ctx, 578, 134, 0.9);
        drawSweatDrop(ctx, 305, 165, 1.2);
      }
    },
    {
      id: 'ultra_stonks',
      title: 'Ultra Stonks',
      category: 'Finance / Win',
      hint: 'When a terrible plan somehow works out',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#020617', '#0c4a6e', false);
        // Cyber grid
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
        ctx.lineWidth = 1.5;
        for (let x = 0; x < w; x += 40) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
        }
        for (let y = 0; y < h; y += 40) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }

        // Rising neon green stonks arrow
        ctx.save();
        ctx.strokeStyle = '#00ff66';
        ctx.shadowColor = '#00ff66';
        ctx.shadowBlur = 18;
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(60, 385);
        ctx.lineTo(220, 310);
        ctx.lineTo(310, 345);
        ctx.lineTo(540, 125);
        ctx.stroke();
        // Arrowhead
        ctx.fillStyle = '#00ff66';
        ctx.beginPath();
        ctx.moveTo(575, 92); ctx.lineTo(500, 115); ctx.lineTo(552, 168);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Suited Stonks Mannequin
        ctx.fillStyle = '#1e293b';
        rr(ctx, 110, 265, 175, 185, 36);
        ctx.fill();
        ctx.fillStyle = '#e11d48'; // red tie
        ctx.beginPath();
        ctx.moveTo(197, 275); ctx.lineTo(212, 330); ctx.lineTo(197, 390); ctx.lineTo(182, 330);
        ctx.closePath();
        ctx.fill();
        drawCartoonFace(ctx, 197, 200, 56, { skin: '#e2e8f0', eyes: 'normal', mouth: 'smirk' });
        drawPanelTag(ctx, 375, 360, 'STONKS +999%', '#052e16', '#00ff66');
      }
    },
    {
      id: 'always_has_been',
      title: 'Always Has Been',
      category: 'Plot Twist',
      hint: '"Wait, it\'s all...?" / "Always has been."',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#020617', '#0f172a', true);
        // Stars
        ctx.fillStyle = '#ffffff';
        for (let i = 0; i < 45; i++) {
          const sx = (i * 137) % w;
          const sy = (i * 89) % h;
          ctx.fillRect(sx, sy, (i % 3) + 1, (i % 3) + 1);
        }
        // Planet Earth
        const pg = ctx.createRadialGradient(130, 240, 20, 145, 255, 125);
        pg.addColorStop(0, '#38bdf8');
        pg.addColorStop(0.65, '#0284c7');
        pg.addColorStop(1, '#0c4a6e');
        ctx.beginPath();
        ctx.arc(145, 255, 118, 0, Math.PI * 2);
        ctx.fillStyle = pg;
        ctx.fill();
        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.ellipse(125, 230, 42, 26, 0.3, 0, Math.PI * 2);
        ctx.ellipse(175, 290, 32, 22, -0.4, 0, Math.PI * 2);
        ctx.fill();

        // Astronaut 1 (Shocked)
        ctx.fillStyle = '#f8fafc';
        rr(ctx, 300, 285, 86, 130, 22); ctx.fill();
        ctx.beginPath(); ctx.arc(343, 245, 42, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0ea5e9';
        rr(ctx, 308, 228, 48, 28, 12); ctx.fill();

        // Astronaut 2 (Behind with sci-fi blaster)
        ctx.fillStyle = '#e2e8f0';
        rr(ctx, 475, 270, 95, 145, 24); ctx.fill();
        ctx.beginPath(); ctx.arc(522, 228, 44, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1e293b';
        rr(ctx, 484, 210, 50, 28, 12); ctx.fill();
        // Laser Blaster
        ctx.fillStyle = '#64748b';
        rr(ctx, 405, 282, 74, 18, 6); ctx.fill();
        ctx.fillStyle = '#00f2ff';
        ctx.fillRect(405, 286, 14, 10);

        drawPanelTag(ctx, 375, 125, 'ALWAYS HAS BEEN.', 'rgba(15,23,42,0.9)', '#00f2ff');
      }
    },
    {
      id: 'panik_kalm',
      title: 'PANIK / KALM / PANIK',
      category: '3-Stage Escalation',
      hint: 'Good news -> relief -> sudden realization',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        const rows = [
          { tag: 'PANIK', bg: '#450a0a', accent: '#ef4444', face: { skin: '#fca5a5', brow: 'sad', eyes: 'wide', mouth: 'scream' } },
          { tag: 'KALM', bg: '#064e3b', accent: '#10b981', face: { skin: '#e2e8f0', eyes: 'closed', mouth: 'smile' } },
          { tag: 'ULTRA PANIK', bg: '#7f1d1d', accent: '#facc15', face: { skin: '#ef4444', brow: 'angry', eyes: 'laser', mouth: 'scream' } }
        ];
        const rowH = h / 3;
        rows.forEach((r, i) => {
          const y0 = i * rowH;
          ctx.fillStyle = r.bg;
          ctx.fillRect(0, y0, w, rowH - 4);
          ctx.fillStyle = '#050811';
          ctx.fillRect(0, y0 + rowH - 4, w, 4);

          drawCartoonFace(ctx, 515, y0 + rowH / 2, 46, r.face);
          drawPanelTag(ctx, 24, y0 + rowH / 2 - 14, r.tag, '#050811', r.accent);
        });
      }
    },
    {
      id: 'clone_pointing',
      title: 'Identical Clones Pointing',
      category: 'Who Did It?',
      hint: 'Blaming someone doing the exact same thing',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#1e1b4b', '#312e81', true);
        // Street floor
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 345, w, 95);

        const drawHero = (cx, dir) => {
          ctx.save();
          ctx.translate(cx, 270);
          ctx.scale(dir, 1);
          // Body
          ctx.fillStyle = '#dc2626';
          rr(ctx, -40, 10, 80, 95, 22);
          ctx.fill();
          // Pointing arm
          ctx.fillStyle = '#2563eb';
          rr(ctx, 25, 26, 98, 22, 11);
          ctx.fill();
          // Masked head
          ctx.beginPath();
          ctx.arc(0, -25, 42, 0, Math.PI * 2);
          ctx.fillStyle = '#ef4444';
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#000';
          ctx.stroke();
          // White mask eyes
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.ellipse(-14, -28, 12, 7, -0.3, 0, Math.PI * 2);
          ctx.ellipse(16, -28, 12, 7, 0.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        };

        drawHero(145, 1);
        drawHero(495, -1);
        drawStarburst(ctx, w / 2, 295, 8, 28, 12, '#facc15');
      }
    },
    {
      id: 'shocked_cat',
      title: 'Shocked Zap Kitty',
      category: 'Plot Twist',
      hint: 'Wait... what did you just say?!',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#f59e0b', '#fbbf24', false);
        drawStarburst(ctx, w / 2, h / 2 + 20, 16, 340, 190, 'rgba(255,255,255,0.22)');

        // Ears
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(210, 200); ctx.lineTo(185, 95); ctx.lineTo(285, 145);
        ctx.moveTo(430, 200); ctx.lineTo(455, 95); ctx.lineTo(355, 145);
        ctx.fill();
        ctx.stroke();

        // Face
        drawCartoonFace(ctx, w / 2, 265, 118, { skin: '#fef08a', eyes: 'wide', mouth: 'o' });
        // Electric red cheeks
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(238, 285, 22, 0, Math.PI * 2);
        ctx.arc(402, 285, 22, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    {
      id: 'clown_evolution',
      title: 'Clown Makeup Evolution',
      category: 'Self-Own',
      hint: 'Slowly realizing the bad decision was yours',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#0f172a', '#1e293b', false);
        const colW = w / 4;
        for (let i = 0; i < 4; i++) {
          const cx = i * colW + colW / 2;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.08)';
          ctx.fillRect(i * colW, 80, colW - 3, h - 80);

          if (i >= 3) {
            // Rainbow wig
            const wigColors = ['#ef4444', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
            wigColors.forEach((wc, wi) => {
              ctx.beginPath();
              ctx.arc(cx - 38 + wi * 19, 198, 24, 0, Math.PI * 2);
              ctx.fillStyle = wc;
              ctx.fill();
            });
          }
          drawCartoonFace(ctx, cx, 255, 48, {
            skin: i === 0 ? '#fed7aa' : '#f8fafc',
            eyes: i >= 2 ? 'wide' : 'normal',
            mouth: i >= 1 ? 'smile' : 'flat'
          });
          if (i >= 2) {
            ctx.beginPath();
            ctx.arc(cx, 258, 11, 0, Math.PI * 2);
            ctx.fillStyle = '#ef4444';
            ctx.fill();
          }
          if (i >= 3) {
            ctx.fillStyle = '#ec4899';
            ctx.beginPath();
            ctx.moveTo(cx, 315); ctx.lineTo(cx - 24, 303); ctx.lineTo(cx - 24, 327);
            ctx.moveTo(cx, 315); ctx.lineTo(cx + 24, 303); ctx.lineTo(cx + 24, 327);
            ctx.fill();
          }
          drawPanelTag(ctx, i * colW + 14, 368, `STEP ${i + 1}`, '#020617', '#facc15');
        }
      }
    },
    {
      id: 'gigachad_vibe',
      title: 'Unbothered Chad',
      category: 'Sigma / Confidence',
      hint: 'Based, fearless, unbothered reply',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#09090b', '#27272a', true);
        // Spotlight rays
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.moveTo(w / 2, 0); ctx.lineTo(120, h); ctx.lineTo(520, h);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Broad sculpted shoulders
        ctx.fillStyle = '#3f3f46';
        rr(ctx, 175, 295, 290, 155, 50);
        ctx.fill();
        // Chiseled angular jaw
        ctx.fillStyle = '#a1a1aa';
        ctx.strokeStyle = '#18181b';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(255, 130); ctx.lineTo(385, 130); ctx.lineTo(392, 235);
        ctx.lineTo(348, 295); ctx.lineTo(292, 295); ctx.lineTo(248, 235);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Beard shading & stoic eyes
        ctx.fillStyle = '#27272a';
        ctx.beginPath();
        ctx.moveTo(254, 222); ctx.lineTo(386, 222); ctx.lineTo(348, 295); ctx.lineTo(292, 295);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#18181b';
        ctx.fillRect(274, 172, 34, 8);
        ctx.fillRect(334, 172, 34, 8);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(288, 184, 10, 5);
        ctx.fillRect(348, 184, 10, 5);

        drawPanelTag(ctx, 470, 370, 'YES.', '#18181b', '#e4e4e7');
      }
    },
    {
      id: 'distracted_dev',
      title: 'Looking Back Walking',
      category: 'Temptation',
      hint: 'Left: what you have | Right: shiny distraction',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#bae6fd', '#38bdf8', true);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(0, 330, w, 110);

        // Partner (Left - glaring)
        ctx.fillStyle = '#3b82f6';
        rr(ctx, 75, 255, 90, 120, 22); ctx.fill();
        drawCartoonFace(ctx, 120, 212, 42, { skin: '#fed7aa', brow: 'angry', eyes: 'side', mouth: 'frown' });

        // Guy looking back (Center)
        ctx.fillStyle = '#dc2626';
        rr(ctx, 255, 245, 100, 130, 22); ctx.fill();
        drawCartoonFace(ctx, 305, 198, 44, { skin: '#fde68a', eyes: 'side', mouth: 'o' });

        // Shiny Hologram Target (Right)
        ctx.save();
        ctx.shadowColor = '#ec4899';
        ctx.shadowBlur = 20;
        ctx.fillStyle = '#ec4899';
        rr(ctx, 470, 250, 95, 125, 22); ctx.fill();
        drawCartoonFace(ctx, 518, 204, 44, { skin: '#f5d0fe', eyes: 'shades', mouth: 'smirk' });
        ctx.restore();
      }
    },
    {
      id: 'change_my_mind',
      title: 'Debate Table Banner',
      category: 'Hot Take',
      hint: 'Drop your wildest hot take in the chat',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#065f46', '#10b981', true);
        // Sidewalk
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(0, 285, w, 155);

        // Debater behind table
        ctx.fillStyle = '#1e293b';
        rr(ctx, 255, 168, 130, 100, 26); ctx.fill();
        drawCartoonFace(ctx, 320, 135, 48, { skin: '#fed7aa', eyes: 'normal', mouth: 'smirk' });
        // Mug
        ctx.fillStyle = '#f8fafc';
        rr(ctx, 415, 216, 36, 44, 6); ctx.fill();

        // Folding table & huge banner
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        rr(ctx, 90, 255, 460, 145, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#0f172a';
        ctx.font = '900 28px Impact, "Arial Black", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('CHANGE MY MIND.', w / 2, 338);
      }
    },
    {
      id: 'waiting_skeleton',
      title: 'Waiting Forever Skeleton',
      category: 'Patience / Delay',
      hint: 'Waiting for a reply, download, or payday',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#1e293b', '#334155', true);
        // Park bench
        ctx.fillStyle = '#78350f';
        rr(ctx, 90, 275, 460, 28, 6); ctx.fill();
        rr(ctx, 90, 320, 460, 22, 6); ctx.fill();
        ctx.fillStyle = '#475569';
        ctx.fillRect(115, 342, 16, 75);
        ctx.fillRect(505, 342, 16, 75);

        // Cobweb top-left
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        for (let r = 20; r <= 100; r += 25) {
          ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI / 2); ctx.stroke();
        }

        // Skeleton slumped on bench
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 3;
        // Ribcage
        rr(ctx, 278, 225, 84, 88, 18); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#0f172a';
        [248, 268, 288].forEach(ry => ctx.fillRect(294, ry, 52, 6));
        // Skull
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath(); ctx.arc(320, 178, 44, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(304, 174, 10, 0, Math.PI * 2);
        ctx.arc(336, 174, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(306, 202, 28, 6);
      }
    },
    {
      id: 'buff_vs_smol',
      title: 'Buff Hero vs Smol Cry',
      category: 'Past vs Now',
      hint: 'Compare peak confidence vs weak excuse',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#1e1b4b', '#0f172a', false);
        // Ground
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, 365, w, 75);

        // Left: Buff Muscular Hero Doge
        ctx.fillStyle = '#d97706';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 4;
        rr(ctx, 68, 180, 210, 190, 56); ctx.fill(); ctx.stroke();
        // Flexed arms
        rr(ctx, 28, 205, 58, 105, 26); ctx.fill(); ctx.stroke();
        rr(ctx, 260, 205, 58, 105, 26); ctx.fill(); ctx.stroke();
        drawCartoonFace(ctx, 173, 145, 52, { skin: '#f59e0b', brow: 'angry', eyes: 'shades', mouth: 'smirk' });

        // Right: Smol Crying Cheems
        ctx.fillStyle = '#d97706';
        rr(ctx, 448, 282, 105, 92, 34); ctx.fill(); ctx.stroke();
        drawCartoonFace(ctx, 495, 255, 38, { skin: '#fbbf24', brow: 'sad', eyes: 'normal', mouth: 'frown' });
        drawSweatDrop(ctx, 464, 276, 0.75);
      }
    },
    {
      id: 'disaster_smile',
      title: 'Calm Disaster Smirk',
      category: 'Chaos',
      hint: 'Walking away after causing total chaos',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#0f172a', '#7c2d12', true);
        // Burning building in background
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(365, 165, 215, 275);
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) {
            ctx.fillStyle = (r + c) % 2 === 0 ? '#facc15' : '#ef4444';
            ctx.fillRect(390 + c * 62, 195 + r * 62, 38, 38);
          }
        }
        // Flame plumes
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(430, 155, 55, 0, Math.PI * 2);
        ctx.arc(510, 140, 66, 0, Math.PI * 2);
        ctx.fill();

        // Calm Smug Foreground Character
        ctx.fillStyle = '#be123c';
        rr(ctx, 68, 270, 195, 175, 42);
        ctx.fill();
        drawCartoonFace(ctx, 165, 215, 74, { skin: '#fed7aa', eyes: 'side', mouth: 'smirk' });
      }
    },
    {
      id: 'npc_brow',
      title: 'Angry NPC Brow',
      category: 'Triggered',
      hint: 'Neutral reaction -> instant rage mode',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w / 2, h, '#1e293b', '#334155', true);
        ctx.save();
        ctx.translate(w / 2, 0);
        fillGradientBg(ctx, w / 2, h, '#7f1d1d', '#991b1b', true);
        ctx.restore();
        ctx.fillStyle = '#050811';
        ctx.fillRect(w / 2 - 4, 0, 8, h);

        // Panel 1: Calm blank NPC
        drawCartoonFace(ctx, 160, 240, 88, { skin: '#cbd5e1', eyes: 'normal', mouth: 'flat' });
        drawPanelTag(ctx, 22, 376, 'WAIT...', '#0f172a', '#cbd5e1');

        // Panel 2: Instant angry NPC
        drawCartoonFace(ctx, 480, 240, 88, { skin: '#cbd5e1', brow: 'angry', eyes: 'squint', mouth: 'frown' });
        drawPanelTag(ctx, 344, 376, 'TRIGGERED!', '#0f172a', '#ef4444');
      }
    },
    {
      id: 'side_eye_puppet',
      title: 'Awkward Side-Eye',
      category: 'Guilty',
      hint: 'When someone mentions the exact mistake you made',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        fillGradientBg(ctx, w, h, '#ea580c', '#c2410c', false);
        ctx.fillStyle = '#050811';
        ctx.fillRect(w / 2 - 4, 0, 8, h);

        // Panel 1: Hard Side-Eye
        ctx.fillStyle = '#78350f';
        rr(ctx, 75, 290, 170, 150, 36); ctx.fill();
        drawCartoonFace(ctx, 160, 225, 76, { skin: '#d97706', eyes: 'side', mouth: 'flat' });

        // Panel 2: Looking Away Innocently
        ctx.fillStyle = '#78350f';
        rr(ctx, 395, 290, 170, 150, 36); ctx.fill();
        drawCartoonFace(ctx, 480, 225, 76, { skin: '#d97706', brow: 'raised', eyes: 'normal', mouth: 'flat' });
        drawSweatDrop(ctx, 562, 185, 1.0);
      }
    },
    {
      id: 'master_plan',
      title: 'Master Plan Flipchart',
      category: '4-Panel Twist',
      hint: 'Step 1: Great idea -> Step 3: Wait a minute...',
      captionPlacement: 'top',
      draw(ctx) {
        const w = LOGICAL_W, h = LOGICAL_H;
        const qw = w / 2, qh = h / 2;
        const panels = [
          { x: 0, y: 0, mouth: 'smile', eyes: 'normal', tag: 'STEP 1' },
          { x: qw, y: 0, mouth: 'smirk', eyes: 'normal', tag: 'STEP 2' },
          { x: 0, y: qh, mouth: 'o', eyes: 'wide', tag: 'WAIT WHAT?' },
          { x: qw, y: qh, mouth: 'flat', eyes: 'side', tag: 'HOLD UP...' }
        ];
        panels.forEach((p, idx) => {
          ctx.fillStyle = idx < 2 ? '#1e293b' : '#31102f';
          ctx.fillRect(p.x, p.y, qw - 3, qh - 3);
          // Easel flipchart
          ctx.fillStyle = '#f8fafc';
          rr(ctx, p.x + 185, p.y + 52, 112, 130, 8);
          ctx.fill();
          ctx.fillStyle = '#64748b';
          ctx.fillRect(p.x + 200, p.y + 78, 82, 8);
          ctx.fillRect(p.x + 200, p.y + 102, 64, 8);
          ctx.fillRect(p.x + 200, p.y + 126, 72, 8);
          // Presenter
          drawCartoonFace(ctx, p.x + 95, p.y + 118, 44, {
            skin: '#e2e8f0',
            eyes: p.eyes,
            mouth: p.mouth
          });
          drawPanelTag(ctx, p.x + 16, p.y + 178, p.tag, '#050811', idx < 2 ? '#00ff66' : '#f43f5e');
        });
      }
    }
  ];

  // ===========================================================================
  // CLASSIC OUTLINED IMPACT MEME TYPOGRAPHY RENDERER
  // ===========================================================================

  function wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = current + ' ' + words[i];
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
    return lines;
  }

  function drawImpactBlock(ctx, text, yAnchor, alignPos, maxWidth) {
    const clean = String(text || '').trim().toUpperCase();
    if (!clean) return;

    let fontSize = 36;
    let lines = [];
    while (fontSize >= 17) {
      ctx.font = `900 ${fontSize}px Impact, "Arial Black", "Segoe UI Black", sans-serif`;
      lines = wrapLines(ctx, clean, maxWidth);
      if (lines.length <= 3 && lines.every(l => ctx.measureText(l).width <= maxWidth)) {
        break;
      }
      fontSize -= 2;
    }

    const lineHeight = Math.round(fontSize * 1.15);
    const totalHeight = lines.length * lineHeight;

    ctx.save();
    ctx.font = `900 ${fontSize}px Impact, "Arial Black", "Segoe UI Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    const startY = alignPos === 'bottom' ? yAnchor - totalHeight : yAnchor;

    // Subtle dark gradient scrim for guaranteed legibility over bright panels
    const scrimTop = Math.max(0, startY - 10);
    const scrimH = totalHeight + 20;
    const scrim = ctx.createLinearGradient(0, scrimTop, 0, scrimTop + scrimH);
    scrim.addColorStop(0, 'rgba(0,0,0,0.48)');
    scrim.addColorStop(0.5, 'rgba(0,0,0,0.36)');
    scrim.addColorStop(1, 'rgba(0,0,0,0.48)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, scrimTop, LOGICAL_W, scrimH);

    ctx.lineWidth = Math.max(4.5, Math.round(fontSize * 0.17));
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#ffffff';

    lines.forEach((line, idx) => {
      const ly = startY + idx * lineHeight;
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 4;
      ctx.strokeText(line, LOGICAL_W / 2, ly);
      ctx.shadowBlur = 0;
      ctx.fillText(line, LOGICAL_W / 2, ly);
    });

    ctx.restore();
  }

  function drawWinnerBadgeOnCanvas(ctx, winnerName, placeBottomLeft = false) {
    const label = `WIN: @${String(winnerName || 'Operative').slice(0, 22)}`;
    ctx.save();
    ctx.font = '800 14px "Segoe UI", Arial, sans-serif';
    const textW = ctx.measureText(label).width;
    const bw = textW + 30;
    const bh = 28;
    const bx = placeBottomLeft ? 14 : LOGICAL_W - bw - 14;
    const by = LOGICAL_H - bh - 12;

    rr(ctx, bx, by, bw, bh, 14);
    ctx.fillStyle = 'rgba(5, 8, 17, 0.9)';
    ctx.fill();
    ctx.strokeStyle = '#00ff66';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Mini gold trophy dot
    ctx.beginPath();
    ctx.arc(bx + 14, by + bh / 2, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15';
    ctx.fill();

    ctx.fillStyle = '#00ff66';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 24, by + bh / 2 + 0.5);
    ctx.restore();
  }

  function drawTemplateOnCanvas(canvas, templateIndex, options = {}) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width || LOGICAL_W;
    const h = canvas.height || LOGICAL_H;
    const idx = ((Number(templateIndex) || 0) % MEME_TEMPLATES.length + MEME_TEMPLATES.length) % MEME_TEMPLATES.length;
    const tpl = MEME_TEMPLATES[idx];

    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.scale(w / LOGICAL_W, h / LOGICAL_H);

    tpl.draw(ctx);

    // Optional topic watermark pill during open/reveal
    if (options.topicHint && !options.captionText) {
      drawPanelTag(ctx, 14, 14, `TOPIC: ${String(options.topicHint).slice(0, 42)}`, 'rgba(5,8,17,0.86)', '#00f2ff');
    }

    // Winning / Preview Impact Typography
    if (options.captionText) {
      const raw = String(options.captionText).trim();
      const splitMatch = raw.split(/\s*\|\s*|\n+/);
      if (splitMatch.length >= 2) {
        const topPart = splitMatch[0].trim();
        const bottomPart = splitMatch.slice(1).join(' ').trim();
        if (topPart) drawImpactBlock(ctx, topPart, 16, 'top', LOGICAL_W - 44);
        if (bottomPart) drawImpactBlock(ctx, bottomPart, LOGICAL_H - 52, 'bottom', LOGICAL_W - 44);
      } else {
        if (tpl.captionPlacement === 'bottom') {
          drawImpactBlock(ctx, raw, LOGICAL_H - 52, 'bottom', LOGICAL_W - 44);
        } else {
          drawImpactBlock(ctx, raw, 16, 'top', LOGICAL_W - 44);
        }
      }
    }

    // Winner @name badge stamped directly onto final Canvas PNG
    if (options.winnerName) {
      drawWinnerBadgeOnCanvas(ctx, options.winnerName, false);
    }

    ctx.restore();
  }

  // ===========================================================================
  // CAPTION ROULETTE ENGINE
  // ===========================================================================

  class CaptionRouletteEngine {
    constructor() {
      this.templates = MEME_TEMPLATES;
      this.selectedTemplateIndex = 0;
      this.selectedDurationSec = DEFAULT_ROUND_SECONDS;
      this.roundsCache = this.loadCache();
      this.awardedXpSet = this.loadAwardedSet();
      this.syncChannel = null;
      this._firestorePromise = null;
      this._modalEl = null;

      this.init();
    }

    init() {
      this.injectStyles();
      this.initSyncChannel();
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.bindDOM());
      } else {
        this.bindDOM();
      }
    }

    bindDOM() {
      this.injectHubAction();
    }

    initSyncChannel() {
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          this.syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
          this.syncChannel.onmessage = (ev) => {
            if (ev && ev.data && ev.data.roundId) {
              const merged = this.mergeRoundData(this.roundsCache[ev.data.roundId], ev.data);
              this.roundsCache[ev.data.roundId] = merged;
              this.saveCache();
              window.dispatchEvent(new CustomEvent('nex:caption_roulette_update', { detail: merged }));
            }
          };
        }
      } catch (_) {}
    }

    loadCache() {
      try {
        const raw = localStorage.getItem(CACHE_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch (_) {
        return {};
      }
    }

    saveCache() {
      try {
        // Keep last 40 rounds bounded in localStorage
        const entries = Object.entries(this.roundsCache);
        if (entries.length > 40) {
          entries.sort((a, b) => (b[1]?.createdAt || 0) - (a[1]?.createdAt || 0));
          this.roundsCache = Object.fromEntries(entries.slice(0, 40));
        }
        localStorage.setItem(CACHE_KEY, JSON.stringify(this.roundsCache));
      } catch (_) {}
    }

    loadAwardedSet() {
      try {
        const raw = localStorage.getItem(XP_AWARDED_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(arr) ? arr : []);
      } catch (_) {
        return new Set();
      }
    }

    markXpAwarded(roundId) {
      if (!roundId) return;
      this.awardedXpSet.add(roundId);
      try {
        localStorage.setItem(XP_AWARDED_KEY, JSON.stringify(Array.from(this.awardedXpSet).slice(-100)));
      } catch (_) {}
    }

    async getFirestoreApi() {
      if (window.nexSecondaryFirestore && window.nexSecondaryFirestore.db && window.nexSecondaryFirestore.doc && window.nexSecondaryFirestore.onSnapshot) {
        return window.nexSecondaryFirestore;
      }
      if (window.nexFirestore && window.nexFirestore.db && window.nexFirestore.doc && window.nexFirestore.onSnapshot) {
        return window.nexFirestore;
      }
      const targetDb = window.secondaryDb || window.db;
      if (targetDb && window.doc && window.setDoc && window.updateDoc && window.onSnapshot) {
        return {
          db: targetDb,
          doc: window.doc,
          setDoc: window.setDoc,
          getDoc: window.getDoc,
          updateDoc: window.updateDoc,
          onSnapshot: window.onSnapshot,
          serverTimestamp: window.serverTimestamp
        };
      }
      if (this._firestorePromise) return this._firestorePromise;

      this._firestorePromise = (async () => {
        try {
          const db = window.db || null;
          if (!db) return null;
          const firestoreSdkUrl = 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
          const mod = await import(/* @vite-ignore */ firestoreSdkUrl);
          return {
            db,
            doc: mod.doc,
            setDoc: mod.setDoc,
            getDoc: mod.getDoc,
            updateDoc: mod.updateDoc,
            onSnapshot: mod.onSnapshot,
            serverTimestamp: mod.serverTimestamp
          };
        } catch (_) {
          return null;
        }
      })();

      return this._firestorePromise;
    }

    mergeRoundData(existing, incoming) {
      if (!existing) return incoming ? { ...incoming } : null;
      if (!incoming) return { ...existing };

      const eRank = phaseRank(existing.state);
      const iRank = phaseRank(incoming.state);
      const newerState = iRank >= eRank ? incoming.state : existing.state;

      return {
        ...existing,
        ...incoming,
        state: newerState,
        captions: {
          ...(existing.captions || {}),
          ...(incoming.captions || {})
        },
        votes: {
          ...(existing.votes || {}),
          ...(incoming.votes || {})
        },
        expiresAt: Math.max(toMillis(existing.expiresAt), toMillis(incoming.expiresAt)) || incoming.expiresAt || existing.expiresAt,
        voteExpiresAt: Math.max(toMillis(existing.voteExpiresAt), toMillis(incoming.voteExpiresAt)) || incoming.voteExpiresAt || existing.voteExpiresAt || null,
        winnerUid: incoming.winnerUid || existing.winnerUid || null,
        winnerName: incoming.winnerName || existing.winnerName || null,
        winningCaption: incoming.winningCaption || existing.winningCaption || null
      };
    }

    broadcastLocalUpdate(roundData) {
      if (!roundData || !roundData.roundId) return;
      this.roundsCache[roundData.roundId] = roundData;
      this.saveCache();
      try { this.syncChannel?.postMessage(roundData); } catch (_) {}
      window.dispatchEvent(new CustomEvent('nex:caption_roulette_update', { detail: roundData }));
    }

    async writeRoundToFirestore(roundData) {
      try {
        await window.ensureSecondaryAuth?.();
        const fs = await this.getFirestoreApi();
        if (!fs || !fs.db) return false;
        const ref = fs.doc(fs.db, 'meme_rounds', roundData.roundId);
        await fs.setDoc(ref, roundData, { merge: true });
        return true;
      } catch (err) {
        console.warn('[CaptionRoulette] Firestore write fallback:', err?.message || err);
        return false;
      }
    }

    async patchRoundInFirestore(roundId, patchObj) {
      try {
        await window.ensureSecondaryAuth?.();
        const fs = await this.getFirestoreApi();
        if (!fs || !fs.db) return false;
        const ref = fs.doc(fs.db, 'meme_rounds', roundId);
        await fs.updateDoc(ref, patchObj);
        return true;
      } catch (err) {
        // Retry with setDoc merge in case doc hasn't propagated yet
        try {
          const fs = await this.getFirestoreApi();
          if (fs && fs.db && this.roundsCache[roundId]) {
            await fs.setDoc(fs.doc(fs.db, 'meme_rounds', roundId), this.roundsCache[roundId], { merge: true });
            return true;
          }
        } catch (_) {}
        console.warn('[CaptionRoulette] Firestore patch fallback:', err?.message || err);
        return false;
      }
    }

    // =========================================================================
    // HUB ACTION & START MODAL
    // =========================================================================

    injectHubAction() {
      const hub = document.getElementById('attachmentPopupHub');
      if (!hub) return;
      const alreadyExists =
        document.getElementById('hubActionCaptionRoulette') ||
        hub.querySelector('[data-leapfrog="caption-roulette"]') ||
        Array.from(hub.querySelectorAll('.attach-hub-item')).some((el) => {
          const text = el.textContent || '';
          const onclick = el.getAttribute('onclick') || '';
          return /caption\s*roulette|meme\s*roulette/i.test(text) || /NexCaptionRoulette/i.test(onclick);
        });
      if (alreadyExists) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'attach-hub-item';
      btn.id = 'hubActionCaptionRoulette';
      btn.innerHTML = `
        <div class="attach-hub-icon" style="color: #facc15;"><i class="fa-solid fa-masks-theater"></i></div>
        <span>Caption Roulette</span>
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof window.closeAttachmentHub === 'function') {
          window.closeAttachmentHub();
        } else {
          hub.style.display = 'none';
        }
        this.openStartModal();
      });
      hub.appendChild(btn);
    }

    ensureStartModal() {
      if (this._modalEl && document.body.contains(this._modalEl)) return this._modalEl;

      const existing = document.getElementById('nexCaptionRouletteModal');
      if (existing) {
        this._modalEl = existing;
        return existing;
      }

      const modal = document.createElement('div');
      modal.id = 'nexCaptionRouletteModal';
      modal.className = 'nex-cr-modal-backdrop';
      modal.style.display = 'none';

      modal.innerHTML = `
        <div class="nex-cr-modal-window" role="dialog" aria-modal="true" aria-label="Caption Roulette Co-Op Meme Factory">
          <div class="nex-cr-modal-header">
            <div class="nex-cr-modal-title-group">
              <div class="nex-cr-modal-icon"><i class="fa-solid fa-masks-theater"></i></div>
              <div>
                <h3>CAPTION ROULETTE</h3>
                <span>Co-Op Meme Factory &bull; 0 KB Zero-CDN Templates</span>
              </div>
            </div>
            <button type="button" class="nex-cr-modal-close" id="nexCrCloseModalBtn" aria-label="Close">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <div class="nex-cr-modal-body">
            <!-- Large Template Preview -->
            <div class="nex-cr-preview-stage">
              <canvas id="nexCrModalPreviewCanvas" width="640" height="440"></canvas>
              <div class="nex-cr-preview-overlay-meta">
                <span class="nex-cr-tpl-badge" id="nexCrTplBadge">#1 / 20</span>
                <button type="button" class="nex-cr-shuffle-btn" id="nexCrShuffleBtn">
                  <i class="fa-solid fa-shuffle"></i> Shuffle Random
                </button>
              </div>
            </div>

            <div class="nex-cr-tpl-info-bar">
              <div>
                <strong id="nexCrTplTitle">Nah / Yeah Choice</strong>
                <small id="nexCrTplHint">Use "top | bottom" or a classic contrast</small>
              </div>
              <div class="nex-cr-nav-arrows">
                <button type="button" class="nex-cr-arrow-btn" id="nexCrPrevTplBtn" title="Previous Template"><i class="fa-solid fa-chevron-left"></i></button>
                <button type="button" class="nex-cr-arrow-btn" id="nexCrNextTplBtn" title="Next Template"><i class="fa-solid fa-chevron-right"></i></button>
              </div>
            </div>

            <!-- 20 Procedural Template Thumbnails Strip -->
            <div class="nex-cr-thumb-strip" id="nexCrThumbStrip"></div>

            <!-- Round Settings -->
            <div class="nex-cr-controls-row">
              <div class="nex-cr-topic-wrap">
                <label for="nexCrTopicInput">OPTIONAL PROMPT / TOPIC:</label>
                <input type="text" id="nexCrTopicInput" maxlength="60" placeholder="e.g. Friday 5PM deploys, group chat at 3AM..." />
              </div>
              <div class="nex-cr-duration-wrap">
                <label>ROUND TIMER:</label>
                <div class="nex-cr-duration-pills">
                  <button type="button" class="nex-cr-dur-pill" data-sec="45">45s</button>
                  <button type="button" class="nex-cr-dur-pill active" data-sec="60">60s</button>
                  <button type="button" class="nex-cr-dur-pill" data-sec="90">90s</button>
                </div>
              </div>
            </div>

            <button type="button" class="nex-cr-launch-btn" id="nexCrLaunchBtn">
              <i class="fa-solid fa-bolt"></i>
              <span>START CAPTION ROULETTE (<span id="nexCrLaunchSecLabel">60</span>s ROUND)</span>
            </button>
          </div>
        </div>
      `;

      document.body.appendChild(modal);
      this._modalEl = modal;

      // Render 20 zero-CDN mini thumbnails once
      const strip = modal.querySelector('#nexCrThumbStrip');
      if (strip) {
        MEME_TEMPLATES.forEach((tpl, idx) => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'nex-cr-thumb-item' + (idx === this.selectedTemplateIndex ? ' active' : '');
          item.dataset.tplIdx = String(idx);
          item.title = `${idx + 1}. ${tpl.title}`;

          const c = document.createElement('canvas');
          c.width = 128;
          c.height = 88;
          drawTemplateOnCanvas(c, idx);

          const lbl = document.createElement('span');
          lbl.textContent = tpl.title;

          item.appendChild(c);
          item.appendChild(lbl);
          item.addEventListener('click', () => {
            this.selectTemplate(idx);
          });
          strip.appendChild(item);
        });
      }

      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeStartModal();
      });

      modal.querySelector('#nexCrCloseModalBtn')?.addEventListener('click', () => this.closeStartModal());
      modal.querySelector('#nexCrShuffleBtn')?.addEventListener('click', () => {
        let next = Math.floor(Math.random() * MEME_TEMPLATES.length);
        if (MEME_TEMPLATES.length > 1 && next === this.selectedTemplateIndex) {
          next = (next + 1) % MEME_TEMPLATES.length;
        }
        this.selectTemplate(next);
        playTone('pop');
      });
      modal.querySelector('#nexCrPrevTplBtn')?.addEventListener('click', () => {
        const next = (this.selectedTemplateIndex - 1 + MEME_TEMPLATES.length) % MEME_TEMPLATES.length;
        this.selectTemplate(next);
      });
      modal.querySelector('#nexCrNextTplBtn')?.addEventListener('click', () => {
        const next = (this.selectedTemplateIndex + 1) % MEME_TEMPLATES.length;
        this.selectTemplate(next);
      });

      modal.querySelectorAll('.nex-cr-dur-pill').forEach(pill => {
        pill.addEventListener('click', () => {
          modal.querySelectorAll('.nex-cr-dur-pill').forEach(p => p.classList.remove('active'));
          pill.classList.add('active');
          this.selectedDurationSec = parseInt(pill.dataset.sec || '60', 10) || DEFAULT_ROUND_SECONDS;
          const lbl = modal.querySelector('#nexCrLaunchSecLabel');
          if (lbl) lbl.textContent = String(this.selectedDurationSec);
        });
      });

      modal.querySelector('#nexCrLaunchBtn')?.addEventListener('click', () => this.startRoundFromModal());

      return modal;
    }

    selectTemplate(idx) {
      const safeIdx = ((Number(idx) || 0) % MEME_TEMPLATES.length + MEME_TEMPLATES.length) % MEME_TEMPLATES.length;
      this.selectedTemplateIndex = safeIdx;
      const modal = this.ensureStartModal();
      const tpl = MEME_TEMPLATES[safeIdx];

      const canvas = modal.querySelector('#nexCrModalPreviewCanvas');
      if (canvas) drawTemplateOnCanvas(canvas, safeIdx);

      const badge = modal.querySelector('#nexCrTplBadge');
      const titleEl = modal.querySelector('#nexCrTplTitle');
      const hintEl = modal.querySelector('#nexCrTplHint');
      if (badge) badge.textContent = `#${safeIdx + 1} / ${MEME_TEMPLATES.length} • ${tpl.category}`;
      if (titleEl) titleEl.textContent = tpl.title;
      if (hintEl) hintEl.textContent = tpl.hint;

      modal.querySelectorAll('.nex-cr-thumb-item').forEach((btn, i) => {
        btn.classList.toggle('active', i === safeIdx);
        if (i === safeIdx) {
          try { btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); } catch (_) {}
        }
      });
    }

    openStartModal() {
      this.injectStyles();
      const modal = this.ensureStartModal();
      // Start with a fun random template if opening fresh
      const randIdx = Math.floor(Math.random() * MEME_TEMPLATES.length);
      this.selectTemplate(randIdx);
      modal.style.display = 'flex';
      playTone('pop');
    }

    openModal() {
      this.openStartModal();
    }

    closeStartModal() {
      if (this._modalEl) {
        this._modalEl.style.display = 'none';
      }
    }

    async startRoundFromModal() {
      const modal = this.ensureStartModal();
      const topicInput = modal.querySelector('#nexCrTopicInput');
      const topicHint = topicInput ? topicInput.value.trim() : '';

      const now = Date.now();
      const roundId = `meme_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const templateIndex = this.selectedTemplateIndex;
      const tpl = MEME_TEMPLATES[templateIndex] || MEME_TEMPLATES[0];
      await window.ensureSecondaryAuth?.();
      const durationSec = this.selectedDurationSec || DEFAULT_ROUND_SECONDS;
      const hostUid = getMyUid();
      const hostName = getMyName();
      const chatId = getActiveChatId();

      const roundData = {
        roundId,
        chatId,
        chatType: window.currentChatType || 'group',
        templateIndex,
        templateId: tpl.id,
        templateTitle: tpl.title,
        topicHint,
        hostUid,
        hostName,
        captions: {},
        votes: {},
        state: 'open',
        durationSec,
        voteDurationSec: VOTE_DURATION_SECONDS,
        createdAt: now,
        expiresAt: now + durationSec * 1000,
        voteExpiresAt: null,
        winnerUid: null,
        winnerName: null,
        winningCaption: null
      };

      this.broadcastLocalUpdate(roundData);
      this.writeRoundToFirestore(roundData);

      if (topicInput) topicInput.value = '';
      this.closeStartModal();

      const richPayload = {
        isCaptionRoulette: true,
        fileType: 'caption_roulette',
        roundData
      };

      if (typeof window.dispatchRichAttachment === 'function') {
        window.dispatchRichAttachment(richPayload);
      } else if (typeof window.appendLocalSentMessage === 'function') {
        const msgId = window.appendLocalSentMessage('', richPayload, false, 'sent');
        const targetBubble = msgId ? document.getElementById(`msg-wrapper-${msgId}`)?.querySelector('.message-bubble') : null;
        if (targetBubble && !targetBubble.querySelector('.nex-cr-card')) {
          targetBubble.prepend(this.renderBubble(roundData));
        }
      } else {
        const area = document.getElementById('messages-area');
        if (area) {
          const wrap = document.createElement('div');
          wrap.className = 'message-wrapper sent';
          wrap.appendChild(this.renderBubble(roundData));
          area.appendChild(wrap);
          area.scrollTop = area.scrollHeight;
        }
      }

      playTone('reveal');
      notify(`Caption Roulette started: "${tpl.title}" (${durationSec}s)`, 'success', 2600);
    }

    // =========================================================================
    // ROUND STATE MUTATIONS (SUBMIT CAPTION, REVEAL, VOTE, TALLY)
    // =========================================================================

    async submitCaption(roundId, rawText) {
      const text = String(rawText || '').trim().slice(0, 140);
      if (!text) {
        notify('Write a funny caption first!', 'error', 1800);
        return false;
      }

      const round = this.roundsCache[roundId];
      if (!round || round.state !== 'open') {
        notify('Caption window is already closed!', 'info', 1800);
        return false;
      }

      await window.ensureSecondaryAuth?.();
      const uid = getMyUid();
      const name = getMyName();
      const key = safeFieldKey(uid);
      const entry = {
        uid,
        key,
        name,
        text,
        submittedAt: Date.now()
      };

      const nextRound = this.mergeRoundData(round, {
        captions: { ...(round.captions || {}), [key]: entry }
      });
      this.broadcastLocalUpdate(nextRound);
      playTone('pop');
      notify('Secret caption locked in!', 'success', 1800);

      await this.patchRoundInFirestore(roundId, {
        [`captions.${key}`]: entry
      });
      return true;
    }

    async revealRound(roundId) {
      const round = this.roundsCache[roundId];
      if (!round || round.state !== 'open') return;

      const entries = this.getCaptionEntries(round);
      if (entries.length === 0) {
        // No submissions before timeout/reveal -> finalize cleanly with fallback banner
        const emptyDone = this.mergeRoundData(round, {
          state: 'done',
          winnerUid: null,
          winnerName: 'Nobody',
          winningCaption: 'NO CAPTIONS SUBMITTED IN TIME!'
        });
        this.broadcastLocalUpdate(emptyDone);
        await this.patchRoundInFirestore(roundId, {
          state: 'done',
          winnerUid: null,
          winnerName: 'Nobody',
          winningCaption: 'NO CAPTIONS SUBMITTED IN TIME!'
        });
        return;
      }

      const voteExpiresAt = Date.now() + (round.voteDurationSec || VOTE_DURATION_SECONDS) * 1000;
      const nextRound = this.mergeRoundData(round, {
        state: 'reveal',
        voteExpiresAt
      });
      this.broadcastLocalUpdate(nextRound);
      playTone('reveal');

      await this.patchRoundInFirestore(roundId, {
        state: 'reveal',
        voteExpiresAt
      });
    }

    async castVote(roundId, targetEntryKey) {
      const round = this.roundsCache[roundId];
      if (!round || round.state !== 'reveal') return;

      await window.ensureSecondaryAuth?.();
      const voterUid = getMyUid();
      const voterKey = safeFieldKey(voterUid);
      const nextVotes = { ...(round.votes || {}), [voterKey]: targetEntryKey };

      const nextRound = this.mergeRoundData(round, { votes: nextVotes });
      this.broadcastLocalUpdate(nextRound);
      playTone('vote');

      await this.patchRoundInFirestore(roundId, {
        [`votes.${voterKey}`]: targetEntryKey
      });
    }

    getCaptionEntries(round) {
      const map = (round && round.captions) || {};
      return Object.entries(map)
        .map(([k, val]) => {
          if (typeof val === 'string') {
            return { key: k, uid: k, name: 'Member', text: val, submittedAt: 0 };
          }
          return {
            key: k,
            uid: (val && val.uid) || k,
            name: (val && val.name) || 'Member',
            text: (val && val.text) || '',
            submittedAt: (val && val.submittedAt) || 0
          };
        })
        .filter(e => e.text && e.text.trim().length > 0)
        .sort((a, b) => (a.submittedAt || 0) - (b.submittedAt || 0) || a.key.localeCompare(b.key));
    }

    computeTallies(round) {
      const entries = this.getCaptionEntries(round);
      const counts = {};
      entries.forEach(e => { counts[e.key] = 0; });

      const votesMap = (round && round.votes) || {};
      Object.values(votesMap).forEach(votedKey => {
        if (votedKey && counts[votedKey] !== undefined) {
          counts[votedKey] += 1;
        }
      });

      let winner = entries[0] || null;
      let maxVotes = -1;
      entries.forEach(e => {
        const c = counts[e.key] || 0;
        if (c > maxVotes) {
          maxVotes = c;
          winner = e;
        }
      });

      return {
        entries,
        counts,
        totalVotes: Object.keys(votesMap).length,
        winner
      };
    }

    async finalizeRound(roundId) {
      const round = this.roundsCache[roundId];
      if (!round || round.state === 'done') return;

      const { winner } = this.computeTallies(round);
      const winnerUid = winner ? winner.uid : null;
      const winnerName = winner ? winner.name : 'Nobody';
      const winningCaption = winner ? winner.text : 'NO CAPTIONS SUBMITTED!';

      const nextRound = this.mergeRoundData(round, {
        state: 'done',
        winnerUid,
        winnerName,
        winningCaption
      });
      this.broadcastLocalUpdate(nextRound);
      playTone('victory');

      await this.patchRoundInFirestore(roundId, {
        state: 'done',
        winnerUid,
        winnerName,
        winningCaption
      });
    }

    awardCompletionXp(round) {
      if (!round || !round.roundId || round.state !== 'done') return false;
      if (!round.winnerUid) return false;
      if (this.awardedXpSet.has(round.roundId)) return false;

      this.markXpAwarded(round.roundId);
      if (window.NexGroupChatSuite && typeof window.NexGroupChatSuite.addSynergyXp === 'function') {
        const targetGroupId =
          round.chatId ||
          window.currentChatUser ||
          window.NexGroupChatSuite.currentGroupId ||
          'global_room';
        window.NexGroupChatSuite.addSynergyXp(targetGroupId, 50, round.winnerName || getMyName());
      }
      return true;
    }

    // =========================================================================
    // REACTIVE CHAT BUBBLE RENDERER (`onSnapshot` + 3-PHASE STATE MACHINE)
    // =========================================================================

    renderBubble(inputData) {
      this.injectStyles();

      const rawRound = (inputData && inputData.roundData) ? inputData.roundData : (inputData || {});
      const roundId = rawRound.roundId || `meme_${Date.now()}`;
      const normalizedInit = {
        captions: {},
        votes: {},
        state: 'open',
        templateIndex: 0,
        expiresAt: rawRound.expiresAt || (Date.now() + DEFAULT_ROUND_SECONDS * 1000),
        ...rawRound,
        roundId
      };

      // Merge with freshest local state so chat re-renders never revert finished rounds
      let currentRound = this.mergeRoundData(this.roundsCache[roundId], normalizedInit);
      this.roundsCache[roundId] = currentRound;
      this.saveCache();

      const card = document.createElement('div');
      card.className = 'nex-cr-card';
      card.dataset.roundId = roundId;

      // Keep UI state local to this card
      let lastRenderedSignature = '';
      let isTransitioning = false;
      let wasConnected = false;
      const createdAtMs = Date.now();
      let unsubscribeSnapshot = null;
      let tickInterval = null;
      let localUpdateHandler = null;
      let previewSelectedKey = null;

      // Prevent chat bubble swipe/hotkey handlers from hijacking text input or buttons
      card.addEventListener('click', (e) => e.stopPropagation());
      card.addEventListener('keydown', (e) => e.stopPropagation());

      const cleanup = () => {
        if (tickInterval) {
          clearInterval(tickInterval);
          tickInterval = null;
        }
        if (typeof unsubscribeSnapshot === 'function') {
          try { unsubscribeSnapshot(); } catch (_) {}
          unsubscribeSnapshot = null;
        }
        if (localUpdateHandler) {
          window.removeEventListener('nex:caption_roulette_update', localUpdateHandler);
          localUpdateHandler = null;
        }
      };

      const renderCard = () => {
        const r = this.roundsCache[roundId] || currentRound;
        currentRound = r;

        const tplIdx = ((Number(r.templateIndex) || 0) % MEME_TEMPLATES.length + MEME_TEMPLATES.length) % MEME_TEMPLATES.length;
        const tpl = MEME_TEMPLATES[tplIdx];
        const myUid = getMyUid();
        const myKey = safeFieldKey(myUid);
        const isHost = !r.hostUid || r.hostUid === myUid;
        const captionsMap = r.captions || {};
        const votesMap = r.votes || {};
        const myCaptionEntry = captionsMap[myKey] || captionsMap[myUid] || null;
        const myVoteKey = votesMap[myKey] || votesMap[myUid] || null;
        const entries = this.getCaptionEntries(r);
        const tallies = this.computeTallies(r);

        // Build structural signature so we don't wipe out active input text every 250ms tick
        // or when another member submits a blind caption while user is typing in Phase 1
        const structuralSig =
          r.state === 'open'
            ? [r.state, tplIdx, myCaptionEntry ? 'sub' : 'nosub', isHost ? 'h' : 'm', r.topicHint || ''].join('::')
            : [
                r.state,
                tplIdx,
                entries.length,
                entries.map(e => `${e.key}:${e.text}`).join('|'),
                Object.entries(votesMap).sort().map(([k, v]) => `${k}=${v}`).join(','),
                r.winnerName || '',
                r.winningCaption || '',
                myVoteKey || '',
                previewSelectedKey || '',
                isHost ? 'h' : 'm'
              ].join('::');

        if (structuralSig !== lastRenderedSignature) {
          lastRenderedSignature = structuralSig;

          const headerBadgeText =
            r.state === 'open'
              ? 'PHASE 1 • BLIND CAPTION'
              : r.state === 'reveal'
                ? 'PHASE 2 • VOTE FUNNIEST'
                : 'MEME CHAMPION';

          card.innerHTML = `
            <div class="nex-cr-card-header">
              <div class="nex-cr-card-brand">
                <i class="fa-solid fa-masks-theater"></i>
                <div>
                  <strong>CAPTION ROULETTE</strong>
                  <small>${escapeHtml(tpl.title)}</small>
                </div>
              </div>
              <span class="nex-cr-phase-pill state-${escapeHtml(r.state)}">${headerBadgeText}</span>
            </div>

            <div class="nex-cr-timer-strip" id="crTimerStrip">
              <div class="nex-cr-timer-bar" id="crTimerBar"></div>
              <span class="nex-cr-timer-text" id="crTimerText">--</span>
            </div>

            <div class="nex-cr-stage">
              <canvas class="nex-cr-canvas" width="640" height="440"></canvas>
              ${r.state === 'reveal' ? `
                <div class="nex-cr-reveal-overlay">
                  <div class="nex-cr-reveal-title">
                    <i class="fa-solid fa-fire"></i>
                    <span>TAP A CAPTION TO VOTE (${tallies.totalVotes} ${tallies.totalVotes === 1 ? 'VOTE' : 'VOTES'})</span>
                  </div>
                  <div class="nex-cr-captions-stack">
                    ${entries.map((entry, idx) => {
                      const count = tallies.counts[entry.key] || 0;
                      const isVoted = myVoteKey === entry.key;
                      return `
                        <button type="button" class="nex-cr-caption-option ${isVoted ? 'voted' : ''}" data-entry-key="${escapeHtml(entry.key)}">
                          <span class="nex-cr-opt-num">#${idx + 1}</span>
                          <span class="nex-cr-opt-text">${escapeHtml(entry.text)}</span>
                          <span class="nex-cr-opt-votes">
                            <i class="fa-solid ${isVoted ? 'fa-circle-check' : 'fa-thumbs-up'}"></i>
                            <span>${count}</span>
                          </span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                </div>
              ` : ''}
            </div>

            <div class="nex-cr-card-footer" id="crCardFooter"></div>
          `;

          // Draw Canvas artwork
          const canvas = card.querySelector('.nex-cr-canvas');
          if (canvas) {
            if (r.state === 'done') {
              const winCap = r.winningCaption || (tallies.winner ? tallies.winner.text : 'NO CAPTIONS SUBMITTED');
              const winName = r.winnerName || (tallies.winner ? tallies.winner.name : 'Nobody');
              drawTemplateOnCanvas(canvas, tplIdx, {
                captionText: winCap,
                winnerName: winName
              });
            } else if (r.state === 'reveal') {
              const previewEntry =
                entries.find(e => e.key === (previewSelectedKey || myVoteKey)) ||
                null;
              drawTemplateOnCanvas(canvas, tplIdx, {
                topicHint: r.topicHint,
                captionText: previewEntry ? previewEntry.text : ''
              });
            } else {
              drawTemplateOnCanvas(canvas, tplIdx, {
                topicHint: r.topicHint
              });
            }
          }

          // Wire Phase 2 vote taps
          if (r.state === 'reveal') {
            card.querySelectorAll('.nex-cr-caption-option').forEach(btn => {
              btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const entryKey = btn.dataset.entryKey;
                if (!entryKey) return;
                previewSelectedKey = entryKey;
                this.castVote(roundId, entryKey);
              });
            });
          }

          // Render Footer per phase
          const footer = card.querySelector('#crCardFooter');
          if (footer) {
            if (r.state === 'open') {
              const count = entries.length;
              footer.innerHTML = `
                <div class="nex-cr-blind-meta">
                  <span class="nex-cr-blind-count"><i class="fa-solid fa-eye-slash"></i> Blind Mode: ${count} secret ${count === 1 ? 'caption' : 'captions'} locked</span>
                  <span>Host: @${escapeHtml(r.hostName || 'Operative')}</span>
                </div>
                ${myCaptionEntry ? `
                  <div class="nex-cr-locked-pill">
                    <i class="fa-solid fa-lock"></i>
                    <span>Your secret caption is locked in! (${escapeHtml(myCaptionEntry.text)})</span>
                  </div>
                ` : `
                  <div class="nex-cr-input-row">
                    <input type="text" class="nex-cr-caption-input" placeholder="Secret caption (use | for top | bottom)..." maxlength="120" />
                    <button type="button" class="nex-cr-submit-btn"><i class="fa-solid fa-paper-plane"></i> Lock</button>
                  </div>
                `}
                ${isHost ? `
                  <button type="button" class="nex-cr-host-reveal-btn">
                    <i class="fa-solid fa-wand-magic-sparkles"></i> Reveal Now (Host)
                  </button>
                ` : ''}
              `;

              const inputEl = footer.querySelector('.nex-cr-caption-input');
              const submitBtn = footer.querySelector('.nex-cr-submit-btn');
              if (inputEl && submitBtn) {
                const doSubmit = () => {
                  const val = inputEl.value;
                  this.submitCaption(roundId, val);
                };
                submitBtn.addEventListener('click', (e) => {
                  e.stopPropagation();
                  doSubmit();
                });
                inputEl.addEventListener('keydown', (e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    doSubmit();
                  }
                });
              }

              footer.querySelector('.nex-cr-host-reveal-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.revealRound(roundId);
              });
            } else if (r.state === 'reveal') {
              footer.innerHTML = `
                <div class="nex-cr-reveal-footer">
                  <span class="nex-cr-vote-hint">
                    <i class="fa-solid fa-hand-pointer"></i>
                    ${myVoteKey ? 'Vote recorded! Tap another to switch.' : 'Tap your favorite caption above!'}
                  </span>
                  ${isHost ? `
                    <button type="button" class="nex-cr-tally-now-btn">
                      <i class="fa-solid fa-trophy"></i> Tally Winner Now
                    </button>
                  ` : ''}
                </div>
              `;
              footer.querySelector('.nex-cr-tally-now-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.finalizeRound(roundId);
              });
            } else {
              // Phase 3: 'done'
              const xpFresh = this.awardCompletionXp(r);
              const winName = r.winnerName || (tallies.winner ? tallies.winner.name : 'Nobody');
              const hasWinner = Boolean(r.winnerUid);

              footer.innerHTML = `
                <div class="nex-cr-done-banner">
                  <div class="nex-cr-winner-chip">
                    <i class="fa-solid fa-crown"></i>
                    <span>${hasWinner ? `Winner: @${escapeHtml(winName)}` : 'Round Ended'}</span>
                  </div>
                  ${hasWinner ? `
                    <span class="nex-cr-xp-badge" title="${xpFresh ? 'Awarded +50 Group XP' : '+50 Group XP'}">
                      <i class="fa-solid fa-bolt"></i> +50 XP
                    </span>
                  ` : ''}
                </div>

                ${entries.length > 1 ? `
                  <div class="nex-cr-standings-mini">
                    ${entries
                      .slice()
                      .sort((a, b) => (tallies.counts[b.key] || 0) - (tallies.counts[a.key] || 0))
                      .slice(0, 3)
                      .map((entry, idx) => `
                        <div class="nex-cr-standing-row ${idx === 0 ? 'is-first' : ''}">
                          <span>@${escapeHtml(entry.name)}: "${escapeHtml(entry.text.slice(0, 34))}${entry.text.length > 34 ? '...' : ''}"</span>
                          <strong>${tallies.counts[entry.key] || 0}v</strong>
                        </div>
                      `).join('')}
                  </div>
                ` : ''}

                <div class="nex-cr-done-actions">
                  <button type="button" class="nex-cr-download-btn">
                    <i class="fa-solid fa-download"></i> Download Meme PNG
                  </button>
                  <button type="button" class="nex-cr-replay-btn" title="Start New Caption Roulette">
                    <i class="fa-solid fa-rotate-right"></i> New Round
                  </button>
                </div>
              `;

              footer.querySelector('.nex-cr-download-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                const c = card.querySelector('.nex-cr-canvas');
                if (!c) return;
                try {
                  const dataUrl = c.toDataURL('image/png');
                  const link = document.createElement('a');
                  link.href = dataUrl;
                  link.download = `nexchat-meme-${roundId}.png`;
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  playTone('pop');
                  notify('Meme PNG downloaded!', 'success', 2000);
                } catch (err) {
                  notify('Could not export PNG: ' + (err?.message || 'Canvas error'), 'error', 2500);
                }
              });

              footer.querySelector('.nex-cr-replay-btn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.openStartModal();
              });
            }
          }
        }

        // Update blind caption count in-place in Phase 1 without disturbing active text input
        if (r.state === 'open') {
          const countEl = card.querySelector('.nex-cr-blind-count');
          if (countEl) {
            const count = entries.length;
            const nextTxt = ` Blind Mode: ${count} secret ${count === 1 ? 'caption' : 'captions'} locked`;
            if (countEl.textContent !== nextTxt) {
              countEl.innerHTML = `<i class="fa-solid fa-eye-slash"></i>${nextTxt}`;
            }
          }
        }

        // Update live countdown bar & auto-phase transitions on every tick
        const timerStrip = card.querySelector('#crTimerStrip');
        const timerBar = card.querySelector('#crTimerBar');
        const timerText = card.querySelector('#crTimerText');

        if (r.state === 'done') {
          if (timerStrip) timerStrip.style.display = 'none';
        } else {
          if (timerStrip) timerStrip.style.display = 'flex';
          const now = Date.now();
          const targetMs =
            r.state === 'open'
              ? toMillis(r.expiresAt) || (now + DEFAULT_ROUND_SECONDS * 1000)
              : toMillis(r.voteExpiresAt) || (now + VOTE_DURATION_SECONDS * 1000);
          const totalMs =
            r.state === 'open'
              ? ((r.durationSec || DEFAULT_ROUND_SECONDS) * 1000)
              : ((r.voteDurationSec || VOTE_DURATION_SECONDS) * 1000);

          const remMs = Math.max(0, targetMs - now);
          const pct = Math.max(0, Math.min(100, (remMs / Math.max(1000, totalMs)) * 100));
          const remSec = Math.ceil(remMs / 1000);

          if (timerBar) {
            timerBar.style.width = `${pct.toFixed(1)}%`;
            timerBar.style.background =
              remSec <= 10 ? '#ef4444' : remSec <= 20 ? '#facc15' : '#00ff66';
          }
          if (timerText) {
            timerText.textContent = r.state === 'open' ? `${remSec}s` : `VOTE ${remSec}s`;
          }

          if (remMs <= 0 && !isTransitioning) {
            isTransitioning = true;
            const action = r.state === 'open' ? this.revealRound(roundId) : this.finalizeRound(roundId);
            Promise.resolve(action).finally(() => {
              isTransitioning = false;
            });
          }
        }
      };

      // Initial render
      renderCard();

      // Local cross-tab / instant event updates
      localUpdateHandler = (ev) => {
        if (ev && ev.detail && ev.detail.roundId === roundId) {
          this.roundsCache[roundId] = this.mergeRoundData(this.roundsCache[roundId], ev.detail);
          renderCard();
        }
      };
      window.addEventListener('nex:caption_roulette_update', localUpdateHandler);

      // Live Firestore `onSnapshot` listener on `meme_rounds/{roundId}`
      this.getFirestoreApi().then((fs) => {
        if (!fs || !fs.db || !fs.doc || !fs.onSnapshot) return;
        // Guard if already torn down before import resolved
        if (wasConnected && !card.isConnected) return;
        try {
          const docRef = fs.doc(fs.db, 'meme_rounds', roundId);
          unsubscribeSnapshot = fs.onSnapshot(
            docRef,
            (snap) => {
              if (!snap || !snap.exists()) return;
              const remoteData = snap.data();
              if (!remoteData) return;
              const merged = this.mergeRoundData(this.roundsCache[roundId], { ...remoteData, roundId });
              this.roundsCache[roundId] = merged;
              this.saveCache();
              renderCard();
            },
            (err) => {
              console.warn('[CaptionRoulette] Firestore onSnapshot notice:', err?.message || err);
            }
          );
        } catch (err) {
          console.warn('[CaptionRoulette] Snapshot attach skipped:', err?.message || err);
        }
      });

      // Countdown + auto-cleanup interval (250ms)
      tickInterval = setInterval(() => {
        if (card.isConnected) {
          wasConnected = true;
        } else if (wasConnected || Date.now() - createdAtMs > 15000) {
          cleanup();
          return;
        }
        const r = this.roundsCache[roundId];
        if (r && r.state !== 'done') {
          renderCard();
        }
      }, 250);

      return card;
    }

    // =========================================================================
    // SCOPED CYBERPUNK STYLES
    // =========================================================================

    injectStyles() {
      if (document.getElementById('nex-caption-roulette-styles')) return;
      const style = document.createElement('style');
      style.id = 'nex-caption-roulette-styles';
      style.textContent = `
        /* Start Modal */
        .nex-cr-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 100020;
          background: rgba(5, 8, 17, 0.88);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          display: none;
          align-items: center;
          justify-content: center;
          padding: 14px;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
        }
        .nex-cr-modal-window {
          width: 100%;
          max-width: 520px;
          max-height: 92vh;
          overflow-y: auto;
          background: #0b111d;
          border: 1px solid rgba(250, 204, 21, 0.35);
          border-radius: 18px;
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.8), 0 0 30px rgba(250, 204, 21, 0.12);
          color: #f8fafc;
        }
        .nex-cr-modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 14px 18px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          background: rgba(15, 23, 42, 0.7);
        }
        .nex-cr-modal-title-group {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .nex-cr-modal-icon {
          width: 38px;
          height: 38px;
          border-radius: 11px;
          background: rgba(250, 204, 21, 0.14);
          border: 1px solid rgba(250, 204, 21, 0.4);
          color: #facc15;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 17px;
        }
        .nex-cr-modal-title-group h3 {
          margin: 0;
          font-size: 15px;
          font-weight: 800;
          letter-spacing: 0.4px;
          color: #ffffff;
        }
        .nex-cr-modal-title-group span {
          font-size: 11px;
          color: #94a3b8;
        }
        .nex-cr-modal-close {
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.12);
          color: #94a3b8;
          width: 32px;
          height: 32px;
          border-radius: 8px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .nex-cr-modal-close:hover { color: #ffffff; background: rgba(255, 255, 255, 0.14); }
        .nex-cr-modal-body {
          padding: 14px 18px 18px 18px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .nex-cr-preview-stage {
          position: relative;
          border-radius: 14px;
          overflow: hidden;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: #050811;
        }
        #nexCrModalPreviewCanvas {
          display: block;
          width: 100%;
          height: auto;
        }
        .nex-cr-preview-overlay-meta {
          position: absolute;
          top: 10px;
          left: 10px;
          right: 10px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          pointer-events: none;
        }
        .nex-cr-tpl-badge {
          background: rgba(5, 8, 17, 0.85);
          border: 1px solid rgba(0, 242, 255, 0.4);
          color: #00f2ff;
          font-size: 11px;
          font-weight: 700;
          padding: 4px 10px;
          border-radius: 999px;
        }
        .nex-cr-shuffle-btn {
          pointer-events: auto;
          background: rgba(250, 204, 21, 0.94);
          color: #050811;
          border: none;
          border-radius: 999px;
          padding: 5px 12px;
          font-size: 11.5px;
          font-weight: 800;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
        }
        .nex-cr-shuffle-btn:active { transform: scale(0.96); }
        .nex-cr-tpl-info-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.08);
          padding: 8px 12px;
          border-radius: 10px;
        }
        .nex-cr-tpl-info-bar strong { display: block; font-size: 13.5px; color: #ffffff; }
        .nex-cr-tpl-info-bar small { display: block; font-size: 11px; color: #94a3b8; }
        .nex-cr-nav-arrows { display: flex; gap: 6px; }
        .nex-cr-arrow-btn {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.06);
          color: #f8fafc;
          cursor: pointer;
        }
        .nex-cr-thumb-strip {
          display: flex;
          gap: 8px;
          overflow-x: auto;
          padding: 4px 2px 6px 2px;
          scrollbar-width: thin;
        }
        .nex-cr-thumb-item {
          flex: 0 0 88px;
          background: #111827;
          border: 1.5px solid rgba(255, 255, 255, 0.1);
          border-radius: 10px;
          padding: 4px;
          cursor: pointer;
          display: flex;
          flex-direction: column;
          gap: 4px;
          text-align: center;
          color: #cbd5e1;
        }
        .nex-cr-thumb-item.active {
          border-color: #00ff66;
          background: rgba(0, 255, 102, 0.1);
          color: #00ff66;
        }
        .nex-cr-thumb-item canvas {
          width: 100%;
          height: auto;
          border-radius: 6px;
          display: block;
        }
        .nex-cr-thumb-item span {
          font-size: 9.5px;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .nex-cr-controls-row {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: flex-end;
        }
        .nex-cr-topic-wrap { flex: 1 1 230px; }
        .nex-cr-topic-wrap label,
        .nex-cr-duration-wrap label {
          display: block;
          font-size: 10.5px;
          font-weight: 700;
          color: #94a3b8;
          margin-bottom: 5px;
          letter-spacing: 0.4px;
        }
        .nex-cr-topic-wrap input {
          width: 100%;
          box-sizing: border-box;
          background: #141c2c;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 9px;
          padding: 8px 11px;
          color: #ffffff;
          font-size: 12.5px;
          outline: none;
        }
        .nex-cr-topic-wrap input:focus { border-color: #00f2ff; }
        .nex-cr-duration-pills { display: flex; gap: 6px; }
        .nex-cr-dur-pill {
          background: #141c2c;
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #cbd5e1;
          padding: 7px 10px;
          border-radius: 8px;
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .nex-cr-dur-pill.active {
          border-color: #00ff66;
          background: rgba(0, 255, 102, 0.14);
          color: #00ff66;
        }
        .nex-cr-launch-btn {
          width: 100%;
          background: linear-gradient(135deg, #facc15 0%, #00ff66 100%);
          color: #050811;
          border: none;
          border-radius: 12px;
          padding: 12px 16px;
          font-size: 13.5px;
          font-weight: 900;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          box-shadow: 0 6px 20px rgba(0, 255, 102, 0.28);
        }
        .nex-cr-launch-btn:active { transform: scale(0.98); }

        /* Chat Bubble Reactive Card */
        .nex-cr-card {
          width: 100%;
          min-width: 0;
          max-width: 360px;
          box-sizing: border-box;
          background: #0b111d;
          border: 1px solid rgba(250, 204, 21, 0.35);
          border-radius: 14px;
          overflow: hidden;
          color: #f8fafc;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
          margin-bottom: 4px;
        }
        .nex-cr-card *, .nex-cr-modal-window * { box-sizing: border-box; }
        @media (max-width: 440px) {
          .nex-cr-card { max-width: 100%; }
          .nex-cr-input-row { flex-wrap: nowrap; }
          .nex-cr-done-actions { flex-wrap: wrap; }
        }
        .nex-cr-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 9px 11px;
          background: rgba(15, 23, 42, 0.9);
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        }
        .nex-cr-card-brand {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
        }
        .nex-cr-card-brand i { color: #facc15; font-size: 15px; flex-shrink: 0; }
        .nex-cr-card-brand strong { display: block; font-size: 11px; font-weight: 800; letter-spacing: 0.4px; color: #ffffff; }
        .nex-cr-card-brand small {
          display: block;
          font-size: 10px;
          color: #94a3b8;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 135px;
        }
        .nex-cr-phase-pill {
          font-size: 9.5px;
          font-weight: 800;
          padding: 3px 8px;
          border-radius: 999px;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .nex-cr-phase-pill.state-open {
          background: rgba(0, 255, 102, 0.14);
          color: #00ff66;
          border: 1px solid rgba(0, 255, 102, 0.35);
        }
        .nex-cr-phase-pill.state-reveal {
          background: rgba(250, 204, 21, 0.16);
          color: #facc15;
          border: 1px solid rgba(250, 204, 21, 0.4);
        }
        .nex-cr-phase-pill.state-done {
          background: rgba(0, 242, 255, 0.16);
          color: #00f2ff;
          border: 1px solid rgba(0, 242, 255, 0.4);
        }
        .nex-cr-timer-strip {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 5px 10px;
          background: #080d17;
        }
        .nex-cr-timer-bar {
          height: 6px;
          border-radius: 999px;
          background: #00ff66;
          transition: width 0.24s linear, background-color 0.25s ease;
          flex: 1;
        }
        .nex-cr-timer-text {
          font-size: 10.5px;
          font-weight: 800;
          font-family: monospace;
          color: #e2e8f0;
          min-width: 34px;
          text-align: right;
        }
        .nex-cr-stage {
          position: relative;
          background: #050811;
          width: 100%;
        }
        .nex-cr-canvas {
          display: block;
          width: 100%;
          height: auto;
        }
        .nex-cr-reveal-overlay {
          position: absolute;
          inset: 0;
          background: linear-gradient(to bottom, rgba(5, 8, 17, 0.14) 0%, rgba(5, 8, 17, 0.78) 45%, rgba(5, 8, 17, 0.92) 100%);
          backdrop-filter: blur(1.5px);
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          padding: 8px;
          gap: 6px;
          overflow-y: auto;
        }
        .nex-cr-reveal-title {
          font-size: 10px;
          font-weight: 800;
          color: #facc15;
          display: flex;
          align-items: center;
          gap: 6px;
          text-shadow: 0 1px 4px #000;
          margin-bottom: auto;
        }
        .nex-cr-captions-stack {
          display: flex;
          flex-direction: column;
          gap: 5px;
          max-height: 185px;
          overflow-y: auto;
        }
        .nex-cr-caption-option {
          width: 100%;
          background: rgba(15, 23, 42, 0.92);
          border: 1.5px solid rgba(255, 255, 255, 0.2);
          border-radius: 9px;
          padding: 7px 9px;
          color: #ffffff;
          display: flex;
          align-items: center;
          gap: 7px;
          cursor: pointer;
          text-align: left;
          font-size: 12px;
          transition: border-color 0.15s ease, transform 0.12s ease;
        }
        .nex-cr-caption-option:hover { border-color: #facc15; }
        .nex-cr-caption-option.voted {
          border-color: #00ff66;
          background: rgba(0, 255, 102, 0.18);
        }
        .nex-cr-opt-num {
          font-size: 10px;
          font-weight: 800;
          color: #00f2ff;
          flex-shrink: 0;
        }
        .nex-cr-opt-text {
          flex: 1;
          font-weight: 600;
          line-height: 1.3;
          word-break: break-word;
        }
        .nex-cr-opt-votes {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 11px;
          font-weight: 800;
          color: #facc15;
          background: rgba(0, 0, 0, 0.45);
          padding: 2px 7px;
          border-radius: 999px;
          flex-shrink: 0;
        }
        .nex-cr-card-footer {
          padding: 9px 11px 11px 11px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          background: #0d1424;
        }
        .nex-cr-blind-meta {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          font-size: 10.5px;
          color: #94a3b8;
        }
        .nex-cr-input-row {
          display: flex;
          gap: 6px;
          align-items: center;
        }
        .nex-cr-caption-input {
          flex: 1;
          min-width: 0;
          background: #141e33;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 9px;
          padding: 8px 10px;
          color: #ffffff;
          font-size: 12px;
          outline: none;
        }
        .nex-cr-caption-input:focus { border-color: #00ff66; }
        .nex-cr-submit-btn {
          background: #00ff66;
          color: #050811;
          border: none;
          border-radius: 9px;
          padding: 8px 12px;
          font-size: 11.5px;
          font-weight: 800;
          cursor: pointer;
          white-space: nowrap;
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .nex-cr-locked-pill {
          background: rgba(0, 255, 102, 0.1);
          border: 1px solid rgba(0, 255, 102, 0.28);
          border-radius: 9px;
          padding: 7px 10px;
          font-size: 11.5px;
          color: #a7f3d0;
          display: flex;
          align-items: center;
          gap: 7px;
          word-break: break-word;
        }
        .nex-cr-host-reveal-btn,
        .nex-cr-tally-now-btn {
          width: 100%;
          background: rgba(250, 204, 21, 0.16);
          border: 1px solid rgba(250, 204, 21, 0.45);
          color: #facc15;
          border-radius: 9px;
          padding: 7px 10px;
          font-size: 11.5px;
          font-weight: 800;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }
        .nex-cr-reveal-footer {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .nex-cr-vote-hint {
          font-size: 11px;
          color: #cbd5e1;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .nex-cr-done-banner {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .nex-cr-winner-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          font-weight: 800;
          color: #facc15;
        }
        .nex-cr-xp-badge {
          background: rgba(0, 255, 102, 0.15);
          border: 1px solid rgba(0, 255, 102, 0.4);
          color: #00ff66;
          font-size: 10.5px;
          font-weight: 800;
          padding: 3px 8px;
          border-radius: 999px;
        }
        .nex-cr-standings-mini {
          display: flex;
          flex-direction: column;
          gap: 4px;
          background: rgba(255, 255, 255, 0.03);
          border-radius: 8px;
          padding: 6px 8px;
        }
        .nex-cr-standing-row {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          font-size: 10.5px;
          color: #94a3b8;
        }
        .nex-cr-standing-row.is-first { color: #f8fafc; font-weight: 700; }
        .nex-cr-done-actions {
          display: flex;
          gap: 6px;
        }
        .nex-cr-download-btn {
          flex: 1;
          background: linear-gradient(135deg, #00f2ff 0%, #00ff66 100%);
          color: #050811;
          border: none;
          border-radius: 9px;
          padding: 8px 12px;
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }
        .nex-cr-replay-btn {
          background: rgba(255, 255, 255, 0.08);
          border: 1px solid rgba(255, 255, 255, 0.16);
          color: #e2e8f0;
          border-radius: 9px;
          padding: 8px 11px;
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
      `;
      document.head.appendChild(style);
    }

    drawTemplate(canvas, templateIndex, options = {}) {
      drawTemplateOnCanvas(canvas, templateIndex, options);
    }
  }

  window.NexCaptionRoulette = new CaptionRouletteEngine();
})();
