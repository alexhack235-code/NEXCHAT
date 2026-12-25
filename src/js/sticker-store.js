/**
 * NEXCHAT WhatsApp-Style Sticker Store & Custom Sticker Studio
 * 
 * Capabilities:
 * - Local Device Storage: IndexedDB (App Data Store) with LocalStorage fallback
 * - WhatsApp-style Die-Cut Sticker Creator Canvas Studio
 * - Preset High-Definition Sticker Packs (Cyber, Memes, Reactions)
 * - Transparent Sticker Message Dispatch & In-Chat Rendering
 */

(function () {
  'use strict';

  const DB_NAME = 'NexChatStickerDB';
  const DB_VERSION = 2;
  const STORE_NAME = 'user_stickers';
  const PACKS_STORE_NAME = 'sticker_packs';
  const META_STORE_NAME = 'sticker_meta';
  const LS_FAVS_KEY = 'nex_sticker_favs_v1';
  const LS_RECENTS_KEY = 'nex_sticker_recents_v1';
  const LS_PACKS_KEY = 'nex_sticker_packs_v1';
  const MAX_RECENTS = 36;

  // Preset Sticker Collections (High-Fidelity SVG / Vector Art Data)
  const PRESET_PACKS = [
    {
      id: 'cyber',
      name: 'Cyber Squad',
      icon: 'fa-bolt',
      stickers: [
        {
          id: 'cyber_cat',
          name: 'Cyber Cat',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <filter id="c-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#00f2fe" flood-opacity="0.8"/>
            </filter>
            <path d="M 50 140 C 40 100 45 60 70 40 L 95 80 L 105 80 L 130 40 C 155 60 160 100 150 140 C 135 165 65 165 50 140 Z" fill="#0b0f19" stroke="#ffffff" stroke-width="8" filter="url(#c-glow)"/>
            <circle cx="80" cy="115" r="14" fill="#00ff66"/>
            <circle cx="120" cy="115" r="14" fill="#00f2fe"/>
            <path d="M 75 115 L 85 115 M 115 115 L 125 115" stroke="#000" stroke-width="4" stroke-linecap="round"/>
            <polygon points="100,128 92,136 108,136" fill="#fe2c55"/>
            <path d="M 90 142 Q 100 150 110 142" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>
            <text x="100" y="180" font-family="'Impact', sans-serif" font-size="20" fill="#fff" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">CYBER CAT</text>
          </svg>`
        },
        {
          id: 'chronex_core',
          name: 'ChronEX AI',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="100" r="75" fill="#060913" stroke="#ffffff" stroke-width="8"/>
            <circle cx="100" cy="100" r="58" fill="none" stroke="#00ff66" stroke-width="5" stroke-dasharray="12 6"/>
            <polygon points="100,50 135,75 135,125 100,150 65,125 65,75" fill="none" stroke="#00f2fe" stroke-width="6"/>
            <circle cx="100" cy="100" r="22" fill="#00ff66"/>
            <text x="100" y="107" font-family="'Impact', sans-serif" font-size="19" fill="#000" font-weight="900" text-anchor="middle">AI</text>
            <text x="100" y="184" font-family="'Impact', sans-serif" font-size="18" fill="#fff" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">CHRONEX 3.8</text>
          </svg>`
        },
        {
          id: 'gg_wp',
          name: 'GG WP',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <rect x="25" y="45" width="150" height="110" rx="24" fill="#0f172a" stroke="#ffffff" stroke-width="8"/>
            <text x="100" y="105" font-family="'Impact', sans-serif" font-size="44" fill="#ffd700" stroke="#000" stroke-width="5" text-anchor="middle" paint-order="stroke fill">GG WP</text>
            <text x="100" y="135" font-family="'Impact', sans-serif" font-size="18" fill="#38bdf8" stroke="#000" stroke-width="2" text-anchor="middle" paint-order="stroke fill">WELL PLAYED</text>
          </svg>`
        },
        {
          id: 'level_up',
          name: 'Level Up',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <path d="M 100 25 L 170 70 L 170 145 L 100 185 L 30 145 L 30 70 Z" fill="#1e1035" stroke="#ffffff" stroke-width="8"/>
            <polygon points="100,55 125,95 75,95" fill="#e8b84b"/>
            <polygon points="100,85 125,125 75,125" fill="#00ff66"/>
            <text x="100" y="160" font-family="'Impact', sans-serif" font-size="24" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">LEVEL UP!</text>
          </svg>`
        },
        {
          id: 'hacker_root',
          name: 'Root Access',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <rect x="25" y="40" width="150" height="120" rx="18" fill="#020617" stroke="#ffffff" stroke-width="8"/>
            <circle cx="45" cy="58" r="5" fill="#ff5f56"/>
            <circle cx="62" cy="58" r="5" fill="#ffbd2e"/>
            <circle cx="79" cy="58" r="5" fill="#27c93f"/>
            <text x="100" y="100" font-family="'Courier New', monospace" font-size="20" font-weight="900" fill="#00ff66" text-anchor="middle"># root:~$</text>
            <text x="100" y="132" font-family="'Impact', sans-serif" font-size="19" fill="#00f2fe" stroke="#000" stroke-width="2" text-anchor="middle" paint-order="stroke fill">GRANTED</text>
          </svg>`
        },
        {
          id: 'diamond_hands',
          name: 'Diamond Hands',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <polygon points="100,35 155,75 100,165 45,75" fill="#0ea5e9" stroke="#ffffff" stroke-width="8"/>
            <polygon points="100,35 125,75 100,165 75,75" fill="#38bdf8"/>
            <line x1="45" y1="75" x2="155" y2="75" stroke="#ffffff" stroke-width="4"/>
            <text x="100" y="185" font-family="'Impact', sans-serif" font-size="22" fill="#ffd700" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">HODL</text>
          </svg>`
        }
      ]
    },
    {
      id: 'memes',
      name: 'Memes & Vibes',
      icon: 'fa-face-laugh-squint',
      stickers: [
        {
          id: 'pepe_chill',
          name: 'Chill Frog',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <ellipse cx="100" cy="110" rx="70" ry="55" fill="#588d3d" stroke="#ffffff" stroke-width="8"/>
            <ellipse cx="75" cy="70" rx="22" ry="22" fill="#588d3d" stroke="#ffffff" stroke-width="7"/>
            <ellipse cx="125" cy="70" rx="22" ry="22" fill="#588d3d" stroke="#ffffff" stroke-width="7"/>
            <circle cx="75" cy="70" r="10" fill="#fff"/>
            <circle cx="78" cy="70" r="5" fill="#000"/>
            <circle cx="125" cy="70" r="10" fill="#fff"/>
            <circle cx="128" cy="70" r="5" fill="#000"/>
            <path d="M 60 125 Q 100 150 140 125" stroke="#2d4a1f" stroke-width="6" fill="none" stroke-linecap="round"/>
            <text x="100" y="180" font-family="'Impact', sans-serif" font-size="22" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">CHILL</text>
          </svg>`
        },
        {
          id: 'mind_blown',
          name: 'Mind Blown',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="115" r="55" fill="#facc15" stroke="#ffffff" stroke-width="8"/>
            <!-- Brain explosion cloud -->
            <path d="M 50 80 Q 70 30 100 45 Q 130 30 150 80 Q 170 100 140 115 L 60 115 Q 30 100 50 80 Z" fill="#ec4899" stroke="#ffffff" stroke-width="7"/>
            <ellipse cx="80" cy="120" rx="7" ry="12" fill="#000"/>
            <ellipse cx="120" cy="120" rx="7" ry="12" fill="#000"/>
            <ellipse cx="100" cy="145" rx="14" ry="16" fill="#78350f"/>
            <text x="100" y="185" font-family="'Impact', sans-serif" font-size="20" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">MIND BLOWN</text>
          </svg>`
        },
        {
          id: 'lit_fire',
          name: 'LIT',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <path d="M 100 25 C 125 70 170 100 160 145 C 150 180 115 185 100 185 C 85 185 50 180 40 145 C 30 100 75 70 100 25 Z" fill="#ef4444" stroke="#ffffff" stroke-width="8"/>
            <path d="M 100 70 C 115 100 140 120 135 150 C 130 170 110 175 100 175 C 90 175 70 170 65 150 C 60 120 85 100 100 70 Z" fill="#f59e0b"/>
            <path d="M 100 110 C 108 125 120 135 118 155 C 115 168 105 170 100 170 C 95 170 85 168 82 155 C 80 135 92 125 100 110 Z" fill="#fef08a"/>
            <text x="100" y="160" font-family="'Impact', sans-serif" font-size="32" fill="#fff" stroke="#000" stroke-width="5" text-anchor="middle" paint-order="stroke fill">LIT!</text>
          </svg>`
        },
        {
          id: 'bruh_moment',
          name: 'Bruh',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="100" r="68" fill="#facc15" stroke="#ffffff" stroke-width="8"/>
            <line x1="65" y1="88" x2="88" y2="88" stroke="#000" stroke-width="8" stroke-linecap="round"/>
            <line x1="112" y1="88" x2="135" y2="88" stroke="#000" stroke-width="8" stroke-linecap="round"/>
            <line x1="75" y1="130" x2="125" y2="130" stroke="#000" stroke-width="8" stroke-linecap="round"/>
            <text x="100" y="180" font-family="'Impact', sans-serif" font-size="28" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">BRUH...</text>
          </svg>`
        }
      ]
    },
    {
      id: 'reactions',
      name: 'Reactions',
      icon: 'fa-thumbs-up',
      stickers: [
        {
          id: 'lgtm',
          name: 'LGTM',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <rect x="25" y="45" width="150" height="110" rx="22" fill="#059669" stroke="#ffffff" stroke-width="8"/>
            <path d="M 65 100 L 90 125 L 140 75" stroke="#ffffff" stroke-width="14" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
            <text x="100" y="145" font-family="'Impact', sans-serif" font-size="22" fill="#fff" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">LGTM</text>
          </svg>`
        },
        {
          id: 'approved_stamp',
          name: 'Approved',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <rect x="25" y="55" width="150" height="90" rx="14" fill="#dc2626" stroke="#ffffff" stroke-width="8" transform="rotate(-8 100 100)"/>
            <text x="100" y="112" font-family="'Impact', sans-serif" font-size="28" fill="#fff" stroke="#7f1d1d" stroke-width="3" text-anchor="middle" transform="rotate(-8 100 100)" paint-order="stroke fill">APPROVED</text>
          </svg>`
        },
        {
          id: 'one_hundred',
          name: '100%',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="100" r="70" fill="#dc2626" stroke="#ffffff" stroke-width="8"/>
            <text x="100" y="115" font-family="'Impact', sans-serif" font-size="48" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">100</text>
            <line x1="55" y1="130" x2="145" y2="130" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
            <line x1="55" y1="140" x2="145" y2="140" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
          </svg>`
        },
        {
          id: 'big_brain',
          name: 'Big Brain',
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <ellipse cx="100" cy="90" rx="65" ry="50" fill="#a855f7" stroke="#ffffff" stroke-width="8"/>
            <path d="M 60 85 C 80 50 120 50 140 85 M 75 90 C 85 70 115 70 125 90" stroke="#fff" stroke-width="4" fill="none"/>
            <text x="100" y="165" font-family="'Impact', sans-serif" font-size="22" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">BIG BRAIN</text>
          </svg>`
        }
      ]
    },
    {
      id: 'video_sound',
      name: 'Video & Audio',
      icon: 'fa-film',
      stickers: [
        {
          id: 'kinetic_pulse',
          name: 'Sonic Pulse',
          soundPreset: 'bass_drop',
          isAnimated: true,
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="100" r="76" fill="#07131e" stroke="#00ff88" stroke-width="6">
              <animate attributeName="r" values="70;78;70" dur="1.1s" repeatCount="indefinite"/>
            </circle>
            <circle cx="100" cy="100" r="54" fill="none" stroke="#00d4ff" stroke-width="4" stroke-dasharray="18 10">
              <animateTransform attributeName="transform" type="rotate" from="0 100 100" to="360 100 100" dur="4s" repeatCount="indefinite"/>
            </circle>
            <g fill="#00ff88">
              <rect x="64" y="80" width="10" height="40" rx="5"><animate attributeName="height" values="24;68;24" dur="0.7s" repeatCount="indefinite"/><animate attributeName="y" values="88;66;88" dur="0.7s" repeatCount="indefinite"/></rect>
              <rect x="82" y="65" width="10" height="70" rx="5" fill="#00d4ff"><animate attributeName="height" values="70;28;70" dur="0.65s" repeatCount="indefinite"/><animate attributeName="y" values="65;86;65" dur="0.65s" repeatCount="indefinite"/></rect>
              <rect x="100" y="55" width="10" height="90" rx="5"><animate attributeName="height" values="36;86;36" dur="0.58s" repeatCount="indefinite"/><animate attributeName="y" values="82;57;82" dur="0.58s" repeatCount="indefinite"/></rect>
              <rect x="118" y="68" width="10" height="64" rx="5" fill="#00d4ff"><animate attributeName="height" values="66;26;66" dur="0.72s" repeatCount="indefinite"/><animate attributeName="y" values="67;87;67" dur="0.72s" repeatCount="indefinite"/></rect>
              <rect x="136" y="80" width="10" height="40" rx="5"><animate attributeName="height" values="24;58;24" dur="0.62s" repeatCount="indefinite"/><animate attributeName="y" values="88;71;88" dur="0.62s" repeatCount="indefinite"/></rect>
            </g>
            <text x="100" y="176" font-family="'Impact', sans-serif" font-size="18" fill="#ffffff" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">BASS DROP</text>
          </svg>`
        },
        {
          id: 'neon_heartbeat',
          name: 'Neon Heart',
          soundPreset: 'sci_fi_chime',
          isAnimated: true,
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <g>
              <animateTransform attributeName="transform" type="scale" values="1;1.1;0.96;1.08;1" dur="1.15s" repeatCount="indefinite" additive="sum" />
              <path d="M100 160 C55 128 28 96 28 65 C28 42 46 26 68 26 C82 26 94 34 100 45 C106 34 118 26 132 26 C154 26 172 42 172 65 C172 96 145 128 100 160 Z" fill="#e11d48" stroke="#ffffff" stroke-width="7"/>
            </g>
            <path d="M55 95 L78 95 L88 74 L100 116 L112 82 L122 95 L145 95" fill="none" stroke="#67e8f9" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="140">
              <animate attributeName="stroke-dashoffset" from="140" to="0" dur="1.15s" repeatCount="indefinite"/>
            </path>
            <text x="100" y="185" font-family="'Impact', sans-serif" font-size="19" fill="#ffffff" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">HEARTBEAT</text>
          </svg>`
        },
        {
          id: 'laser_zap_motion',
          name: 'Laser Bolt',
          soundPreset: 'laser_zap',
          isAnimated: true,
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="100" r="76" fill="#0f172a" stroke="#38bdf8" stroke-width="6"/>
            <polygon points="112,32 62,108 102,108 86,168 142,88 102,88" fill="#ffd700" stroke="#ffffff" stroke-width="5">
              <animate attributeName="opacity" values="1;0.65;1;0.9;1" dur="0.45s" repeatCount="indefinite"/>
              <animateTransform attributeName="transform" type="translate" values="0,0;0,-4;0,0" dur="0.6s" repeatCount="indefinite"/>
            </polygon>
            <text x="100" y="184" font-family="'Impact', sans-serif" font-size="18" fill="#67e8f9" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">HYPER ZAP</text>
          </svg>`
        },
        {
          id: 'applause_orbit',
          name: 'Gold Star FX',
          soundPreset: 'applause_burst',
          isAnimated: true,
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <polygon points="100,26 121,72 172,78 134,113 144,164 100,139 56,164 66,113 28,78 79,72" fill="#f59e0b" stroke="#ffffff" stroke-width="7">
              <animateTransform attributeName="transform" type="rotate" values="-6 100 100;6 100 100;-6 100 100" dur="1.4s" repeatCount="indefinite"/>
            </polygon>
            <text x="100" y="185" font-family="'Impact', sans-serif" font-size="19" fill="#ffffff" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">LEGENDARY</text>
          </svg>`
        },
        {
          id: 'cyber_laugh_motion',
          name: 'HAHA Motion',
          soundPreset: 'pop_laugh',
          isAnimated: true,
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <rect x="24" y="42" width="152" height="112" rx="26" fill="#7c3aed" stroke="#ffffff" stroke-width="7">
              <animateTransform attributeName="transform" type="rotate" values="-4 100 100;4 100 100;-4 100 100" dur="0.55s" repeatCount="indefinite"/>
            </rect>
            <text x="100" y="106" font-family="'Impact', sans-serif" font-size="38" fill="#00ff88" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">HAHAHA!</text>
            <text x="100" y="136" font-family="'Impact', sans-serif" font-size="16" fill="#ffffff" text-anchor="middle">SOUND ON</text>
          </svg>`
        },
        {
          id: 'hype_radar_siren',
          name: 'Alert Siren',
          soundPreset: 'hype_siren',
          isAnimated: true,
          svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="100" r="78" fill="none" stroke="#ff2a5f" stroke-width="5" opacity="0.7">
              <animate attributeName="r" values="42;84" dur="1s" repeatCount="indefinite"/>
              <animate attributeName="opacity" values="0.9;0" dur="1s" repeatCount="indefinite"/>
            </circle>
            <circle cx="100" cy="100" r="56" fill="#0b0f19" stroke="#ff2a5f" stroke-width="6"/>
            <text x="100" y="108" font-family="'Impact', sans-serif" font-size="28" fill="#ff5f7e" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">HYPE!</text>
          </svg>`
        }
      ]
    }
  ];

  let _activeAudioNode = null;
  function playNexStickerAudio(meta = {}) {
    try {
      if (_activeAudioNode) {
        try { _activeAudioNode.pause(); } catch (_) {}
        _activeAudioNode = null;
      }
      if (meta && meta.audioUrl) {
        const audio = new Audio(meta.audioUrl);
        audio.volume = 0.88;
        _activeAudioNode = audio;
        audio.play().catch(() => {});
        return true;
      }
      const preset = meta?.soundPreset || 'sci_fi_chime';
      if (preset === 'none') return false;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      const ctx = window.__nexStickerAudioCtx || (window.__nexStickerAudioCtx = new AudioCtx());
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const now = ctx.currentTime;

      const tone = (freqStart, freqEnd, dur, type = 'sine', startOffset = 0, vol = 0.16) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freqStart, now + startOffset);
        osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), now + startOffset + dur);
        gain.gain.setValueAtTime(0.001, now + startOffset);
        gain.gain.linearRampToValueAtTime(vol, now + startOffset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + startOffset + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.03);
      };

      if (preset === 'bass_drop') {
        tone(170, 42, 0.55, 'sawtooth', 0, 0.2);
        tone(95, 36, 0.65, 'sine', 0.04, 0.25);
      } else if (preset === 'laser_zap') {
        tone(1200, 180, 0.24, 'sawtooth', 0, 0.16);
        tone(980, 140, 0.22, 'triangle', 0.12, 0.14);
      } else if (preset === 'applause_burst') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => tone(f, f * 1.02, 0.32, 'triangle', idx * 0.06, 0.14));
      } else if (preset === 'pop_laugh') {
        [420, 560, 480, 640, 580].forEach((f, idx) => tone(f, f * 1.25, 0.1, 'sine', idx * 0.085, 0.16));
      } else if (preset === 'hype_siren') {
        tone(540, 880, 0.22, 'sawtooth', 0, 0.13);
        tone(880, 540, 0.22, 'sawtooth', 0.22, 0.13);
      } else {
        tone(587.33, 880, 0.24, 'sine', 0, 0.15);
        tone(880, 1174.66, 0.34, 'triangle', 0.09, 0.14);
      }
      return true;
    } catch (_) {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    window.playNexStickerAudio = playNexStickerAudio;
  }

  class NexStickerStore {
    constructor() {
      this.db = null;
      this._dbReadyPromise = null;
      this._renderPackSeq = 0;
      this.activePack = 'my_stickers';
      this.initDB();
      this.bindUI();
    }

    // ─── 1. App Data Store (IndexedDB) ───
    initDB() {
      if (this._dbReadyPromise) return this._dbReadyPromise;

      this._dbReadyPromise = new Promise((resolve) => {
        if (typeof window === 'undefined' || !window.indexedDB) {
          console.warn('[NexStickers] IndexedDB not available, using localStorage fallback');
          resolve(null);
          return;
        }

        let settled = false;
        const finish = (dbInstance) => {
          if (settled) return;
          settled = true;
          this.db = dbInstance || null;
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            try {
              window.dispatchEvent(new CustomEvent('nex:sticker-store-ready', { detail: { ready: Boolean(this.db) } }));
              window.dispatchEvent(new CustomEvent('nex:stickers-updated'));
            } catch (_) {}
          }
          resolve(this.db);
        };

        try {
          const request = indexedDB.open(DB_NAME, DB_VERSION);
          request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
              store.createIndex('pack', 'pack', { unique: false });
              store.createIndex('createdAt', 'createdAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(PACKS_STORE_NAME)) {
              const pStore = db.createObjectStore(PACKS_STORE_NAME, { keyPath: 'id' });
              pStore.createIndex('createdAt', 'createdAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(META_STORE_NAME)) {
              db.createObjectStore(META_STORE_NAME, { keyPath: 'key' });
            }
          };
          request.onsuccess = (e) => {
            const db = e.target.result;
            if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
              console.log('[NexStickers] IndexedDB App Data Store initialized.');
            }
            // Migrate any legacy localStorage fallback stickers cleanly into IndexedDB
            try {
              const legacyRaw = localStorage.getItem('nex_custom_stickers');
              if (legacyRaw) {
                const legacyList = JSON.parse(legacyRaw);
                if (Array.isArray(legacyList) && legacyList.length > 0) {
                  const tx = db.transaction([STORE_NAME], 'readwrite');
                  const store = tx.objectStore(STORE_NAME);
                  legacyList.forEach((item) => {
                    if (item && item.id) store.put(item);
                  });
                  tx.oncomplete = () => {
                    try { localStorage.removeItem('nex_custom_stickers'); } catch (_) {}
                    finish(db);
                  };
                  tx.onerror = () => finish(db);
                  tx.onabort = () => finish(db);
                  return;
                }
              }
            } catch (_) {}
            finish(db);
          };
          request.onerror = (e) => {
            console.error('[NexStickers] IndexedDB error:', e);
            finish(null);
          };
          request.onblocked = () => {
            console.warn('[NexStickers] IndexedDB open blocked, falling back.');
            finish(null);
          };
        } catch (err) {
          console.error('[NexStickers] IndexedDB open exception:', err);
          finish(null);
        }
      });

      return this._dbReadyPromise;
    }

    async saveCustomSticker(sticker) {
      const db = this.db || (await this.initDB());
      const notify = () => {
        try { window.dispatchEvent(new CustomEvent('nex:stickers-updated')); } catch (_) {}
      };
      if (db) {
        return new Promise((resolve, reject) => {
          try {
            const tx = db.transaction([STORE_NAME], 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            store.put(sticker);
            tx.oncomplete = () => { notify(); resolve(sticker); };
            tx.onerror = (err) => reject(tx.error || err);
            tx.onabort = (err) => reject(tx.error || err);
          } catch (err) {
            reject(err);
          }
        });
      } else {
        // LocalStorage fallback
        try {
          const list = JSON.parse(localStorage.getItem('nex_custom_stickers') || '[]');
          const idx = list.findIndex(s => s.id === sticker.id);
          if (idx >= 0) list[idx] = sticker;
          else list.push(sticker);
          localStorage.setItem('nex_custom_stickers', JSON.stringify(list));
          notify();
          return sticker;
        } catch (e) {
          console.error(e);
          throw e;
        }
      }
    }

    async getCustomStickers() {
      const db = this.db || (await this.initDB());
      if (db) {
        return new Promise((resolve) => {
          try {
            const tx = db.transaction([STORE_NAME], 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
            tx.onabort = () => resolve([]);
          } catch (_) {
            resolve([]);
          }
        });
      } else {
        try {
          return JSON.parse(localStorage.getItem('nex_custom_stickers') || '[]');
        } catch (e) {
          return [];
        }
      }
    }

    async deleteCustomSticker(id) {
      const db = this.db || (await this.initDB());
      const notify = () => {
        try { window.dispatchEvent(new CustomEvent('nex:stickers-updated')); } catch (_) {}
      };
      if (db) {
        return new Promise((resolve, reject) => {
          try {
            const tx = db.transaction([STORE_NAME], 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            store.delete(id);
            tx.oncomplete = () => { notify(); resolve(true); };
            tx.onerror = (err) => reject(tx.error || err || new Error('Failed to delete custom sticker'));
            tx.onabort = (err) => reject(tx.error || err || new Error('Delete custom sticker aborted'));
          } catch (err) {
            reject(err);
          }
        });
      } else {
        try {
          const list = JSON.parse(localStorage.getItem('nex_custom_stickers') || '[]').filter(s => s.id !== id);
          localStorage.setItem('nex_custom_stickers', JSON.stringify(list));
          notify();
          return true;
        } catch (e) {
          console.error(e);
          return false;
        }
      }
    }

    // ─── Local-First Metadata, Favourites, Recents & Packs (R4 + R5) ───
    _normalizeStickerRecord(raw = {}) {
      const dataUrl = raw.dataUrl || raw.url || raw.downloadURL || raw.imageUrl || raw.src || '';
      const fType = String(raw.mimeType || raw.fileType || '').toLowerCase();
      const isVideoSticker = Boolean(
        raw.isVideoSticker ||
        fType.startsWith('video/') ||
        /\.(mp4|webm|mov|m4v)([?#].*)?$/i.test(dataUrl) ||
        /^data:video\//i.test(dataUrl)
      );
      const isGifSticker = Boolean(
        raw.isGifSticker ||
        raw.isGif ||
        fType === 'image/gif' ||
        /^data:image\/gif/i.test(dataUrl) ||
        /\.gif([?#].*)?$/i.test(dataUrl)
      );
      const soundPreset = raw.soundPreset && raw.soundPreset !== 'none' ? raw.soundPreset : null;
      const audioUrl = raw.audioUrl || null;
      const hasAudio = Boolean(raw.hasAudio || audioUrl || soundPreset || isVideoSticker);
      const id = raw.id || this._deriveStickerId(dataUrl, raw.name);
      return {
        id,
        name: raw.name || raw.caption || raw.label || (isVideoSticker ? 'Video Sticker' : 'Sticker'),
        dataUrl,
        url: dataUrl,
        pack: raw.pack || 'my_stickers',
        packId: raw.packId || null,
        packName: raw.packName || (raw.source === 'whatsapp' ? 'WhatsApp Pack' : raw.source === 'telegram' ? 'Telegram Pack' : 'NexChat'),
        creator: raw.creator || raw.senderName || raw.author || (raw.source === 'whatsapp' ? 'WhatsApp' : raw.source === 'telegram' ? 'Telegram' : 'Custom Sticker'),
        source: raw.source || 'local',
        isVideoSticker,
        isGifSticker,
        mimeType: raw.mimeType || (isVideoSticker ? 'video/mp4' : (isGifSticker ? 'image/gif' : 'image/webp')),
        hasAudio,
        audioUrl,
        soundPreset,
        createdAt: raw.createdAt || Date.now()
      };
    }

    _deriveStickerId(dataUrl, name) {
      const str = String(dataUrl || name || 'stk');
      let h = 2166136261;
      const len = Math.min(str.length, 4096);
      for (let i = 0; i < len; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return 'stk_h_' + (h >>> 0).toString(36) + '_' + str.length.toString(36);
    }

    _readMetaLocal(lsKey) {
      try {
        const raw = localStorage.getItem(lsKey);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    }

    _writeMetaLocal(lsKey, list) {
      try {
        localStorage.setItem(lsKey, JSON.stringify(list));
      } catch (_) {
        // Fallback: store compact entries without huge dataUrls if quota exceeded
        try {
          const compact = list.slice(0, 20).map((item) => {
            if (item && typeof item.dataUrl === 'string' && item.dataUrl.length > 64 * 1024) {
              return { ...item, dataUrl: '', url: '' };
            }
            return item;
          });
          localStorage.setItem(lsKey, JSON.stringify(compact));
        } catch (_) {}
      }
    }

    async _getMetaValue(key, lsKey) {
      const db = this.db || (await this.initDB());
      if (db && db.objectStoreNames.contains(META_STORE_NAME)) {
        return new Promise((resolve) => {
          try {
            const tx = db.transaction([META_STORE_NAME], 'readonly');
            const req = tx.objectStore(META_STORE_NAME).get(key);
            req.onsuccess = () => {
              const val = req.result && Array.isArray(req.result.value) ? req.result.value : null;
              if (val) {
                resolve(val);
              } else {
                resolve(this._readMetaLocal(lsKey));
              }
            };
            req.onerror = () => resolve(this._readMetaLocal(lsKey));
            tx.onabort = () => resolve(this._readMetaLocal(lsKey));
          } catch (_) {
            resolve(this._readMetaLocal(lsKey));
          }
        });
      }
      return this._readMetaLocal(lsKey);
    }

    async _setMetaValue(key, lsKey, list) {
      this._writeMetaLocal(lsKey, list);
      const db = this.db || (await this.initDB());
      if (db && db.objectStoreNames.contains(META_STORE_NAME)) {
        return new Promise((resolve) => {
          try {
            const tx = db.transaction([META_STORE_NAME], 'readwrite');
            tx.objectStore(META_STORE_NAME).put({ key, value: list, updatedAt: Date.now() });
            tx.oncomplete = () => resolve(list);
            tx.onerror = () => resolve(list);
            tx.onabort = () => resolve(list);
          } catch (_) {
            resolve(list);
          }
        });
      }
      return list;
    }

    _matchesSticker(a, b) {
      if (!a || !b) return false;
      if (a.id && b.id && a.id === b.id) return true;
      const urlA = a.dataUrl || a.url || a.downloadURL || a.imageUrl || '';
      const urlB = b.dataUrl || b.url || b.downloadURL || b.imageUrl || '';
      return Boolean(urlA && urlB && urlA === urlB);
    }

    getPresetPacks() {
      return PRESET_PACKS.map((pack) => ({
        id: pack.id,
        name: pack.name,
        icon: pack.icon,
        isPreset: true,
        stickers: pack.stickers.map((s) => {
          const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(s.svg)}`;
          return {
            id: s.id,
            name: s.name,
            dataUrl,
            url: dataUrl,
            svg: s.svg,
            pack: pack.id,
            packId: pack.id,
            packName: pack.name,
            creator: 'NexChat',
            source: 'preset',
            isVideoSticker: false,
            mimeType: 'image/svg+xml',
            hasAudio: Boolean(s.soundPreset || s.audioUrl),
            soundPreset: s.soundPreset || null,
            audioUrl: s.audioUrl || null
          };
        })
      }));
    }

    isFavouriteStickerSync(stickerOrId) {
      const favs = this._readMetaLocal(LS_FAVS_KEY);
      if (typeof stickerOrId === 'string') {
        return favs.some((f) => f && (f.id === stickerOrId || f.dataUrl === stickerOrId || f.url === stickerOrId));
      }
      return favs.some((f) => this._matchesSticker(f, stickerOrId));
    }

    async isFavouriteSticker(stickerOrId) {
      const favs = await this._getMetaValue('favourites', LS_FAVS_KEY);
      if (typeof stickerOrId === 'string') {
        return favs.some((f) => f && (f.id === stickerOrId || f.dataUrl === stickerOrId || f.url === stickerOrId));
      }
      return favs.some((f) => this._matchesSticker(f, stickerOrId));
    }

    async getFavouriteStickers() {
      return await this._getMetaValue('favourites', LS_FAVS_KEY);
    }

    async toggleFavouriteSticker(stickerMeta) {
      const normalized = this._normalizeStickerRecord(stickerMeta);
      const favs = await this._getMetaValue('favourites', LS_FAVS_KEY);
      const existingIdx = favs.findIndex((f) => this._matchesSticker(f, normalized));
      let added = false;
      if (existingIdx >= 0) {
        favs.splice(existingIdx, 1);
        added = false;
      } else {
        favs.unshift({ ...normalized, favouritedAt: Date.now() });
        added = true;
      }
      await this._setMetaValue('favourites', LS_FAVS_KEY, favs);
      try { window.dispatchEvent(new CustomEvent('nex:stickers-updated')); } catch (_) {}
      return { added, sticker: normalized, count: favs.length };
    }

    async getRecentStickers() {
      return await this._getMetaValue('recents', LS_RECENTS_KEY);
    }

    async recordRecentSticker(stickerMeta) {
      if (!stickerMeta) return [];
      const normalized = this._normalizeStickerRecord(stickerMeta);
      if (!normalized.dataUrl) return [];
      const recents = await this._getMetaValue('recents', LS_RECENTS_KEY);
      const filtered = recents.filter((r) => !this._matchesSticker(r, normalized));
      filtered.unshift({ ...normalized, usedAt: Date.now() });
      const trimmed = filtered.slice(0, MAX_RECENTS);
      await this._setMetaValue('recents', LS_RECENTS_KEY, trimmed);
      try { window.dispatchEvent(new CustomEvent('nex:stickers-updated')); } catch (_) {}
      return trimmed;
    }

    async _getStoredCustomPacks() {
      const db = this.db || (await this.initDB());
      if (db && db.objectStoreNames.contains(PACKS_STORE_NAME)) {
        return new Promise((resolve) => {
          try {
            const tx = db.transaction([PACKS_STORE_NAME], 'readonly');
            const req = tx.objectStore(PACKS_STORE_NAME).getAll();
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
            req.onerror = () => resolve(this._readMetaLocal(LS_PACKS_KEY));
            tx.onabort = () => resolve(this._readMetaLocal(LS_PACKS_KEY));
          } catch (_) {
            resolve(this._readMetaLocal(LS_PACKS_KEY));
          }
        });
      }
      return this._readMetaLocal(LS_PACKS_KEY);
    }

    async _saveStoredCustomPack(pack) {
      const existingLocal = this._readMetaLocal(LS_PACKS_KEY).filter((p) => p.id !== pack.id);
      existingLocal.push(pack);
      this._writeMetaLocal(LS_PACKS_KEY, existingLocal);

      const db = this.db || (await this.initDB());
      if (db && db.objectStoreNames.contains(PACKS_STORE_NAME)) {
        return new Promise((resolve) => {
          try {
            const tx = db.transaction([PACKS_STORE_NAME], 'readwrite');
            tx.objectStore(PACKS_STORE_NAME).put(pack);
            tx.oncomplete = () => resolve(pack);
            tx.onerror = () => resolve(pack);
            tx.onabort = () => resolve(pack);
          } catch (_) {
            resolve(pack);
          }
        });
      }
      return pack;
    }

    async createPack(name, opts = {}) {
      const cleanName = String(name || '').trim().slice(0, 40) || 'My Sticker Pack';
      const id = opts.id || ('pack_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));
      const pack = {
        id,
        name: cleanName,
        creator: opts.creator || 'You',
        createdAt: Date.now(),
        isCustomPack: true
      };
      await this._saveStoredCustomPack(pack);
      try { window.dispatchEvent(new CustomEvent('nex:stickers-updated')); } catch (_) {}
      return pack;
    }

    async deletePack(packId) {
      if (!packId) return false;
      const remaining = this._readMetaLocal(LS_PACKS_KEY).filter((p) => p.id !== packId);
      this._writeMetaLocal(LS_PACKS_KEY, remaining);
      const db = this.db || (await this.initDB());
      if (db && db.objectStoreNames.contains(PACKS_STORE_NAME)) {
        await new Promise((resolve) => {
          try {
            const tx = db.transaction([PACKS_STORE_NAME], 'readwrite');
            tx.objectStore(PACKS_STORE_NAME).delete(packId);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
          } catch (_) {
            resolve(false);
          }
        });
      }
      const all = await this.getCustomStickers();
      for (const s of all) {
        if (s.packId === packId || s.pack === packId) {
          await this.deleteCustomSticker(s.id).catch(() => {});
        }
      }
      try { window.dispatchEvent(new CustomEvent('nex:stickers-updated')); } catch (_) {}
      return true;
    }

    async getPacks() {
      const [customStickers, storedPacks] = await Promise.all([
        this.getCustomStickers().catch(() => []),
        this._getStoredCustomPacks().catch(() => [])
      ]);

      const packMap = new Map();
      storedPacks.forEach((p) => {
        if (p && p.id) {
          packMap.set(p.id, {
            id: p.id,
            name: p.name || 'Custom Pack',
            creator: p.creator || 'You',
            isCustomPack: true,
            isImported: false,
            isPreset: false,
            stickers: [],
            createdAt: p.createdAt || 0
          });
        }
      });

      const myStickers = [];
      customStickers.forEach((s) => {
        if (!s) return;
        const pid = s.packId || (s.pack && s.pack !== 'my_stickers' ? s.pack : null);
        if (pid && packMap.has(pid)) {
          packMap.get(pid).stickers.push(s);
        } else if (s.source === 'whatsapp' || s.source === 'telegram') {
          const impId = 'imp_' + String(s.source) + '_' + String(s.packName || 'pack').toLowerCase().replace(/[^a-z0-9]+/g, '_');
          if (!packMap.has(impId)) {
            packMap.set(impId, {
              id: impId,
              name: s.packName || (s.source === 'whatsapp' ? 'WhatsApp Pack' : 'Telegram Pack'),
              creator: s.source === 'whatsapp' ? 'WhatsApp' : 'Telegram',
              isCustomPack: true,
              isImported: true,
              source: s.source,
              isPreset: false,
              stickers: [],
              createdAt: s.createdAt || 0
            });
          }
          packMap.get(impId).stickers.push(s);
        } else {
          myStickers.push(s);
        }
      });

      const result = [];
      if (myStickers.length > 0 || packMap.size === 0) {
        result.push({
          id: 'my_stickers',
          name: 'My Stickers',
          creator: 'You',
          isCustomPack: true,
          isDefaultMyStickers: true,
          isPreset: false,
          stickers: myStickers,
          createdAt: 0
        });
      }
      packMap.forEach((p) => result.push(p));
      this.getPresetPacks().forEach((p) => result.push(p));
      return result;
    }

    async addStickerToPack(packId, stickerMeta) {
      const normalized = this._normalizeStickerRecord(stickerMeta);
      const targetPackId = packId || 'my_stickers';
      let packName = normalized.packName || 'My Stickers';
      if (targetPackId !== 'my_stickers') {
        const storedPacks = await this._getStoredCustomPacks();
        const found = storedPacks.find((p) => p.id === targetPackId);
        if (found) packName = found.name;
      } else {
        packName = 'My Stickers';
      }

      const existing = await this.getCustomStickers();
      const dup = existing.find((s) => (s.packId === targetPackId || (!s.packId && targetPackId === 'my_stickers' && s.pack === 'my_stickers')) && this._matchesSticker(s, normalized));
      if (dup) {
        return dup;
      }

      const record = {
        id: 'stk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        name: normalized.name,
        pack: targetPackId,
        packId: targetPackId,
        packName,
        creator: normalized.creator || 'You',
        source: normalized.source || 'local',
        dataUrl: normalized.dataUrl,
        isVideoSticker: normalized.isVideoSticker,
        isGifSticker: normalized.isGifSticker,
        mimeType: normalized.mimeType,
        hasAudio: normalized.hasAudio,
        audioUrl: normalized.audioUrl,
        soundPreset: normalized.soundPreset,
        createdAt: Date.now()
      };
      return await this.saveCustomSticker(record);
    }

    getCustomGifs() {
      try {
        const raw = localStorage.getItem('nex_custom_gifs');
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((g) => g && typeof g.dataUrl === 'string' && g.dataUrl.startsWith('data:image/gif')) : [];
      } catch (e) {
        return [];
      }
    }

    saveCustomGif(gif) {
      if (!gif || typeof gif.dataUrl !== 'string') return null;
      try {
        const list = this.getCustomGifs().filter((g) => g.id !== gif.id);
        list.unshift(gif);
        localStorage.setItem('nex_custom_gifs', JSON.stringify(list));
        return gif;
      } catch (e) {
        console.error('[NexStickers] Failed to save custom GIF:', e);
        if (window.showNotif) {
          window.showNotif('Device storage is full — delete an older GIF to save a new one.', 'warning', 2600);
        }
        return null;
      }
    }

    deleteCustomGif(id) {
      try {
        const list = this.getCustomGifs().filter((g) => g.id !== id);
        localStorage.setItem('nex_custom_gifs', JSON.stringify(list));
      } catch (e) {
        console.error('[NexStickers] Failed to delete custom GIF:', e);
      }
    }

    // ─── 2. DOM & Modal Bindings ───
    bindUI() {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.setupDOM());
      } else {
        this.setupDOM();
      }
    }

    setupDOM() {
      this.injectVibeClashStyles();
      this.injectModals();
      this.attachEvents();
    }

    injectVibeClashStyles() {
      if (document.getElementById('nexStickerVibeClashStyles')) return;
      const style = document.createElement('style');
      style.id = 'nexStickerVibeClashStyles';
      style.textContent = `
        .sticker-tile-clash-btn {
          position: absolute;
          bottom: 4px;
          right: 4px;
          height: 21px;
          padding: 0 6px;
          border-radius: 999px;
          background: rgba(8, 15, 30, 0.88);
          border: 1px solid rgba(0, 242, 254, 0.55);
          color: #00f2fe;
          font-size: 10px;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 3px;
          cursor: pointer;
          z-index: 6;
          opacity: 0.92;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
          transition: transform 0.14s ease, background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }
        .sticker-tile-clash-btn:hover,
        .sticker-tile-item:hover .sticker-tile-clash-btn {
          opacity: 1;
          background: linear-gradient(135deg, rgba(0, 242, 254, 0.28), rgba(250, 204, 21, 0.25));
          border-color: #facc15;
          color: #fef08a;
          transform: scale(1.08);
        }
        .sticker-clash-context-menu {
          position: fixed;
          z-index: 100150;
          min-width: 176px;
          padding: 6px;
          border-radius: 14px;
          background: rgba(11, 16, 30, 0.98);
          border: 1px solid rgba(0, 242, 254, 0.4);
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .sticker-clash-ctx-item {
          width: 100%;
          border: none;
          background: transparent;
          color: #f8fafc;
          font-size: 12.5px;
          font-weight: 700;
          padding: 8px 10px;
          border-radius: 9px;
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 8px;
          text-align: left;
        }
        .sticker-clash-ctx-item:hover {
          background: rgba(255, 255, 255, 0.08);
        }
        .sticker-clash-ctx-item.is-clash {
          background: linear-gradient(135deg, rgba(0, 242, 254, 0.18), rgba(250, 204, 21, 0.16));
          color: #fde047;
          border: 1px solid rgba(250, 204, 21, 0.35);
        }
        .sticker-clash-ctx-item.is-danger {
          color: #f87171;
        }
        .sticker-store-modal,
        .sticker-studio-modal {
          z-index: 100080 !important;
        }
        .sticker-gif-search-row {
          grid-column: 1 / -1;
          position: relative;
          display: flex;
          align-items: center;
          margin-bottom: 2px;
        }
        .sticker-gif-search-icon {
          position: absolute;
          left: 12px;
          font-size: 12px;
          color: #94a3b8;
          pointer-events: none;
        }
        .sticker-gif-search-input {
          width: 100%;
          box-sizing: border-box;
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 12px;
          padding: 8px 12px 8px 34px;
          color: #f8fafc;
          font-size: 13px;
          outline: none;
        }
        .sticker-gif-search-input:focus {
          border-color: #00f2fe;
          box-shadow: 0 0 0 2px rgba(0, 242, 254, 0.16);
        }
        .sticker-tile-item.is-gif-tile {
          padding: 0;
          overflow: hidden;
          flex-direction: column;
          justify-content: space-between;
          background: #060b14;
        }
        .sticker-tile-item.is-gif-tile .sticker-tile-img {
          width: 100%;
          flex: 1 1 0%;
          min-height: 0;
          object-fit: cover;
          border-radius: 0;
          filter: none;
        }
        .sticker-gif-tile-label {
          width: 100%;
          padding: 4px 8px;
          font-size: 10.5px;
          font-weight: 700;
          color: #e2e8f0;
          background: rgba(11, 17, 29, 0.94);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          text-align: center;
          box-sizing: border-box;
          flex-shrink: 0;
        }
        .sticker-tile-item.is-gif-tile .sticker-tile-clash-btn {
          bottom: 26px;
          right: 5px;
        }
      `;
      document.head.appendChild(style);
    }

    injectModals() {
      // 1. Sticker Store & Picker Modal
      let storeModal = document.getElementById('stickerStoreModal');
      const needsStoreBuild = !storeModal || !storeModal.querySelector('#stickerGridContainer');
      if (!storeModal) {
        storeModal = document.createElement('div');
        storeModal.id = 'stickerStoreModal';
        storeModal.className = 'sticker-store-modal';
        storeModal.style.display = 'none';
        document.body.appendChild(storeModal);
      }
      if (needsStoreBuild) {
        storeModal.className = 'sticker-store-modal';
        storeModal.style.display = 'none';
        storeModal.dataset.nexStoreBound = '0';
        storeModal.innerHTML = `
          <div class="sticker-store-card">
            <div class="sticker-store-header">
              <div class="sticker-header-left">
                <i class="fa-solid fa-note-sticky text-[#00f2fe] text-lg"></i>
                <span class="sticker-modal-title">Sticker Hub & Store</span>
              </div>
              <div class="sticker-header-right">
                <button type="button" id="openStickerImporterBtn" class="sticker-create-quick-btn" title="Import WhatsApp or Telegram Sticker Packs" style="background: rgba(34,211,238,0.14); border-color: rgba(34,211,238,0.35); color: #67e8f9;">
                  <i class="fa-solid fa-file-import"></i> <span>Import WA/TG</span>
                </button>
                <button type="button" id="openStickerCreatorBtn" class="sticker-create-quick-btn" title="Create Your Own Custom Sticker">
                  <i class="fa-solid fa-wand-magic-sparkles"></i> <span>Create Sticker</span>
                </button>
                <button type="button" id="closeStickerStoreBtn" class="sticker-close-btn" title="Close"><i class="fa-solid fa-xmark"></i></button>
              </div>
            </div>

            <!-- Pack Tabs Bar -->
            <div class="sticker-pack-tabs" id="stickerPackTabs">
              <button type="button" class="sticker-tab-pill active" data-pack="my_stickers">
                <i class="fa-solid fa-star text-[#e8b84b]"></i> <span>My Stickers</span>
              </button>
              <button type="button" class="sticker-tab-pill" data-pack="gifs">
                <i class="fa-solid fa-film text-[#00f2fe]"></i> <span>GIFs</span>
              </button>
              <button type="button" class="sticker-tab-pill" data-pack="cyber">
                <i class="fa-solid fa-bolt text-[#00f2fe]"></i> <span>Cyber</span>
              </button>
              <button type="button" class="sticker-tab-pill" data-pack="memes">
                <i class="fa-solid fa-face-laugh-squint text-[#00ff66]"></i> <span>Memes</span>
              </button>
              <button type="button" class="sticker-tab-pill" data-pack="reactions">
                <i class="fa-solid fa-thumbs-up text-[#38bdf8]"></i> <span>Reactions</span>
              </button>
              <button type="button" class="sticker-tab-pill" data-pack="video_sound">
                <i class="fa-solid fa-film text-[#00ff88]"></i> <span>Video &amp; Audio</span>
              </button>
            </div>

            <!-- Sticker Grid Stream -->
            <div class="sticker-grid-container" id="stickerGridContainer"></div>

            <div class="sticker-store-footer">
              <span class="sticker-storage-info"><i class="fa-solid fa-database text-[10px]"></i> Saved safely to your local device app data store</span>
            </div>
          </div>
        `;
      }

      // 2. Sticker Studio Creator & Editor Modal
      let creatorModal = document.getElementById('stickerStudioModal');
      const needsStudioBuild =
        !creatorModal ||
        !creatorModal.querySelector('#stickerStudioCanvas') ||
        !creatorModal.querySelector('#stickerStudioTitle');
      if (!creatorModal) {
        creatorModal = document.createElement('div');
        creatorModal.id = 'stickerStudioModal';
        creatorModal.className = 'sticker-studio-modal';
        creatorModal.style.display = 'none';
        document.body.appendChild(creatorModal);
      }
      if (needsStudioBuild) {
        creatorModal.className = 'sticker-studio-modal';
        creatorModal.setAttribute('role', 'dialog');
        creatorModal.setAttribute('aria-modal', 'true');
        creatorModal.setAttribute('aria-labelledby', 'stickerStudioTitle');
        creatorModal.style.display = 'none';
        creatorModal.dataset.nexStudioBound = '0';
        creatorModal.innerHTML = `
          <div class="sticker-studio-card">
            <div class="sticker-studio-header">
              <div class="sticker-studio-title-wrap">
                <div class="sticker-studio-icon-badge"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
                <div>
                  <div class="sticker-studio-title-row">
                    <span id="stickerStudioTitle" class="sticker-studio-title">Sticker Studio</span>
                    <span id="stickerStudioModeBadge" class="sticker-studio-mode-badge">NEW</span>
                  </div>
                  <div id="stickerStudioSubtitle" class="sticker-studio-subtitle">Drag image on canvas to position • 512px WebP</div>
                </div>
              </div>
              <div class="sticker-studio-header-actions">
                <button type="button" id="stickerResetTransformBtn" class="sticker-studio-ghost-btn" title="Reset edits">
                  <i class="fa-solid fa-rotate-left"></i> <span>Reset</span>
                </button>
                <button type="button" id="closeStickerStudioBtn" class="sticker-close-btn" aria-label="Close Sticker Studio"><i class="fa-solid fa-xmark"></i></button>
              </div>
            </div>

            <div class="sticker-studio-body">
              <!-- Left: Interactive Canvas / Video Stage -->
              <div class="sticker-canvas-wrapper">
                <div class="sticker-checkered-stage" id="stickerCheckeredStage">
                  <canvas id="stickerStudioCanvas" width="380" height="380" title="Drag to reposition"></canvas>
                  <video id="stickerStudioVideoPreview" autoplay loop muted playsinline style="display:none;width:100%;height:100%;max-width:300px;max-height:300px;object-fit:contain;border-radius:16px;"></video>
                  <div class="sticker-stage-toolbar">
                    <button type="button" id="stickerReplaceMediaBtn" class="sticker-stage-chip" title="Change photo or video">
                      <i class="fa-regular fa-image"></i> <span>Replace</span>
                    </button>
                    <button type="button" id="stickerRotate90Btn" class="sticker-stage-chip" title="Rotate 90°">
                      <i class="fa-solid fa-rotate-right"></i> <span>90°</span>
                    </button>
                    <button type="button" id="stickerFlipHBtn" class="sticker-stage-chip" title="Flip horizontal">
                      <i class="fa-solid fa-left-right"></i> <span>Flip</span>
                    </button>
                  </div>
                </div>
                <span class="sticker-stage-hint">Drag artwork to reposition • Crisp aspect-preserved WebP export</span>
              </div>

              <!-- Right: Clean Tabbed Studio Controls -->
              <div class="sticker-controls-column">
                <div class="sticker-studio-tabs" role="tablist">
                  <button type="button" class="sticker-studio-tab active" data-studio-tab="adjust" role="tab" aria-selected="true">
                    <i class="fa-solid fa-sliders"></i> <span>Adjust</span>
                  </button>
                  <button type="button" class="sticker-studio-tab" data-studio-tab="style" role="tab" aria-selected="false">
                    <i class="fa-solid fa-shapes"></i> <span>Style &amp; FX</span>
                  </button>
                  <button type="button" class="sticker-studio-tab" data-studio-tab="text" role="tab" aria-selected="false">
                    <i class="fa-solid fa-font"></i> <span>Text &amp; Audio</span>
                  </button>
                </div>

                <!-- Tab 1: Upload + Transform -->
                <div class="sticker-studio-pane active" data-studio-pane="adjust">
                  <div class="sticker-upload-dropzone" id="stickerDropzone">
                    <input type="file" id="stickerImageInput" accept="image/*,video/mp4,video/webm,video/quicktime" style="display: none;">
                    <i class="fa-solid fa-cloud-arrow-up text-xl text-[#00f2fe]"></i>
                    <div>
                      <strong class="text-white text-xs block">Choose or Drop Media</strong>
                      <span class="text-[10.5px] text-gray-400">PNG, WebP, JPG, GIF, MP4, WebM</span>
                    </div>
                  </div>

                  <div class="sticker-control-group">
                    <div class="sticker-control-header">
                      <label class="sticker-control-label" for="stickerZoomRange">Zoom / Scale</label>
                      <span id="stickerZoomVal" class="sticker-control-value">100%</span>
                    </div>
                    <input type="range" id="stickerZoomRange" min="50" max="240" value="100" class="sticker-range-input">
                  </div>

                  <div class="sticker-control-group">
                    <div class="sticker-control-header">
                      <label class="sticker-control-label" for="stickerRotateRange">Rotation Angle</label>
                      <span id="stickerRotateVal" class="sticker-control-value">0°</span>
                    </div>
                    <input type="range" id="stickerRotateRange" min="-180" max="180" value="0" class="sticker-range-input">
                  </div>
                </div>

                <!-- Tab 2: Cutout Shape, Outline Color/Width, Filters -->
                <div class="sticker-studio-pane" data-studio-pane="style">
                  <div class="sticker-control-group">
                    <label class="sticker-control-label">Cutout Frame</label>
                    <div class="sticker-pill-grid">
                      <button type="button" class="sticker-style-pill active" data-style="diecut">Die-Cut</button>
                      <button type="button" class="sticker-style-pill" data-style="squircle">Squircle</button>
                      <button type="button" class="sticker-style-pill" data-style="circle">Circle</button>
                      <button type="button" class="sticker-style-pill" data-style="transparent">Clean</button>
                    </div>
                  </div>

                  <div class="sticker-control-group">
                    <div class="sticker-control-header">
                      <label class="sticker-control-label" for="stickerBorderRange">Outline Width</label>
                      <span id="strokeVal" class="sticker-control-value">6px</span>
                    </div>
                    <input type="range" id="stickerBorderRange" min="0" max="16" value="6" class="sticker-range-input">
                  </div>

                  <div class="sticker-control-group">
                    <label class="sticker-control-label">Outline Color</label>
                    <div class="sticker-swatch-row" id="stickerBorderSwatches">
                      <button type="button" class="sticker-swatch active" data-border-color="#ffffff" style="background:#ffffff;" title="Classic White"></button>
                      <button type="button" class="sticker-swatch" data-border-color="#0b141a" style="background:#0b141a;" title="Obsidian"></button>
                      <button type="button" class="sticker-swatch" data-border-color="#00e676" style="background:#00e676;" title="NEX Emerald"></button>
                      <button type="button" class="sticker-swatch" data-border-color="#38bdf8" style="background:#38bdf8;" title="Sky Cyan"></button>
                      <button type="button" class="sticker-swatch" data-border-color="#fbbf24" style="background:#fbbf24;" title="Gold"></button>
                      <button type="button" class="sticker-swatch" data-border-color="#ef4444" style="background:#ef4444;" title="Crimson"></button>
                    </div>
                  </div>

                  <div class="sticker-control-group">
                    <label class="sticker-control-label">Color Tone</label>
                    <div class="sticker-pill-grid">
                      <button type="button" class="sticker-filter-pill active" data-filter="none">Original</button>
                      <button type="button" class="sticker-filter-pill" data-filter="vivid">Vivid</button>
                      <button type="button" class="sticker-filter-pill" data-filter="crisp">Crisp</button>
                      <button type="button" class="sticker-filter-pill" data-filter="mono">Mono</button>
                      <button type="button" class="sticker-filter-pill" data-filter="warm">Warm</button>
                    </div>
                  </div>
                </div>

                <!-- Tab 3: Caption Text & Audio -->
                <div class="sticker-studio-pane" data-studio-pane="text">
                  <div class="sticker-control-group">
                    <div class="sticker-control-header">
                      <label class="sticker-control-label" for="stickerCaptionInput">Sticker Text</label>
                      <button type="button" id="stickerUppercaseToggle" class="sticker-mini-toggle active" title="Toggle ALL CAPS">AA</button>
                    </div>
                    <input type="text" id="stickerCaptionInput" class="sticker-text-input" placeholder="Add caption overlay (optional)..." maxlength="28" autocomplete="off">
                  </div>

                  <div class="sticker-control-group">
                    <label class="sticker-control-label">Text Position &amp; Color</label>
                    <div class="sticker-text-meta-row">
                      <div class="sticker-pill-grid sticker-pos-pills">
                        <button type="button" class="sticker-pos-pill" data-pos="top">Top</button>
                        <button type="button" class="sticker-pos-pill" data-pos="center">Center</button>
                        <button type="button" class="sticker-pos-pill active" data-pos="bottom">Bottom</button>
                      </div>
                      <div class="sticker-swatch-row" id="stickerTextSwatches">
                        <button type="button" class="sticker-swatch active" data-text-color="#ffffff" style="background:#ffffff;" title="White"></button>
                        <button type="button" class="sticker-swatch" data-text-color="#fbbf24" style="background:#fbbf24;" title="Gold"></button>
                        <button type="button" class="sticker-swatch" data-text-color="#00e676" style="background:#00e676;" title="Emerald"></button>
                        <button type="button" class="sticker-swatch" data-text-color="#0b141a" style="background:#0b141a;" title="Black"></button>
                      </div>
                    </div>
                  </div>

                  <div class="sticker-control-group">
                    <label class="sticker-control-label" for="stickerSoundPresetSelect">Sticker Audio Effect</label>
                    <div class="sticker-audio-row">
                      <select id="stickerSoundPresetSelect" class="sticker-text-input" style="flex:1;">
                        <option value="none">No Audio</option>
                        <option value="bass_drop">Bass Drop</option>
                        <option value="sci_fi_chime">Sci-Fi Chime</option>
                        <option value="laser_zap">Laser Zap</option>
                        <option value="applause_burst">Applause Burst</option>
                        <option value="pop_laugh">Pop Laugh</option>
                        <option value="hype_siren">Hype Siren</option>
                      </select>
                      <label class="sticker-stage-chip" style="cursor:pointer;" title="Attach custom audio file">
                        <i class="fa-solid fa-music"></i> MP3
                        <input type="file" id="stickerAudioInput" accept="audio/*" style="display:none;" />
                      </label>
                      <button type="button" id="stickerTestSoundBtn" class="sticker-stage-chip" title="Preview Sound"><i class="fa-solid fa-volume-high"></i></button>
                    </div>
                  </div>
                </div>

                <div class="sticker-studio-actions">
                  <button type="button" id="saveStickerToDeviceBtn" class="sticker-action-primary flex-1">
                    <i class="fa-solid fa-floppy-disk"></i> <span>Save Sticker</span>
                  </button>
                  <button type="button" id="saveStickerAsCopyBtn" class="sticker-action-copy" style="display:none;" title="Save as a separate copy">
                    <i class="fa-regular fa-clone"></i> <span>Save Copy</span>
                  </button>
                  <button type="button" id="sendStickerDirectBtn" class="sticker-action-send">
                    <i class="fa-solid fa-paper-plane"></i> <span>Send</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        `;
      }
    }

    attachEvents() {
      // Open sticker button on input bar (avoid duplicate firing when inline onclick/openStickerPicker is attached)
      const openBtn = document.getElementById('sticker-btn');
      if (openBtn && !openBtn.dataset.nexStickerBound && !openBtn.hasAttribute('onclick') && !openBtn.onclick) {
        openBtn.dataset.nexStickerBound = '1';
        openBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.openStoreModal();
        });
      }

      // Close store & studio modals
      const storeModalEl = document.getElementById('stickerStoreModal');
      if (storeModalEl && storeModalEl.dataset.nexStoreBound !== '1') {
        storeModalEl.dataset.nexStoreBound = '1';
        storeModalEl.addEventListener('click', (e) => {
          if (e.target === storeModalEl) this.closeStoreModal();
        });
        const closeStoreBtn = document.getElementById('closeStickerStoreBtn');
        if (closeStoreBtn) {
          closeStoreBtn.addEventListener('click', () => this.closeStoreModal());
        }
        const openImporterBtn = document.getElementById('openStickerImporterBtn');
        if (openImporterBtn) {
          openImporterBtn.addEventListener('click', () => {
            this.closeStoreModal();
            const settingsBtn = document.getElementById('settingsBtn') || document.getElementById('openSettingsBtn');
            const settingsModal = document.getElementById('settingsModal');
            if (settingsModal && settingsModal.style.display !== 'flex') {
              if (settingsBtn) settingsBtn.click();
              else settingsModal.style.display = 'flex';
            }
            setTimeout(() => {
              const tabBtn = document.querySelector('#settingsModal .settings-nav-tab[data-tab="tab-stickers"]');
              if (tabBtn) tabBtn.click();
            }, 50);
          });
        }
        const openCreatorBtn = document.getElementById('openStickerCreatorBtn');
        if (openCreatorBtn) {
          openCreatorBtn.addEventListener('click', () => {
            this.closeStoreModal();
            this.openStudioModal();
          });
        }
        const tabs = document.querySelectorAll('.sticker-tab-pill');
        tabs.forEach(tab => {
          tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            this.activePack = tab.getAttribute('data-pack');
            this.renderPack(this.activePack);
          });
        });
      }

      if (!this._escBound) {
        this._escBound = true;
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            const studio = document.getElementById('stickerStudioModal');
            if (studio && studio.style.display !== 'none') {
              this.closeStudioModal();
              return;
            }
            const modal = document.getElementById('stickerStoreModal');
            if (modal && modal.style.display !== 'none') {
              this.closeStoreModal();
            }
          }
        });
      }

      // Close creator modal (bound cleanly on the newly populated modal)
      const studioModalEl = document.getElementById('stickerStudioModal');
      if (studioModalEl && studioModalEl.dataset.nexStudioCloseBound !== '1') {
        studioModalEl.dataset.nexStudioCloseBound = '1';
        studioModalEl.addEventListener('click', (e) => {
          if (e.target === studioModalEl) this.closeStudioModal();
        });
      }
      const closeStudioBtn = document.getElementById('closeStickerStudioBtn');
      if (closeStudioBtn && closeStudioBtn.dataset.nexCloseBound !== '1') {
        closeStudioBtn.dataset.nexCloseBound = '1';
        closeStudioBtn.addEventListener('click', () => this.closeStudioModal());
      }

      // Canvas Studio bindings
      this.bindStudioEvents();
    }

    openStoreModal(packId = null, opts = null) {
      const storeEl = document.getElementById('stickerStoreModal');
      if (typeof this.setupDOM === 'function' && (!storeEl || !storeEl.querySelector('#stickerGridContainer'))) {
        try { this.setupDOM(); } catch (_) {}
      }
      this._onSelectCallback = (opts && typeof opts.onSelect === 'function') ? opts.onSelect : null;
      if (typeof packId === 'string' && packId.trim()) {
        this.activePack = packId.trim();
      }
      const targetPack = this.activePack || 'my_stickers';
      this.activePack = targetPack;
      const modal = document.getElementById('stickerStoreModal');
      if (modal) {
        document.querySelectorAll('#stickerPackTabs .sticker-tab-pill').forEach((t) => {
          t.classList.toggle('active', t.getAttribute('data-pack') === targetPack);
        });
        modal.hidden = false;
      modal.removeAttribute('hidden');
      modal.removeAttribute('inert');
      modal.removeAttribute('aria-hidden');
      const studioCard = modal.querySelector('.sticker-studio-card');
      if (studioCard) {
        studioCard.hidden = false;
        studioCard.removeAttribute('hidden');
        studioCard.removeAttribute('inert');
        studioCard.removeAttribute('aria-hidden');
        if (studioCard.style.display === 'none') studioCard.style.display = '';
        if (studioCard.style.visibility === 'hidden') studioCard.style.visibility = '';
      }
      modal.style.display = 'flex';
        this.renderPack(targetPack);
      }
    }

    closeStoreModal() {
      this.closeStickerContextMenu();
      this._onSelectCallback = null;
      const modal = document.getElementById('stickerStoreModal');
      if (modal) modal.style.display = 'none';
    }

    closeStickerContextMenu() {
      const existing = document.getElementById('nexStickerContextMenu');
      if (existing) existing.remove();
    }

    async getVibeClashStickers() {
      const custom = await this.getCustomStickers().catch(() => []);
      const customList = (custom || []).map(s => ({
        id: s.id,
        name: s.name || 'Custom Sticker',
        url: s.dataUrl,
        dataUrl: s.dataUrl,
        svg: null,
        isVideoSticker: Boolean(s.isVideoSticker),
        mimeType: s.mimeType || (s.isVideoSticker ? 'video/mp4' : 'image/webp'),
        soundPreset: s.soundPreset || null,
        audioUrl: s.audioUrl || null
      }));
      const presetList = [];
      PRESET_PACKS.forEach(pack => {
        pack.stickers.forEach(s => {
          const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(s.svg)}`;
          presetList.push({
            id: s.id,
            name: s.name,
            url: dataUrl,
            dataUrl,
            svg: s.svg,
            isVideoSticker: false,
            mimeType: 'image/svg+xml',
            soundPreset: s.soundPreset || null,
            audioUrl: s.audioUrl || null
          });
        });
      });
      return [...customList, ...presetList];
    }

    launchVibeClash(stickerMeta) {
      this.closeStickerContextMenu();
      this.closeStoreModal();
      if (window.NexVibeClash && typeof window.NexVibeClash.openCreator === 'function') {
        window.NexVibeClash.openCreator(stickerMeta);
      } else {
        window.NexVibeClash?.openCreator?.(stickerMeta);
        if (window.showNotif) window.showNotif('Vibe Clash engine loading — try again in a moment', 'info');
      }
    }

    openStickerContextMenu(clientX, clientY, stickerMeta, onSend, onDelete) {
      this.closeStickerContextMenu();
      const menu = document.createElement('div');
      menu.id = 'nexStickerContextMenu';
      menu.className = 'sticker-clash-context-menu';

      const clashBtn = document.createElement('button');
      clashBtn.type = 'button';
      clashBtn.className = 'sticker-clash-ctx-item is-clash';
      clashBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> <span>⚡ Vibe Clash</span>';
      clashBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.launchVibeClash(stickerMeta);
      });
      menu.appendChild(clashBtn);

      if (typeof onSend === 'function') {
        const sendBtn = document.createElement('button');
        sendBtn.type = 'button';
        sendBtn.className = 'sticker-clash-ctx-item';
        sendBtn.innerHTML = '<i class="fa-solid fa-paper-plane text-[#00ff66]"></i> <span>Send Sticker</span>';
        sendBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.closeStickerContextMenu();
          onSend();
        });
        menu.appendChild(sendBtn);
      }

      if (typeof onDelete === 'function') {
        const delItem = document.createElement('button');
        delItem.type = 'button';
        delItem.className = 'sticker-clash-ctx-item is-danger';
        delItem.innerHTML = '<i class="fa-solid fa-trash-can"></i> <span>Delete Sticker</span>';
        delItem.addEventListener('click', (e) => {
          e.stopPropagation();
          this.closeStickerContextMenu();
          onDelete();
        });
        menu.appendChild(delItem);
      }

      document.body.appendChild(menu);
      const rect = menu.getBoundingClientRect();
      const left = Math.max(8, Math.min(clientX, window.innerWidth - rect.width - 8));
      const top = Math.max(8, Math.min(clientY, window.innerHeight - rect.height - 8));
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;

      const dismiss = (ev) => {
        if (!menu.isConnected || !menu.contains(ev.target)) {
          this.closeStickerContextMenu();
          document.removeEventListener('pointerdown', dismiss, true);
        }
      };
      setTimeout(() => document.addEventListener('pointerdown', dismiss, true), 0);
    }

    attachTileClashActions(tile, stickerMeta, onSend, onDelete = null) {
      const clashBtn = document.createElement('button');
      clashBtn.type = 'button';
      clashBtn.className = 'sticker-tile-clash-btn';
      clashBtn.title = '⚡ Vibe Clash (Voice Battle)';
      clashBtn.setAttribute('aria-label', `Vibe Clash with ${stickerMeta?.name || 'sticker'}`);
      clashBtn.innerHTML = '<i class="fa-solid fa-bolt"></i>';
      clashBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.launchVibeClash(stickerMeta);
      });
      tile.appendChild(clashBtn);

      let longPressTimer = null;
      let startX = 0;
      let startY = 0;
      let longPressed = false;

      tile.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.openStickerContextMenu(e.clientX, e.clientY, stickerMeta, onSend, onDelete);
      });

      tile.addEventListener('touchstart', (e) => {
        if (e.target.closest('.sticker-tile-clash-btn, .sticker-tile-del-btn')) return;
        const t = e.touches && e.touches[0];
        if (!t) return;
        startX = t.clientX;
        startY = t.clientY;
        longPressed = false;
        longPressTimer = setTimeout(() => {
          longPressed = true;
          if (navigator.vibrate) navigator.vibrate(25);
          this.openStickerContextMenu(startX, startY, stickerMeta, onSend, onDelete);
        }, 440);
      }, { passive: true });

      tile.addEventListener('touchmove', (e) => {
        if (!longPressTimer) return;
        const t = e.touches && e.touches[0];
        if (!t) return;
        if (Math.hypot(t.clientX - startX, t.clientY - startY) > 12) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      }, { passive: true });

      const cancelLongPress = () => {
        if (longPressTimer) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      };
      tile.addEventListener('touchend', cancelLongPress, { passive: true });
      tile.addEventListener('touchcancel', cancelLongPress, { passive: true });

      tile.addEventListener('click', (e) => {
        if (longPressed) {
          longPressed = false;
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      }, true);
    }

    openStudioModal(opts = {}) {
      const studioEl = document.getElementById('stickerStudioModal');
      if (typeof this.setupDOM === 'function' && (!studioEl || !studioEl.querySelector('#stickerStudioCanvas') || !studioEl.querySelector('#stickerStudioTitle'))) {
        try { this.setupDOM(); } catch (_) {}
      }
      const modal = document.getElementById('stickerStudioModal');
      if (!modal) return;
      if (modal.dataset.nexStudioBound !== '1') {
        try { this.bindStudioEvents(); } catch (_) {}
      }

      const isEditMode = opts?.mode === 'edit' && Boolean(opts?.sticker);
      const sticker = isEditMode ? opts.sticker : null;
      const isExistingCustom = Boolean(isEditMode && sticker?.id && String(sticker.id).startsWith('stk_'));

      this._studioReturnTarget = opts?.returnTo || null;
      this._studioMode = isEditMode ? 'edit' : 'create';
      this._editingStickerId = isExistingCustom ? sticker.id : null;
      this._editingCreatedAt = sticker?.createdAt || null;

      this.studioImage = null;
      this.studioVideoFile = null;
      if (this.studioVideoPreviewUrl && String(this.studioVideoPreviewUrl).startsWith('blob:')) {
        try { URL.revokeObjectURL(this.studioVideoPreviewUrl); } catch (_) {}
      }
      this.studioVideoPreviewUrl = null;
      this.studioPreloadedDataUrl = null;
      this.studioPreloadedIsVideo = false;
      this.studioPreloadedMimeType = null;
      this.studioAudioFile = null;
      if (this.studioAudioUrl && String(this.studioAudioUrl).startsWith('blob:')) {
        try { URL.revokeObjectURL(this.studioAudioUrl); } catch (_) {}
      }
      this.studioAudioUrl = null;
      this.studioSoundPreset = 'none';
      this.studioStyle = 'diecut';
      this.studioBorderWidth = 6;
      this.studioBorderColor = '#ffffff';
      this.studioFilter = 'none';
      this.studioCaption = '';
      this.studioCaptionPos = 'bottom';
      this.studioCaptionColor = '#ffffff';
      this.studioUppercase = true;
      this.studioZoom = 1;
      this.studioRotation = 0;
      this.studioFlipX = false;
      this.studioOffsetX = 0;
      this.studioOffsetY = 0;

      const titleEl = document.getElementById('stickerStudioTitle');
      const badgeEl = document.getElementById('stickerStudioModeBadge');
      const subtitleEl = document.getElementById('stickerStudioSubtitle');
      const saveBtn = document.getElementById('saveStickerToDeviceBtn');
      const saveCopyBtn = document.getElementById('saveStickerAsCopyBtn');
      if (titleEl) titleEl.textContent = isEditMode ? 'Edit Sticker' : 'Create Sticker';
      if (badgeEl) {
        badgeEl.textContent = isEditMode ? 'EDIT' : 'NEW';
        badgeEl.classList.toggle('is-edit', isEditMode);
      }
      if (subtitleEl) {
        subtitleEl.textContent = isEditMode
          ? (sticker?.packName ? `Editing from ${sticker.packName} • Drag canvas to adjust` : 'Drag artwork on canvas to adjust')
          : 'Drag artwork on canvas to position • 512px WebP';
      }
      if (saveBtn) {
        const lbl = saveBtn.querySelector('span');
        if (lbl) lbl.textContent = isExistingCustom ? 'Update Sticker' : 'Save Sticker';
      }
      if (saveCopyBtn) {
        saveCopyBtn.style.display = isExistingCustom ? 'inline-flex' : 'none';
      }

      const canvas = document.getElementById('stickerStudioCanvas');
      const vidPrev = document.getElementById('stickerStudioVideoPreview');
      const captionInput = document.getElementById('stickerCaptionInput');
      const borderRange = document.getElementById('stickerBorderRange');
      const strokeVal = document.getElementById('strokeVal');
      const zoomRange = document.getElementById('stickerZoomRange');
      const zoomVal = document.getElementById('stickerZoomVal');
      const rotateRange = document.getElementById('stickerRotateRange');
      const rotateVal = document.getElementById('stickerRotateVal');
      const flipBtn = document.getElementById('stickerFlipHBtn');
      const uppercaseBtn = document.getElementById('stickerUppercaseToggle');
      const soundSelect = document.getElementById('stickerSoundPresetSelect');
      const fileInput = document.getElementById('stickerImageInput');
      const audioInput = document.getElementById('stickerAudioInput');
      if (fileInput) fileInput.value = '';
      if (audioInput) audioInput.value = '';
      if (captionInput) captionInput.value = '';
      if (borderRange) borderRange.value = '6';
      if (strokeVal) strokeVal.textContent = '6px';
      if (zoomRange) zoomRange.value = '100';
      if (zoomVal) zoomVal.textContent = '100%';
      if (rotateRange) rotateRange.value = '0';
      if (rotateVal) rotateVal.textContent = '0°';
      if (flipBtn) flipBtn.classList.remove('active');
      if (uppercaseBtn) uppercaseBtn.classList.add('active');
      if (soundSelect) soundSelect.value = 'none';

      document.querySelectorAll('.sticker-studio-tab').forEach((t) => {
        const active = t.getAttribute('data-studio-tab') === (isEditMode ? 'style' : 'adjust');
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      document.querySelectorAll('.sticker-studio-pane').forEach((p) => {
        p.classList.toggle('active', p.getAttribute('data-studio-pane') === (isEditMode ? 'style' : 'adjust'));
      });
      document.querySelectorAll('.sticker-style-pill').forEach((p) => {
        p.classList.toggle('active', p.getAttribute('data-style') === 'diecut');
      });
      document.querySelectorAll('.sticker-filter-pill').forEach((p) => {
        p.classList.toggle('active', p.getAttribute('data-filter') === 'none');
      });
      document.querySelectorAll('.sticker-pos-pill').forEach((p) => {
        p.classList.toggle('active', p.getAttribute('data-pos') === 'bottom');
      });
      document.querySelectorAll('#stickerBorderSwatches .sticker-swatch').forEach((s) => {
        s.classList.toggle('active', s.getAttribute('data-border-color') === '#ffffff');
      });
      document.querySelectorAll('#stickerTextSwatches .sticker-swatch').forEach((s) => {
        s.classList.toggle('active', s.getAttribute('data-text-color') === '#ffffff');
      });

      if (vidPrev) {
        vidPrev.pause();
        vidPrev.removeAttribute('src');
        vidPrev.style.display = 'none';
      }
      if (canvas) canvas.style.display = 'block';

      modal.hidden = false;
      modal.removeAttribute('hidden');
      modal.removeAttribute('inert');
      modal.removeAttribute('aria-hidden');
      const studioCard = modal.querySelector('.sticker-studio-card');
      if (studioCard) {
        studioCard.hidden = false;
        studioCard.removeAttribute('hidden');
        studioCard.removeAttribute('inert');
        studioCard.removeAttribute('aria-hidden');
        if (studioCard.style.display === 'none') studioCard.style.display = '';
        if (studioCard.style.visibility === 'hidden') studioCard.style.visibility = '';
      }
      modal.style.display = 'flex';

      if (sticker) {
        const src = sticker.dataUrl || sticker.url || sticker.downloadURL || sticker.imageUrl || '';
        const isVid = Boolean(
          sticker.isVideoSticker ||
          /^data:video\/|\.(mp4|webm|mov|m4v)([?#].*)?$/i.test(src)
        );
        if (sticker.name && !/^(Custom Sticker|Video Sticker|Sticker)$/i.test(sticker.name)) {
          this.studioCaption = String(sticker.name).slice(0, 28);
          if (captionInput) captionInput.value = this.studioCaption;
        }
        if (sticker.soundPreset && sticker.soundPreset !== 'none') {
          this.studioSoundPreset = sticker.soundPreset;
          if (soundSelect) soundSelect.value = sticker.soundPreset;
        }
        if (sticker.audioUrl) {
          this.studioAudioUrl = sticker.audioUrl;
        }
        if (src) {
          this.studioPreloadedDataUrl = src;
          if (isVid) {
            this.studioPreloadedIsVideo = true;
            this.studioPreloadedMimeType = sticker.mimeType || 'video/mp4';
            if (canvas) canvas.style.display = 'none';
            if (vidPrev) {
              vidPrev.src = src;
              vidPrev.muted = true;
              vidPrev.style.display = 'block';
              vidPrev.play().catch(() => {});
            }
          } else {
            const img = new Image();
            if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
            img.onload = () => {
              this.studioImage = img;
              this.redrawStudioCanvas();
            };
            img.onerror = () => {
              this.drawDefaultStudioCanvas();
            };
            img.src = src;
          }
          return;
        }
      }

      this.drawDefaultStudioCanvas();
    }

    closeStudioModal() {
      const modal = document.getElementById('stickerStudioModal');
      if (modal) modal.style.display = 'none';
      const vidPrev = document.getElementById('stickerStudioVideoPreview');
      if (vidPrev) {
        try { vidPrev.pause(); } catch (_) {}
        vidPrev.removeAttribute('src');
      }
    }

    async renderPack(packId) {
      const grid = document.getElementById('stickerGridContainer');
      if (!grid) return;
      const renderSeq = ++this._renderPackSeq;
      grid.innerHTML = '';

      if (packId === 'my_stickers') {
        const customStickers = await this.getCustomStickers();
        if (renderSeq !== this._renderPackSeq) return;
        grid.innerHTML = '';

        // Create Sticker Tile Card
        const addCard = document.createElement('div');
        addCard.className = 'sticker-tile-add-card';
        addCard.innerHTML = `
          <i class="fa-solid fa-plus text-2xl text-[#00ff66] mb-1"></i>
          <span>Create Sticker</span>
        `;
        addCard.addEventListener('click', () => {
          this.closeStoreModal();
          this.openStudioModal();
        });
        grid.appendChild(addCard);

        if (customStickers.length === 0) {
          const emptyMsg = document.createElement('div');
          emptyMsg.className = 'sticker-empty-pack-message';
          emptyMsg.innerHTML = `
            <i class="fa-solid fa-wand-magic-sparkles text-3xl text-gray-500 mb-2"></i>
            <strong class="text-white text-sm block">No Custom Stickers Yet</strong>
            <span class="text-xs text-gray-400">Click "Create Sticker" above to turn any photo into a WhatsApp-style sticker!</span>
          `;
          grid.appendChild(emptyMsg);
          return;
        }

        customStickers.forEach(s => {
          const tile = document.createElement('div');
          tile.className = 'sticker-tile-item';
          tile.style.position = 'relative';
          tile.title = `${s.name || 'Custom Sticker'} (Click to send)`;

          if (s.isVideoSticker) {
            const vid = document.createElement('video');
            vid.src = s.dataUrl;
            vid.autoplay = true;
            vid.loop = true;
            vid.muted = true;
            vid.playsInline = true;
            vid.className = 'sticker-tile-video';
            tile.appendChild(vid);
            const vBadge = document.createElement('span');
            vBadge.className = 'sticker-tile-video-badge';
            vBadge.textContent = 'VIDEO';
            tile.appendChild(vBadge);
          } else {
            const img = document.createElement('img');
            img.src = s.dataUrl;
            img.className = 'sticker-tile-img';
            tile.appendChild(img);
          }

          if (s.source === 'whatsapp' || s.source === 'telegram') {
            const srcBadge = document.createElement('span');
            srcBadge.textContent = s.source === 'whatsapp' ? 'WA' : 'TG';
            srcBadge.style.cssText = s.source === 'whatsapp'
              ? 'position:absolute;left:4px;top:4px;font-size:9px;font-weight:700;padding:1px 4px;border-radius:5px;background:rgba(37,211,102,0.9);color:#052e16;pointer-events:none;'
              : 'position:absolute;left:4px;top:4px;font-size:9px;font-weight:700;padding:1px 4px;border-radius:5px;background:rgba(56,189,248,0.9);color:#082f49;pointer-events:none;';
            tile.appendChild(srcBadge);
          }

          if (s.hasAudio || s.audioUrl || (s.soundPreset && s.soundPreset !== 'none') || s.isVideoSticker) {
            const aBadge = document.createElement('span');
            aBadge.className = 'sticker-tile-audio-badge';
            aBadge.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
            tile.appendChild(aBadge);
          }

          const sendCustomSticker = () => {
            if (typeof this._onSelectCallback === 'function' && !s.isVideoSticker) {
              const cb = this._onSelectCallback;
              this.closeStoreModal();
              cb({
                id: s.id,
                dataUrl: s.dataUrl,
                label: s.name || 'Sticker',
                name: s.name || 'Sticker',
                mimeType: s.mimeType || 'image/webp',
                isGif: s.mimeType === 'image/gif',
                isGifSticker: s.mimeType === 'image/gif'
              });
              return;
            }
            this.sendStickerToChat(s.dataUrl, s.name || 'Sticker', {
              isVideoSticker: Boolean(s.isVideoSticker),
              mimeType: s.mimeType,
              hasAudio: Boolean(s.hasAudio || s.audioUrl || (s.soundPreset && s.soundPreset !== 'none') || s.isVideoSticker),
              audioUrl: s.audioUrl || null,
              soundPreset: s.soundPreset || null
            });
            this.closeStoreModal();
          };
          const deleteCustom = async () => {
            if (confirm('Delete this custom sticker from device?')) {
              await this.deleteCustomSticker(s.id);
              this.renderPack('my_stickers');
            }
          };

          // Delete sticker icon
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'sticker-tile-del-btn';
          delBtn.title = 'Delete sticker';
          delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
          delBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            await deleteCustom();
          });
          tile.appendChild(delBtn);

          this.attachTileClashActions(tile, {
            id: s.id,
            name: s.name || 'Custom Sticker',
            url: s.dataUrl,
            dataUrl: s.dataUrl,
            svg: null,
            isVideoSticker: Boolean(s.isVideoSticker),
            mimeType: s.mimeType,
            hasAudio: Boolean(s.hasAudio || s.audioUrl || (s.soundPreset && s.soundPreset !== 'none') || s.isVideoSticker),
            audioUrl: s.audioUrl || null,
            soundPreset: s.soundPreset || null
          }, sendCustomSticker, deleteCustom);

          tile.addEventListener('click', sendCustomSticker);

          grid.appendChild(tile);
        });
        return;
      }

      if (packId === 'gifs') {
        const searchWrap = document.createElement('div');
        searchWrap.className = 'sticker-gif-search-row';
        searchWrap.innerHTML = `
          <i class="fa-solid fa-magnifying-glass sticker-gif-search-icon"></i>
          <input type="search" id="stickerGifSearch" class="sticker-gif-search-input" placeholder="Search GIFs..." autocomplete="off" aria-label="Search GIFs">
        `;
        grid.appendChild(searchWrap);

        const searchInput = searchWrap.querySelector('#stickerGifSearch');
        const renderGifTiles = (query = '') => {
          Array.from(grid.children).forEach((child) => {
            if (child !== searchWrap) child.remove();
          });

          // + Upload GIF tile (saves <= 350KB GIF as DataURL to localStorage nex_custom_gifs)
          const uploadCard = document.createElement('div');
          uploadCard.className = 'sticker-tile-add-card';
          uploadCard.title = 'Upload GIF (<= 350KB)';
          uploadCard.innerHTML = `
            <i class="fa-solid fa-plus text-2xl text-[#00f2fe] mb-1"></i>
            <span>+ Upload GIF</span>
            <input type="file" accept="image/gif,.gif" style="display: none;">
          `;
          const gifFileInput = uploadCard.querySelector('input[type="file"]');
          uploadCard.addEventListener('click', (e) => {
            if (e.target !== gifFileInput) gifFileInput?.click();
          });
          gifFileInput?.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name || '');
            if (!isGif) {
              if (window.showNotif) window.showNotif('Please choose a valid .gif file', 'warning', 2000);
              return;
            }
            if (file.size > 350 * 1024) {
              if (window.showNotif) window.showNotif('GIF must be 350KB or smaller to save locally', 'warning', 2400);
              return;
            }
            const reader = new FileReader();
            reader.onload = (ev) => {
              const dataUrl = ev.target?.result;
              if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/gif')) {
                if (window.showNotif) window.showNotif('Could not read GIF file', 'error', 2000);
                return;
              }
              const cleanLabel = (file.name || 'Custom GIF').replace(/\.gif$/i, '').slice(0, 32) || 'Custom GIF';
              const saved = this.saveCustomGif({
                id: 'gif_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
                label: cleanLabel,
                keywords: cleanLabel.toLowerCase(),
                fileName: file.name || `${cleanLabel}.gif`,
                dataUrl,
                createdAt: Date.now()
              });
              if (saved) {
                if (window.showNotif) window.showNotif('GIF saved to your GIF library!', 'success', 1600);
                renderGifTiles(searchInput?.value || '');
              }
            };
            reader.readAsDataURL(file);
          });
          grid.appendChild(uploadCard);

          const customGifs = this.getCustomGifs().map((g) => ({ ...g, isCustom: true }));
          const builtInGifs = (typeof window.getOfflineCyberGifCatalog === 'function' ? window.getOfflineCyberGifCatalog() : [])
            .map((g) => ({ ...g, isCustom: false }));
          const allGifs = [...customGifs, ...builtInGifs];
          const term = String(query || '').trim().toLowerCase();
          const filtered = term
            ? allGifs.filter((entry) => {
                const label = String(entry.label || entry.name || '').toLowerCase();
                const kws = Array.isArray(entry.keywords)
                  ? entry.keywords.join(' ').toLowerCase()
                  : String(entry.keywords || '').toLowerCase();
                return label.includes(term) || kws.includes(term);
              })
            : allGifs;

          if (filtered.length === 0) {
            const emptyMsg = document.createElement('div');
            emptyMsg.className = 'sticker-empty-pack-message';
            emptyMsg.innerHTML = `
              <i class="fa-solid fa-film text-3xl text-gray-500 mb-2"></i>
              <strong class="text-white text-sm block">No Matching GIFs</strong>
              <span class="text-xs text-gray-400">Try another search or upload a local GIF up to 350KB.</span>
            `;
            grid.appendChild(emptyMsg);
            return;
          }

          filtered.forEach((entry) => {
            const label = entry.label || entry.name || 'GIF';
            const tile = document.createElement('div');
            tile.className = 'sticker-tile-item is-gif-tile';
            tile.style.position = 'relative';
            tile.title = `${label} (Click to send)`;

            const img = document.createElement('img');
            img.src = entry.dataUrl;
            img.alt = label;
            img.loading = 'lazy';
            img.className = 'sticker-tile-img';
            tile.appendChild(img);

            const gifBadge = document.createElement('span');
            gifBadge.className = 'sticker-tile-video-badge';
            gifBadge.textContent = 'GIF';
            tile.appendChild(gifBadge);

            const labelEl = document.createElement('span');
            labelEl.className = 'sticker-gif-tile-label';
            labelEl.textContent = label;
            tile.appendChild(labelEl);

            const selectOrSendGif = () => {
              if (typeof this._onSelectCallback === 'function') {
                const cb = this._onSelectCallback;
                this.closeStoreModal();
                cb({
                  id: entry.id,
                  dataUrl: entry.dataUrl,
                  label,
                  name: label,
                  blob: entry.blob || null,
                  fileName: entry.fileName || `${entry.id || 'cyber'}.gif`,
                  mimeType: 'image/gif',
                  isGif: true,
                  isGifSticker: true
                });
                return;
              }
              this.sendStickerToChat(entry.dataUrl, label, {
                isGifSticker: true,
                mimeType: 'image/gif'
              });
              this.closeStoreModal();
            };

            let deleteCustomGifFn = null;
            if (entry.isCustom) {
              deleteCustomGifFn = () => {
                if (confirm('Delete this saved GIF from device?')) {
                  this.deleteCustomGif(entry.id);
                  renderGifTiles(searchInput?.value || '');
                }
              };
              const delBtn = document.createElement('button');
              delBtn.type = 'button';
              delBtn.className = 'sticker-tile-del-btn';
              delBtn.title = 'Delete GIF';
              delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
              delBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                deleteCustomGifFn();
              });
              tile.appendChild(delBtn);
            }

            this.attachTileClashActions(tile, {
              id: entry.id,
              name: label,
              url: entry.dataUrl,
              dataUrl: entry.dataUrl,
              svg: null,
              isVideoSticker: false,
              isGifSticker: true,
              mimeType: 'image/gif'
            }, selectOrSendGif, deleteCustomGifFn);

            tile.addEventListener('click', selectOrSendGif);
            grid.appendChild(tile);
          });
        };

        searchInput?.addEventListener('input', () => {
          renderGifTiles(searchInput.value);
        });
        renderGifTiles('');
        return;
      }

      if (packId === 'video_sound') {
        const uploadCard = document.createElement('div');
        uploadCard.className = 'sticker-tile-add-card';
        uploadCard.innerHTML = `
          <i class="fa-solid fa-film text-2xl text-[#00d4ff] mb-1"></i>
          <span>Add Video/Audio</span>
        `;
        uploadCard.addEventListener('click', () => {
          this.closeStoreModal();
          this.openStudioModal();
        });
        grid.appendChild(uploadCard);
      }

      // Preset Pack rendering
      const pack = PRESET_PACKS.find(p => p.id === packId);
      if (!pack) return;

      pack.stickers.forEach(s => {
        const tile = document.createElement('div');
        tile.className = 'sticker-tile-item';
        tile.style.position = 'relative';
        tile.title = `${s.name} (Click to send)`;

        const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(s.svg)}`;
        const img = document.createElement('img');
        img.src = dataUrl;
        img.className = 'sticker-tile-img';
        tile.appendChild(img);

        if (s.soundPreset || s.audioUrl) {
          const aBadge = document.createElement('span');
          aBadge.className = 'sticker-tile-audio-badge';
          aBadge.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
          tile.appendChild(aBadge);
        }
        if (s.isAnimated) {
          const mBadge = document.createElement('span');
          mBadge.className = 'sticker-tile-video-badge';
          mBadge.textContent = 'LIVE';
          tile.appendChild(mBadge);
        }

        const sendPresetSticker = () => {
          if (typeof this._onSelectCallback === 'function') {
            const cb = this._onSelectCallback;
            this.closeStoreModal();
            cb({
              id: s.id,
              dataUrl,
              label: s.name,
              name: s.name,
              mimeType: 'image/svg+xml',
              isGif: false,
              isGifSticker: false
            });
            return;
          }
          const meta = {
            isVideoSticker: false,
            hasAudio: Boolean(s.soundPreset || s.audioUrl),
            soundPreset: s.soundPreset || null,
            audioUrl: s.audioUrl || null
          };
          if (meta.hasAudio) playNexStickerAudio(meta);
          this.sendStickerToChat(dataUrl, s.name, meta);
          this.closeStoreModal();
        };

        this.attachTileClashActions(tile, {
          id: s.id,
          name: s.name,
          url: dataUrl,
          dataUrl,
          svg: s.svg,
          isVideoSticker: false,
          mimeType: 'image/svg+xml',
          hasAudio: Boolean(s.soundPreset || s.audioUrl),
          soundPreset: s.soundPreset || null,
          audioUrl: s.audioUrl || null
        }, sendPresetSticker, null);

        tile.addEventListener('click', sendPresetSticker);

        grid.appendChild(tile);
      });
    }

    // ─── 3. Canvas Sticker Studio Implementation ───
    bindStudioEvents() {
      const studioModalEl = document.getElementById('stickerStudioModal');
      if (!studioModalEl || studioModalEl.dataset.nexStudioBound === '1') return;
      studioModalEl.dataset.nexStudioBound = '1';

      const dropzone = document.getElementById('stickerDropzone');
      const fileInput = document.getElementById('stickerImageInput');
      const replaceBtn = document.getElementById('stickerReplaceMediaBtn');
      const canvas = document.getElementById('stickerStudioCanvas');
      const borderRange = document.getElementById('stickerBorderRange');
      const strokeVal = document.getElementById('strokeVal');
      const zoomRange = document.getElementById('stickerZoomRange');
      const zoomVal = document.getElementById('stickerZoomVal');
      const rotateRange = document.getElementById('stickerRotateRange');
      const rotateVal = document.getElementById('stickerRotateVal');
      const rotate90Btn = document.getElementById('stickerRotate90Btn');
      const flipHBtn = document.getElementById('stickerFlipHBtn');
      const resetTransformBtn = document.getElementById('stickerResetTransformBtn');
      const captionInput = document.getElementById('stickerCaptionInput');
      const uppercaseBtn = document.getElementById('stickerUppercaseToggle');
      const stylePills = document.querySelectorAll('.sticker-style-pill');
      const filterPills = document.querySelectorAll('.sticker-filter-pill');
      const posPills = document.querySelectorAll('.sticker-pos-pill');
      const borderSwatches = document.querySelectorAll('#stickerBorderSwatches .sticker-swatch');
      const textSwatches = document.querySelectorAll('#stickerTextSwatches .sticker-swatch');
      const studioTabs = document.querySelectorAll('.sticker-studio-tab');
      const studioPanes = document.querySelectorAll('.sticker-studio-pane');
      const saveBtn = document.getElementById('saveStickerToDeviceBtn');
      const saveCopyBtn = document.getElementById('saveStickerAsCopyBtn');
      const sendBtn = document.getElementById('sendStickerDirectBtn');

      this.studioStyle = this.studioStyle || 'diecut';
      this.studioBorderWidth = Number.isFinite(this.studioBorderWidth) ? this.studioBorderWidth : 6;
      this.studioBorderColor = this.studioBorderColor || '#ffffff';
      this.studioFilter = this.studioFilter || 'none';
      this.studioCaption = this.studioCaption || '';
      this.studioCaptionPos = this.studioCaptionPos || 'bottom';
      this.studioCaptionColor = this.studioCaptionColor || '#ffffff';
      this.studioUppercase = this.studioUppercase !== false;
      this.studioZoom = this.studioZoom || 1;
      this.studioRotation = this.studioRotation || 0;
      this.studioFlipX = Boolean(this.studioFlipX);
      this.studioOffsetX = this.studioOffsetX || 0;
      this.studioOffsetY = this.studioOffsetY || 0;
      this.studioSoundPreset = this.studioSoundPreset || 'none';

      const soundSelect = document.getElementById('stickerSoundPresetSelect');
      const audioInput = document.getElementById('stickerAudioInput');
      const testSoundBtn = document.getElementById('stickerTestSoundBtn');

      // Tab switching
      studioTabs.forEach((tab) => {
        tab.addEventListener('click', () => {
          const target = tab.getAttribute('data-studio-tab');
          studioTabs.forEach((t) => {
            const active = t === tab;
            t.classList.toggle('active', active);
            t.setAttribute('aria-selected', active ? 'true' : 'false');
          });
          studioPanes.forEach((p) => {
            p.classList.toggle('active', p.getAttribute('data-studio-pane') === target);
          });
        });
      });

      // Interactive drag-to-reposition on the canvas with pointercancel/lostpointercapture cleanup
      if (canvas) {
        let draggingCanvas = false;
        let dragPointerId = null;
        let lastX = 0;
        let lastY = 0;

        const stopCanvasDrag = (ev) => {
          const pid = ev && typeof ev.pointerId === 'number' ? ev.pointerId : dragPointerId;
          draggingCanvas = false;
          dragPointerId = null;
          canvas.classList.remove('is-panning');
          if (pid !== null && pid !== undefined) {
            try {
              if (typeof canvas.hasPointerCapture !== 'function' || canvas.hasPointerCapture(pid)) {
                canvas.releasePointerCapture(pid);
              }
            } catch (_) {}
          }
        };

        canvas.addEventListener('pointerdown', (e) => {
          if (!this.studioImage) return;
          draggingCanvas = true;
          dragPointerId = e.pointerId;
          lastX = e.clientX;
          lastY = e.clientY;
          canvas.classList.add('is-panning');
          try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        });
        canvas.addEventListener('pointermove', (e) => {
          if (!draggingCanvas || !this.studioImage) return;
          const rect = canvas.getBoundingClientRect();
          const scaleX = rect.width ? (canvas.width / rect.width) : 1;
          const scaleY = rect.height ? (canvas.height / rect.height) : 1;
          const dx = (e.clientX - lastX) * scaleX;
          const dy = (e.clientY - lastY) * scaleY;
          lastX = e.clientX;
          lastY = e.clientY;
          this.studioOffsetX = Math.max(-180, Math.min(180, (this.studioOffsetX || 0) + dx));
          this.studioOffsetY = Math.max(-180, Math.min(180, (this.studioOffsetY || 0) + dy));
          this.redrawStudioCanvas();
        });
        canvas.addEventListener('pointerup', stopCanvasDrag);
        canvas.addEventListener('pointercancel', stopCanvasDrag);
        canvas.addEventListener('lostpointercapture', stopCanvasDrag);
      }

      soundSelect?.addEventListener('change', () => {
        this.studioSoundPreset = soundSelect.value || 'none';
      });
      audioInput?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        this.studioAudioFile = f;
        this.studioAudioUrl = URL.createObjectURL(f);
        if (soundSelect) soundSelect.value = 'sci_fi_chime';
        if (window.showNotif) window.showNotif(`Audio "${f.name}" attached to sticker!`, 'success', 1800);
      });
      testSoundBtn?.addEventListener('click', () => {
        playNexStickerAudio({
          audioUrl: this.studioAudioUrl,
          soundPreset: this.studioSoundPreset !== 'none' ? this.studioSoundPreset : 'sci_fi_chime'
        });
      });

      if (dropzone && fileInput) {
        dropzone.addEventListener('click', () => fileInput.click());
        dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
        dropzone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('dragover');
          if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            this.loadStudioImage(e.dataTransfer.files[0]);
          }
        });
        fileInput.addEventListener('change', () => {
          if (fileInput.files && fileInput.files[0]) {
            this.loadStudioImage(fileInput.files[0]);
          }
        });
      }
      replaceBtn?.addEventListener('click', () => fileInput?.click());

      if (zoomRange && zoomVal) {
        zoomRange.addEventListener('input', () => {
          const pct = parseInt(zoomRange.value, 10) || 100;
          this.studioZoom = pct / 100;
          zoomVal.textContent = `${pct}%`;
          this.redrawStudioCanvas();
        });
      }

      if (rotateRange && rotateVal) {
        rotateRange.addEventListener('input', () => {
          this.studioRotation = parseInt(rotateRange.value, 10) || 0;
          rotateVal.textContent = `${this.studioRotation}°`;
          this.redrawStudioCanvas();
        });
      }

      rotate90Btn?.addEventListener('click', () => {
        let next = ((this.studioRotation || 0) + 90);
        if (next > 180) next -= 360;
        this.studioRotation = next;
        if (rotateRange) rotateRange.value = String(next);
        if (rotateVal) rotateVal.textContent = `${next}°`;
        this.redrawStudioCanvas();
      });

      flipHBtn?.addEventListener('click', () => {
        this.studioFlipX = !this.studioFlipX;
        flipHBtn.classList.toggle('active', this.studioFlipX);
        this.redrawStudioCanvas();
      });

      resetTransformBtn?.addEventListener('click', () => {
        this.studioZoom = 1;
        this.studioRotation = 0;
        this.studioFlipX = false;
        this.studioOffsetX = 0;
        this.studioOffsetY = 0;
        this.studioFilter = 'none';
        if (zoomRange) zoomRange.value = '100';
        if (zoomVal) zoomVal.textContent = '100%';
        if (rotateRange) rotateRange.value = '0';
        if (rotateVal) rotateVal.textContent = '0°';
        if (flipHBtn) flipHBtn.classList.remove('active');
        filterPills.forEach((p) => p.classList.toggle('active', p.getAttribute('data-filter') === 'none'));
        this.redrawStudioCanvas();
      });

      if (borderRange && strokeVal) {
        borderRange.addEventListener('input', () => {
          this.studioBorderWidth = parseInt(borderRange.value, 10);
          strokeVal.textContent = `${this.studioBorderWidth}px`;
          this.redrawStudioCanvas();
        });
      }

      borderSwatches.forEach((sw) => {
        sw.addEventListener('click', () => {
          borderSwatches.forEach((s) => s.classList.remove('active'));
          sw.classList.add('active');
          this.studioBorderColor = sw.getAttribute('data-border-color') || '#ffffff';
          this.redrawStudioCanvas();
        });
      });

      filterPills.forEach((pill) => {
        pill.addEventListener('click', () => {
          filterPills.forEach((p) => p.classList.remove('active'));
          pill.classList.add('active');
          this.studioFilter = pill.getAttribute('data-filter') || 'none';
          this.redrawStudioCanvas();
        });
      });

      if (captionInput) {
        captionInput.addEventListener('input', () => {
          this.studioCaption = captionInput.value;
          this.redrawStudioCanvas();
        });
      }

      uppercaseBtn?.addEventListener('click', () => {
        this.studioUppercase = !this.studioUppercase;
        uppercaseBtn.classList.toggle('active', this.studioUppercase);
        this.redrawStudioCanvas();
      });

      posPills.forEach((pill) => {
        pill.addEventListener('click', () => {
          posPills.forEach((p) => p.classList.remove('active'));
          pill.classList.add('active');
          this.studioCaptionPos = pill.getAttribute('data-pos') || 'bottom';
          this.redrawStudioCanvas();
        });
      });

      textSwatches.forEach((sw) => {
        sw.addEventListener('click', () => {
          textSwatches.forEach((s) => s.classList.remove('active'));
          sw.classList.add('active');
          this.studioCaptionColor = sw.getAttribute('data-text-color') || '#ffffff';
          this.redrawStudioCanvas();
        });
      });

      stylePills.forEach(pill => {
        pill.addEventListener('click', () => {
          stylePills.forEach(p => p.classList.remove('active'));
          pill.classList.add('active');
          this.studioStyle = pill.getAttribute('data-style');
          this.redrawStudioCanvas();
        });
      });

      const buildStudioStickerPayload = async () => {
        let finalAudioUrl = this.studioAudioUrl || null;
        if (this.studioAudioFile) {
          try {
            finalAudioUrl = await new Promise((resolve, reject) => {
              const r = new FileReader();
              r.onload = (ev) => resolve(ev.target.result);
              r.onerror = () => reject(r.error);
              r.readAsDataURL(this.studioAudioFile);
            });
          } catch (_) {
            finalAudioUrl = this.studioAudioUrl || null;
          }
        }

        if (this.studioVideoFile) {
          let videoUrl = null;
          try {
            videoUrl = await new Promise((resolve, reject) => {
              const r = new FileReader();
              r.onload = (ev) => resolve(ev.target.result);
              r.onerror = () => reject(r.error);
              r.readAsDataURL(this.studioVideoFile);
            });
          } catch (_) {
            videoUrl = this.studioVideoPreviewUrl;
          }
          return {
            dataUrl: videoUrl,
            isVideoSticker: true,
            mimeType: this.studioVideoFile.type || 'video/mp4',
            hasAudio: Boolean(finalAudioUrl || this.studioSoundPreset !== 'none' || true),
            audioUrl: finalAudioUrl,
            soundPreset: this.studioSoundPreset !== 'none' ? this.studioSoundPreset : null
          };
        }

        if (this.studioPreloadedIsVideo && this.studioPreloadedDataUrl) {
          return {
            dataUrl: this.studioPreloadedDataUrl,
            isVideoSticker: true,
            mimeType: this.studioPreloadedMimeType || 'video/mp4',
            hasAudio: Boolean(finalAudioUrl || this.studioSoundPreset !== 'none' || true),
            audioUrl: finalAudioUrl,
            soundPreset: this.studioSoundPreset !== 'none' ? this.studioSoundPreset : null
          };
        }

        const cEl = document.getElementById('stickerStudioCanvas');
        let dataUrl = '';
        if (cEl) {
          try {
            dataUrl = cEl.toDataURL('image/webp', 0.95);
          } catch (_) {
            dataUrl = this.studioPreloadedDataUrl || '';
          }
        }
        return {
          dataUrl,
          isVideoSticker: false,
          mimeType: 'image/webp',
          hasAudio: Boolean(finalAudioUrl || this.studioSoundPreset !== 'none'),
          audioUrl: finalAudioUrl,
          soundPreset: this.studioSoundPreset !== 'none' ? this.studioSoundPreset : null
        };
      };

      const persistStudioSticker = async ({ asCopy = false } = {}) => {
        const payload = await buildStudioStickerPayload();
        if (!payload.dataUrl) return;
        const captionName = this.studioCaption ? (this.studioUppercase ? this.studioCaption.toUpperCase() : this.studioCaption) : '';
        const keepId = !asCopy && this._editingStickerId;
        const record = {
          id: keepId || ('stk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7)),
          name: captionName || (payload.isVideoSticker ? 'Video Sticker' : 'Custom Sticker'),
          pack: 'my_stickers',
          packName: 'My Stickers',
          creator: 'You',
          dataUrl: payload.dataUrl,
          isVideoSticker: payload.isVideoSticker,
          mimeType: payload.mimeType,
          hasAudio: payload.hasAudio,
          audioUrl: payload.audioUrl,
          soundPreset: payload.soundPreset,
          createdAt: keepId ? (this._editingCreatedAt || Date.now()) : Date.now(),
          updatedAt: Date.now()
        };
        await this.saveCustomSticker(record);
        if (window.showNotif) {
          window.showNotif(keepId ? 'Sticker updated!' : 'Sticker saved to your collection!', 'success');
        }
        this.closeStudioModal();
        if (this._studioReturnTarget === 'hub' && typeof window.openStickerHubDrawer === 'function') {
          window.openStickerHubDrawer({ tab: 'sticker', section: 'pack:my_stickers' });
        } else if (typeof window.openStickerHubDrawer === 'function' && !document.getElementById('stickerStoreModal')?.style?.display?.includes('flex')) {
          window.openStickerHubDrawer({ tab: 'sticker', section: 'pack:my_stickers' });
        } else {
          this.openStoreModal('my_stickers');
        }
      };

      if (saveBtn) {
        saveBtn.addEventListener('click', () => persistStudioSticker({ asCopy: false }));
      }
      if (saveCopyBtn) {
        saveCopyBtn.addEventListener('click', () => persistStudioSticker({ asCopy: true }));
      }

      if (sendBtn) {
        sendBtn.addEventListener('click', async () => {
          const payload = await buildStudioStickerPayload();
          if (!payload.dataUrl) return;
          const captionName = this.studioCaption ? (this.studioUppercase ? this.studioCaption.toUpperCase() : this.studioCaption) : '';
          const name = captionName || (payload.isVideoSticker ? 'Video Sticker' : 'Custom Sticker');
          this.recordRecentSticker({ ...payload, name, creator: 'You', packName: 'My Stickers' }).catch(() => {});
          this.sendStickerToChat(payload.dataUrl, name, payload);
          this.closeStudioModal();
        });
      }
    }

    loadStudioImage(file) {
      if (!file) return;
      const canvas = document.getElementById('stickerStudioCanvas');
      const vidPrev = document.getElementById('stickerStudioVideoPreview');
      const isVideo = (file.type && file.type.startsWith('video/')) || /\.(mp4|webm|mov)$/i.test(file.name || '');

      this.studioPreloadedIsVideo = false;
      this.studioPreloadedDataUrl = null;
      this.studioPreloadedMimeType = null;

      if (isVideo) {
        this.studioVideoFile = file;
        this.studioImage = null;
        if (this.studioVideoPreviewUrl) {
          try { URL.revokeObjectURL(this.studioVideoPreviewUrl); } catch (_) {}
        }
        this.studioVideoPreviewUrl = URL.createObjectURL(file);
        if (canvas) canvas.style.display = 'none';
        if (vidPrev) {
          vidPrev.src = this.studioVideoPreviewUrl;
          vidPrev.muted = false;
          vidPrev.style.display = 'block';
          vidPrev.play().catch(() => { vidPrev.muted = true; vidPrev.play().catch(() => {}); });
        }
        return;
      }

      this.studioVideoFile = null;
      if (vidPrev) {
        vidPrev.pause();
        vidPrev.style.display = 'none';
      }
      if (canvas) canvas.style.display = 'block';

      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          this.studioImage = img;
          this.redrawStudioCanvas();
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }

    drawDefaultStudioCanvas() {
      const canvas = document.getElementById('stickerStudioCanvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Default sample sticker if none loaded yet
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;

      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(180, 180, 120, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.restore();

      ctx.font = '900 32px Impact, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 5;
      ctx.textAlign = 'center';
      ctx.strokeText('DROP PHOTO HERE', 180, 175);
      ctx.fillText('DROP PHOTO HERE', 180, 175);

      ctx.font = '700 16px Inter, sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText('Turn any picture into a sticker!', 180, 210);
    }

    redrawStudioCanvas() {
      const canvas = document.getElementById('stickerStudioCanvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      if (!this.studioImage) {
        this.drawDefaultStudioCanvas();
        return;
      }

      const img = this.studioImage;
      const natW = img.naturalWidth || img.width || 320;
      const natH = img.naturalHeight || img.height || 320;
      const pad = 28;
      const maxBox = W - pad * 2;
      const baseScale = Math.min(maxBox / natW, maxBox / natH);
      const drawW = natW * baseScale;
      const drawH = natH * baseScale;

      const zoom = Number(this.studioZoom) || 1;
      const rotRad = ((Number(this.studioRotation) || 0) * Math.PI) / 180;
      const flip = this.studioFlipX ? -1 : 1;
      const cx = W / 2 + (Number(this.studioOffsetX) || 0);
      const cy = H / 2 + (Number(this.studioOffsetY) || 0);

      const filterMap = {
        none: 'none',
        vivid: 'saturate(1.38) contrast(1.08)',
        crisp: 'contrast(1.18) brightness(1.04)',
        mono: 'grayscale(1) contrast(1.12)',
        warm: 'sepia(0.28) saturate(1.22) brightness(1.03)',
      };
      const canvasFilter = filterMap[this.studioFilter] || 'none';

      // Render transformed artwork onto an offscreen canvas with preserved aspect ratio
      const artCanvas = document.createElement('canvas');
      artCanvas.width = W;
      artCanvas.height = H;
      const artCtx = artCanvas.getContext('2d');
      artCtx.save();
      artCtx.translate(cx, cy);
      artCtx.rotate(rotRad);
      artCtx.scale(zoom * flip, zoom);
      artCtx.filter = canvasFilter;
      artCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      artCtx.restore();

      const borderW = Math.max(0, Number(this.studioBorderWidth) || 0);
      const borderColor = this.studioBorderColor || '#ffffff';

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;

      if (this.studioStyle === 'circle') {
        const radius = (W - pad * 2) / 2;
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, radius, 0, Math.PI * 2);
        if (borderW > 0) {
          ctx.strokeStyle = borderColor;
          ctx.lineWidth = borderW * 2;
          ctx.stroke();
        }
        ctx.clip();
        ctx.drawImage(artCanvas, 0, 0);
      } else if (this.studioStyle === 'squircle') {
        const x = pad;
        const y = pad;
        const size = W - pad * 2;
        ctx.beginPath();
        ctx.roundRect(x, y, size, size, 44);
        if (borderW > 0) {
          ctx.strokeStyle = borderColor;
          ctx.lineWidth = borderW * 2;
          ctx.stroke();
        }
        ctx.clip();
        ctx.drawImage(artCanvas, 0, 0);
      } else if (this.studioStyle === 'diecut' && borderW > 0) {
        // Crisp 16-angle ring silhouette outline around transparent PNG/WebP cutouts
        const tintCanvas = document.createElement('canvas');
        tintCanvas.width = W;
        tintCanvas.height = H;
        const tCtx = tintCanvas.getContext('2d');
        tCtx.drawImage(artCanvas, 0, 0);
        tCtx.globalCompositeOperation = 'source-in';
        tCtx.fillStyle = borderColor;
        tCtx.fillRect(0, 0, W, H);

        const steps = 16;
        for (let i = 0; i < steps; i++) {
          const ang = (i / steps) * Math.PI * 2;
          ctx.drawImage(tintCanvas, Math.cos(ang) * borderW, Math.sin(ang) * borderW);
        }
        ctx.shadowColor = 'transparent';
        ctx.drawImage(artCanvas, 0, 0);
      } else {
        ctx.drawImage(artCanvas, 0, 0);
      }

      ctx.restore();

      // Caption overlay (supports Top / Center / Bottom + custom color + casing)
      if (this.studioCaption && this.studioCaption.trim()) {
        const text = this.studioUppercase ? this.studioCaption.toUpperCase() : this.studioCaption;
        const textColor = this.studioCaptionColor || '#ffffff';
        const strokeColor = textColor.toLowerCase() === '#0b141a' ? '#ffffff' : '#0b141a';
        ctx.save();
        ctx.font = '800 32px Inter, Impact, sans-serif';
        ctx.fillStyle = textColor;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 6;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;

        const captionY = this.studioCaptionPos === 'top' ? 46 : (this.studioCaptionPos === 'center' ? H / 2 : H - 42);
        ctx.strokeText(text, W / 2, captionY, W - 36);
        ctx.fillText(text, W / 2, captionY, W - 36);
        ctx.restore();
      }
    }

    // ─── 4. Send Sticker into Chat ───
    sendStickerToChat(stickerUrl, stickerName, stickerMeta = {}) {
      if (stickerUrl && !stickerMeta?.isGifSticker) {
        this.recordRecentSticker({
          id: stickerMeta?.id,
          name: stickerName || 'Sticker',
          dataUrl: stickerUrl,
          isVideoSticker: Boolean(stickerMeta?.isVideoSticker),
          mimeType: stickerMeta?.mimeType,
          hasAudio: Boolean(stickerMeta?.hasAudio),
          audioUrl: stickerMeta?.audioUrl || null,
          soundPreset: stickerMeta?.soundPreset || null,
          packName: stickerMeta?.packName || 'NexChat',
          creator: stickerMeta?.creator || 'Custom Sticker'
        }).catch(() => {});
      }
      if (typeof window.dispatchStickerMessage === 'function') {
        window.dispatchStickerMessage(stickerUrl, stickerName, stickerMeta);
      } else if (typeof window.sendMessage === 'function') {
        // Fallback: Set attachment as sticker
        if (typeof window.setSelectedFileState === 'function') {
          window.setSelectedFileState(null);
        } else {
          window.selectedFile = null;
        }
        const input = document.getElementById('message-input');
        if (input) input.value = '';
        
        // Dispatch synthetic event or direct call
        const event = new CustomEvent('nex_send_sticker', {
          detail: { url: stickerUrl, name: stickerName, meta: stickerMeta }
        });
        window.dispatchEvent(event);
      }
      if (navigator.vibrate) navigator.vibrate(25);
    }
  }

  // Export to global scope
  window.nexStickerStore = new NexStickerStore();
})();
