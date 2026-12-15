/**
 * NEXCHAT Christmas Snowfall ("Snow Drop") + Snow Pile + Flanking Snowmen
 * Shared lightweight module for Login, Register, and Reset pages.
 *
 * Performance & Accessibility safeguards:
 *  - Respects prefers-reduced-motion: reduce (static snow pile + snowmen + single static flake frame)
 *  - Caps canvas devicePixelRatio at 1.5
 *  - Hardware/viewport budget detection (hardwareConcurrency, deviceMemory, saveData, viewport width)
 *  - Dynamic rAF delta watchdog: steps down flake count / disables rotation / caps cadence if FPS < ~40
 *  - Pauses animation loop immediately when document.hidden is true or intro overlay is active
 *  - Strictly pointer-events: none and zero Unicode emojis
 */
(function initNexChristmasSnow() {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__nexChristmasSnowMounted) return;
  window.__nexChristmasSnowMounted = true;

  var STORAGE_ENABLED_KEY = 'nex_christmas_snow_enabled';
  var STORAGE_LOW_END_KEY = 'nex_low_end_mode';
  var SCENE_ID = 'nexChristmasScene';
  var CANVAS_ID = 'nexSnowCanvas';
  var SESSION_LEVEL_KEY = 'nex_christmas_snow_level';
  var MAX_DPR = 1.5;
  var MIN_FLAKES = 14;
  var DEFAULT_LEVEL = 3;
  var MIN_LEVEL = 0;
  var MAX_LEVEL = 8;
  var FPS_THRESHOLD_MS = 25; // ~40 FPS
  var _mounted = false;
  var _stopLoopFn = null;

  function isLowEndActive() {
    try {
      if (window.NexLowEndPerf && typeof window.NexLowEndPerf.isLowEndMode === 'function') {
        return window.NexLowEndPerf.isLowEndMode();
      }
      if (document.documentElement && document.documentElement.classList.contains('nex-low-end')) return true;
      if (document.body && document.body.classList.contains('nex-low-end')) return true;
      return localStorage.getItem(STORAGE_LOW_END_KEY) !== 'false';
    } catch (_) {
      return true;
    }
  }

  function isSnowOptedIn() {
    try {
      return localStorage.getItem(STORAGE_ENABLED_KEY) === 'true' && !isLowEndActive();
    } catch (_) {
      return false;
    }
  }

  // Multipliers per level (0 = calm/off, 3 = default 1.0x, 8 = blizzard)
  var LEVEL_PROFILES = [
    { countMult: 0,    speedMult: 0.5,  label: 'Calm (0%)' },
    { countMult: 0.35, speedMult: 0.75, label: 'Light (35%)' },
    { countMult: 0.65, speedMult: 0.88, label: 'Gentle (65%)' },
    { countMult: 1.0,  speedMult: 1.0,  label: 'Normal (100%)' },
    { countMult: 1.4,  speedMult: 1.18, label: 'Brisk (140%)' },
    { countMult: 1.85, speedMult: 1.36, label: 'Heavy (185%)' },
    { countMult: 2.35, speedMult: 1.55, label: 'Storm (235%)' },
    { countMult: 2.9,  speedMult: 1.76, label: 'Gale (290%)' },
    { countMult: 3.5,  speedMult: 2.0,  label: 'Blizzard (350%)' }
  ];

  function buildSnowPileMarkup() {
    return (
      '<div class="nex-snow-horizon-glow" aria-hidden="true"></div>' +
      '<div class="nex-snow-pile" aria-hidden="true">' +
        '<svg class="nex-snow-pile-svg" viewBox="0 0 1440 160" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">' +
          '<defs>' +
            '<linearGradient id="nexSnowBackGrad" x1="0" y1="0" x2="0" y2="1">' +
              '<stop offset="0%" stop-color="#9dc4ea" stop-opacity="0.46"/>' +
              '<stop offset="100%" stop-color="#4e749e" stop-opacity="0.72"/>' +
            '</linearGradient>' +
            '<linearGradient id="nexSnowMidGrad" x1="0" y1="0" x2="0" y2="1">' +
              '<stop offset="0%" stop-color="#e3f1ff" stop-opacity="0.88"/>' +
              '<stop offset="65%" stop-color="#b4d2ef" stop-opacity="0.94"/>' +
              '<stop offset="100%" stop-color="#8bb1d8" stop-opacity="0.98"/>' +
            '</linearGradient>' +
            '<linearGradient id="nexSnowFrontGrad" x1="0" y1="0" x2="0" y2="1">' +
              '<stop offset="0%" stop-color="#ffffff"/>' +
              '<stop offset="48%" stop-color="#e9f4ff"/>' +
              '<stop offset="100%" stop-color="#c3dcf4"/>' +
            '</linearGradient>' +
            '<linearGradient id="nexSnowRimGrad" x1="0" y1="0" x2="1" y2="0">' +
              '<stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>' +
              '<stop offset="25%" stop-color="#b8f3ff" stop-opacity="0.9"/>' +
              '<stop offset="50%" stop-color="#d8fff0" stop-opacity="0.85"/>' +
              '<stop offset="75%" stop-color="#b8f3ff" stop-opacity="0.9"/>' +
              '<stop offset="100%" stop-color="#ffffff" stop-opacity="0.95"/>' +
            '</linearGradient>' +
          '</defs>' +
          /* Distant misty drift */
          '<path d="M0,74 C150,36 280,54 440,94 C610,132 830,132 1000,94 C1160,54 1290,36 1440,74 L1440,160 L0,160 Z" fill="url(#nexSnowBackGrad)"/>' +
          /* Mid sculpted snowbank */
          '<path d="M0,92 C140,56 300,76 470,110 C640,138 800,138 970,110 C1140,76 1300,56 1440,92 L1440,160 L0,160 Z" fill="url(#nexSnowMidGrad)"/>' +
          /* Foreground sculpted snow pile: rises on flanks for snowmen, dips gently beneath auth card */
          '<path d="M0,104 C120,76 260,84 420,118 C590,144 850,144 1020,118 C1180,84 1320,76 1440,104 L1440,160 L0,160 Z" fill="url(#nexSnowFrontGrad)"/>' +
          /* Crisp highlight rim */
          '<path d="M0,104 C120,76 260,84 420,118 C590,144 850,144 1020,118 C1180,84 1320,76 1440,104" fill="none" stroke="url(#nexSnowRimGrad)" stroke-width="2.4" stroke-linecap="round"/>' +
          /* Subtle crisp frost glints */
          '<polygon points="184,96 187,90 190,96 196,99 190,102 187,108 184,102 178,99" fill="#ffffff" opacity="0.85"/>' +
          '<polygon points="1248,95 1251,89 1254,95 1260,98 1254,101 1251,107 1248,101 1242,98" fill="#ffffff" opacity="0.85"/>' +
          '<circle cx="495" cy="134" r="2.2" fill="#ffffff" opacity="0.7"/>' +
          '<circle cx="940" cy="133" r="2.2" fill="#ffffff" opacity="0.7"/>' +
        '</svg>' +
      '</div>'
    );
  }

  function buildLeftSnowmanMarkup() {
    return (
      '<button type="button" id="nexSnowmanIncrease" class="nex-snowman nex-snowman-left" aria-label="Increase snowfall" title="Click to increase snowfall">' +
        '<span class="nex-snowman-badge" aria-live="polite"></span>' +
        '<svg class="nex-snowman-svg" aria-hidden="true" viewBox="0 0 180 230" xmlns="http://www.w3.org/2000/svg">' +
          '<defs>' +
            '<radialGradient id="nexSnowBallL" cx="38%" cy="30%" r="70%">' +
              '<stop offset="0%" stop-color="#ffffff"/>' +
              '<stop offset="68%" stop-color="#e5f1fc"/>' +
              '<stop offset="100%" stop-color="#b8d3ee"/>' +
            '</radialGradient>' +
            '<linearGradient id="nexHatL" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0%" stop-color="#293244"/>' +
              '<stop offset="100%" stop-color="#111622"/>' +
            '</linearGradient>' +
            '<linearGradient id="nexScarfL" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0%" stop-color="#ef4444"/>' +
              '<stop offset="100%" stop-color="#b91c1c"/>' +
            '</linearGradient>' +
          '</defs>' +
          /* Ground shadow */
          '<ellipse cx="90" cy="214" rx="52" ry="10" fill="rgba(12, 32, 62, 0.34)"/>' +
          /* Left back twig arm */
          '<g stroke="#6b4423" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
            '<path d="M52,126 L22,108 L12,96" stroke-width="4.2"/>' +
            '<path d="M26,110 L17,118" stroke-width="3"/>' +
            '<path d="M22,108 L26,95" stroke-width="2.8"/>' +
          '</g>' +
          /* Right waving twig arm */
          '<g class="nex-snowman-arm-wave-right" stroke="#6b4423" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
            '<path d="M126,125 L154,96 L163,80" stroke-width="4.2"/>' +
            '<path d="M152,98 L167,96" stroke-width="3"/>' +
            '<path d="M154,96 L151,82" stroke-width="2.8"/>' +
          '</g>' +
          /* Bottom snow sphere */
          '<circle cx="90" cy="172" r="42" fill="url(#nexSnowBallL)" stroke="#cbe1f6" stroke-width="1.4"/>' +
          /* Middle snow sphere */
          '<circle cx="90" cy="120" r="32" fill="url(#nexSnowBallL)" stroke="#cbe1f6" stroke-width="1.4"/>' +
          /* Coal buttons */
          '<circle cx="92" cy="112" r="3.6" fill="#1e293b"/>' +
          '<circle cx="93" cy="127" r="3.8" fill="#1e293b"/>' +
          '<circle cx="92" cy="158" r="4.1" fill="#1e293b"/>' +
          /* Scarf tails & collar */
          '<path d="M98,94 L118,136 L104,142 L88,98 Z" fill="url(#nexScarfL)"/>' +
          '<path d="M98,94 L118,136" stroke="#10b981" stroke-width="3" stroke-dasharray="5 6"/>' +
          '<path d="M81,96 L73,132 L85,135 L92,98 Z" fill="#dc2626"/>' +
          '<rect x="63" y="87" width="54" height="14" rx="7" fill="url(#nexScarfL)" stroke="#991b1b" stroke-width="1"/>' +
          '<rect x="74" y="88" width="9" height="12" rx="2" fill="#00d878" opacity="0.9"/>' +
          '<rect x="97" y="88" width="9" height="12" rx="2" fill="#00d878" opacity="0.9"/>' +
          /* Head snow sphere */
          '<circle cx="90" cy="68" r="24" fill="url(#nexSnowBallL)" stroke="#cbe1f6" stroke-width="1.4"/>' +
          /* Rosy cheeks */
          '<ellipse cx="75" cy="73" rx="4.5" ry="2.8" fill="#fda4af" opacity="0.58"/>' +
          '<ellipse cx="106" cy="73" rx="4.5" ry="2.8" fill="#fda4af" opacity="0.58"/>' +
          /* Coal eyes + catchlights */
          '<circle cx="82" cy="63" r="3.1" fill="#0f172a"/>' +
          '<circle cx="81" cy="62" r="1" fill="#ffffff"/>' +
          '<circle cx="100" cy="63" r="3.1" fill="#0f172a"/>' +
          '<circle cx="99" cy="62" r="1" fill="#ffffff"/>' +
          /* Carrot nose pointing slightly right toward center */
          '<polygon points="90,68 111,72 90,75" fill="#fb923c" stroke="#ea580c" stroke-width="0.8" stroke-linejoin="round"/>' +
          '<line x1="92" y1="70.5" x2="104" y2="72" stroke="#fed7aa" stroke-width="1" stroke-linecap="round"/>' +
          /* Coal smile */
          '<circle cx="80" cy="79" r="1.7" fill="#1e293b"/>' +
          '<circle cx="85" cy="82" r="1.7" fill="#1e293b"/>' +
          '<circle cx="91" cy="83" r="1.7" fill="#1e293b"/>' +
          '<circle cx="97" cy="82" r="1.7" fill="#1e293b"/>' +
          '<circle cx="102" cy="79" r="1.7" fill="#1e293b"/>' +
          /* Classic Top Hat with emerald ribbon & holly */
          '<g transform="rotate(-6 90 46)">' +
            '<ellipse cx="90" cy="46" rx="30" ry="5.5" fill="url(#nexHatL)" stroke="#475569" stroke-width="1"/>' +
            '<path d="M70,45 L73,16 C73,13 107,13 107,16 L110,45 Z" fill="url(#nexHatL)" stroke="#475569" stroke-width="1"/>' +
            '<rect x="71" y="37" width="38" height="6.5" rx="1.5" fill="#00d878"/>' +
            '<rect x="86" y="36.5" width="8" height="7.5" rx="1.5" fill="none" stroke="#fbbf24" stroke-width="1.6"/>' +
            /* Tiny holly accent */
            '<ellipse cx="107" cy="39" rx="5" ry="2.4" transform="rotate(-25 107 39)" fill="#15803d"/>' +
            '<circle cx="104" cy="41" r="2.2" fill="#ef4444"/>' +
            '<circle cx="108" cy="42" r="2.1" fill="#dc2626"/>' +
          '</g>' +
        '</svg>' +
      '</button>'
    );
  }

  function buildRightSnowmanMarkup() {
    return (
      '<button type="button" id="nexSnowmanDecrease" class="nex-snowman nex-snowman-right" aria-label="Decrease snowfall" title="Click to decrease snowfall">' +
        '<span class="nex-snowman-badge" aria-live="polite"></span>' +
        '<svg class="nex-snowman-svg" aria-hidden="true" viewBox="0 0 180 230" xmlns="http://www.w3.org/2000/svg">' +
          '<defs>' +
            '<radialGradient id="nexSnowBallR" cx="62%" cy="30%" r="70%">' +
              '<stop offset="0%" stop-color="#ffffff"/>' +
              '<stop offset="68%" stop-color="#e5f1fc"/>' +
              '<stop offset="100%" stop-color="#b8d3ee"/>' +
            '</radialGradient>' +
            '<linearGradient id="nexScarfR" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0%" stop-color="#06b6d4"/>' +
              '<stop offset="100%" stop-color="#0284c7"/>' +
            '</linearGradient>' +
            '<linearGradient id="nexBeanieR" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0%" stop-color="#ef4444"/>' +
              '<stop offset="100%" stop-color="#b91c1c"/>' +
            '</linearGradient>' +
          '</defs>' +
          /* Ground shadow */
          '<ellipse cx="90" cy="214" rx="52" ry="10" fill="rgba(12, 32, 62, 0.34)"/>' +
          /* Left waving twig arm */
          '<g class="nex-snowman-arm-wave-left" stroke="#6b4423" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
            '<path d="M54,125 L26,96 L17,80" stroke-width="4.2"/>' +
            '<path d="M28,98 L13,96" stroke-width="3"/>' +
            '<path d="M26,96 L29,82" stroke-width="2.8"/>' +
          '</g>' +
          /* Right twig arm */
          '<g stroke="#6b4423" stroke-linecap="round" stroke-linejoin="round" fill="none">' +
            '<path d="M128,126 L158,108 L168,96" stroke-width="4.2"/>' +
            '<path d="M154,110 L163,118" stroke-width="3"/>' +
            '<path d="M158,108 L154,95" stroke-width="2.8"/>' +
          '</g>' +
          /* Bottom snow sphere */
          '<circle cx="90" cy="172" r="42" fill="url(#nexSnowBallR)" stroke="#cbe1f6" stroke-width="1.4"/>' +
          /* Middle snow sphere */
          '<circle cx="90" cy="120" r="32" fill="url(#nexSnowBallR)" stroke="#cbe1f6" stroke-width="1.4"/>' +
          /* Coal buttons */
          '<circle cx="88" cy="112" r="3.6" fill="#1e293b"/>' +
          '<circle cx="87" cy="127" r="3.8" fill="#1e293b"/>' +
          '<circle cx="88" cy="158" r="4.1" fill="#1e293b"/>' +
          /* Cyan & Crimson scarf */
          '<path d="M82,94 L62,136 L76,142 L92,98 Z" fill="url(#nexScarfR)"/>' +
          '<path d="M82,94 L62,136" stroke="#f8fafc" stroke-width="2.8" stroke-dasharray="5 6"/>' +
          '<path d="M99,96 L107,132 L95,135 L88,98 Z" fill="#0284c7"/>' +
          '<rect x="63" y="87" width="54" height="14" rx="7" fill="url(#nexScarfR)" stroke="#0369a1" stroke-width="1"/>' +
          '<rect x="74" y="88" width="9" height="12" rx="2" fill="#ef4444" opacity="0.9"/>' +
          '<rect x="97" y="88" width="9" height="12" rx="2" fill="#ef4444" opacity="0.9"/>' +
          /* Head snow sphere */
          '<circle cx="90" cy="68" r="24" fill="url(#nexSnowBallR)" stroke="#cbe1f6" stroke-width="1.4"/>' +
          /* Rosy cheeks */
          '<ellipse cx="74" cy="73" rx="4.5" ry="2.8" fill="#fda4af" opacity="0.58"/>' +
          '<ellipse cx="105" cy="73" rx="4.5" ry="2.8" fill="#fda4af" opacity="0.58"/>' +
          /* Coal eyes + catchlights */
          '<circle cx="80" cy="63" r="3.1" fill="#0f172a"/>' +
          '<circle cx="79" cy="62" r="1" fill="#ffffff"/>' +
          '<circle cx="98" cy="63" r="3.1" fill="#0f172a"/>' +
          '<circle cx="97" cy="62" r="1" fill="#ffffff"/>' +
          /* Carrot nose pointing slightly left toward center */
          '<polygon points="90,68 69,72 90,75" fill="#fb923c" stroke="#ea580c" stroke-width="0.8" stroke-linejoin="round"/>' +
          '<line x1="88" y1="70.5" x2="76" y2="72" stroke="#fed7aa" stroke-width="1" stroke-linecap="round"/>' +
          /* Coal smile */
          '<circle cx="78" cy="79" r="1.7" fill="#1e293b"/>' +
          '<circle cx="83" cy="82" r="1.7" fill="#1e293b"/>' +
          '<circle cx="89" cy="83" r="1.7" fill="#1e293b"/>' +
          '<circle cx="95" cy="82" r="1.7" fill="#1e293b"/>' +
          '<circle cx="100" cy="79" r="1.7" fill="#1e293b"/>' +
          /* Cozy Festive Knitted Beanie with Pom-Pom */
          '<g transform="rotate(6 90 46)">' +
            '<path d="M67,46 C67,25 113,25 113,46 Z" fill="url(#nexBeanieR)"/>' +
            '<path d="M71,37 Q90,32 109,37" fill="none" stroke="#38bdf8" stroke-width="3.2" stroke-linecap="round"/>' +
            '<rect x="64" y="42" width="52" height="10" rx="5" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>' +
            '<line x1="74" y1="43" x2="74" y2="51" stroke="#cbd5e1" stroke-width="1.2"/>' +
            '<line x1="84" y1="43" x2="84" y2="51" stroke="#cbd5e1" stroke-width="1.2"/>' +
            '<line x1="95" y1="43" x2="95" y2="51" stroke="#cbd5e1" stroke-width="1.2"/>' +
            '<line x1="105" y1="43" x2="105" y2="51" stroke="#cbd5e1" stroke-width="1.2"/>' +
            '<circle cx="90" cy="23" r="7" fill="#ffffff" stroke="#cbd5e1" stroke-width="1"/>' +
          '</g>' +
        '</svg>' +
      '</button>'
    );
  }

  function createSpriteAtlas(dpr) {
    var scale = Math.max(1, dpr);

    // 1. Soft bokeh snow orb sprite (32x32 logical)
    var orb = document.createElement('canvas');
    orb.width = Math.ceil(32 * scale);
    orb.height = Math.ceil(32 * scale);
    var octx = orb.getContext('2d');
    if (octx) {
      octx.scale(scale, scale);
      var grad = octx.createRadialGradient(16, 16, 1, 16, 16, 15);
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.45, 'rgba(232, 246, 255, 0.85)');
      grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
      octx.fillStyle = grad;
      octx.beginPath();
      octx.arc(16, 16, 15, 0, Math.PI * 2);
      octx.fill();
    }

    // 2. Crisp 6-arm crystalline snowflake sprite (36x36 logical)
    var crystal = document.createElement('canvas');
    crystal.width = Math.ceil(36 * scale);
    crystal.height = Math.ceil(36 * scale);
    var cctx = crystal.getContext('2d');
    if (cctx) {
      cctx.scale(scale, scale);
      cctx.translate(18, 18);
      cctx.strokeStyle = 'rgba(240, 249, 255, 0.96)';
      cctx.lineCap = 'round';
      cctx.lineWidth = 1.6;
      for (var arm = 0; arm < 6; arm++) {
        cctx.save();
        cctx.rotate((arm * Math.PI) / 3);
        cctx.beginPath();
        cctx.moveTo(0, 0);
        cctx.lineTo(0, -14);
        // Outer chevron branch
        cctx.moveTo(0, -9.5);
        cctx.lineTo(-4, -12.5);
        cctx.moveTo(0, -9.5);
        cctx.lineTo(4, -12.5);
        // Inner chevron branch
        cctx.moveTo(0, -5);
        cctx.lineTo(-2.8, -7.2);
        cctx.moveTo(0, -5);
        cctx.lineTo(2.8, -7.2);
        cctx.stroke();
        cctx.restore();
      }
      cctx.fillStyle = '#ffffff';
      cctx.beginPath();
      cctx.arc(0, 0, 2.1, 0, Math.PI * 2);
      cctx.fill();
    }

    // 3. Ultra-light frost dot sprite (12x12 logical)
    var dot = document.createElement('canvas');
    dot.width = Math.ceil(12 * scale);
    dot.height = Math.ceil(12 * scale);
    var dctx = dot.getContext('2d');
    if (dctx) {
      dctx.scale(scale, scale);
      dctx.fillStyle = 'rgba(236, 248, 255, 0.92)';
      dctx.beginPath();
      dctx.arc(6, 6, 4.2, 0, Math.PI * 2);
      dctx.fill();
    }

    return { orb: orb, crystal: crystal, dot: dot };
  }

  function detectDeviceProfile(reducedMotion) {
    var vw = window.innerWidth || 360;
    var cores = Number(navigator.hardwareConcurrency) || 4;
    var mem = Number(navigator.deviceMemory) || 4;
    var saveData = !!(navigator.connection && navigator.connection.saveData);
    var isSmall = vw < 480;
    var isLowEnd = saveData || cores <= 2 || mem <= 2;
    var isMidTier = !isLowEnd && (cores <= 4 || mem <= 4 || vw < 768);

    var targetFlakes;
    if (reducedMotion) {
      targetFlakes = 22;
    } else if (isLowEnd) {
      targetFlakes = isSmall ? 22 : 30;
    } else if (isMidTier) {
      targetFlakes = isSmall ? 34 : 48;
    } else {
      targetFlakes = 72;
    }

    return {
      isLowEnd: isLowEnd,
      isMidTier: isMidTier,
      targetFlakes: targetFlakes,
      dpr: Math.min(window.devicePixelRatio || 1, MAX_DPR)
    };
  }

  function mount() {
    if (!document.body) return;

    var scene = document.getElementById(SCENE_ID);
    if (!scene) {
      scene = document.createElement('div');
      scene.id = SCENE_ID;
      scene.className = 'nex-christmas-scene';
      scene.innerHTML =
        buildSnowPileMarkup() +
        buildLeftSnowmanMarkup() +
        buildRightSnowmanMarkup() +
        '<canvas id="' + CANVAS_ID + '" class="nex-snow-canvas" aria-hidden="true"></canvas>';
      document.body.appendChild(scene);
    }

    var canvas = document.getElementById(CANVAS_ID);
    if (!canvas || !canvas.getContext) {
      scene.classList.add('is-ready');
      return;
    }
    var ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      scene.classList.add('is-ready');
      return;
    }

    var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var reducedMotion = !!(motionQuery && motionQuery.matches);
    var profile = detectDeviceProfile(reducedMotion);

    if (profile.isLowEnd) {
      scene.classList.add('is-low-end');
    }

    var vw = Math.max(320, window.innerWidth || document.documentElement.clientWidth || 360);
    var vh = Math.max(320, window.innerHeight || document.documentElement.clientHeight || 640);
    var currentDpr = profile.dpr;
    var sprites = createSpriteAtlas(currentDpr);

    function loadSavedLevel() {
      try {
        var raw = sessionStorage.getItem(SESSION_LEVEL_KEY);
        if (raw !== null && raw !== '') {
          var parsed = parseInt(raw, 10);
          if (!isNaN(parsed)) {
            return Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, parsed));
          }
        }
      } catch (_) {}
      return DEFAULT_LEVEL;
    }

    function computeLevelSpec(level, prof) {
      var clamped = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, level));
      var cfg = LEVEL_PROFILES[clamped] || LEVEL_PROFILES[DEFAULT_LEVEL];
      if (clamped === 0) {
        return { level: 0, count: 0, speedMult: cfg.speedMult, label: cfg.label };
      }
      // Low-end cap preserves smooth FPS even if user cranks snow up to Blizzard
      var maxCap = prof.isLowEnd ? 90 : (prof.isMidTier ? 160 : 260);
      var count = Math.min(maxCap, Math.max(4, Math.round(prof.targetFlakes * cfg.countMult)));
      return { level: clamped, count: count, speedMult: cfg.speedMult, label: cfg.label };
    }

    var flakes = [];
    var snowLevel = loadSavedLevel();
    var levelSpec = computeLevelSpec(snowLevel, profile);
    var activeCount = levelSpec.count;
    var speedMultiplier = levelSpec.speedMult;
    var allowCrystalRotation = !profile.isLowEnd && !reducedMotion;
    var halfRate = false;
    var frameSkipToggle = false;
    var rafId = null;
    var lastTs = 0;
    var elapsedMs = 0;
    var avgDelta = 16.6;
    var slowFrameStreak = 0;
    var lastStepDownTs = 0;
    var resizeTimer = null;
    var badgeHideTimerL = null;
    var badgeHideTimerR = null;

    function createFlake(spawnTopBias) {
      var roll = Math.random();
      var type = roll < 0.44 ? 0 : (roll < 0.85 ? 1 : 2); // 0=dot, 1=orb, 2=crystal
      var size;
      var speedY;
      var alpha;

      if (type === 0) {
        size = 3.2 + Math.random() * 2.4;
        speedY = 20 + Math.random() * 18;
        alpha = 0.28 + Math.random() * 0.22;
      } else if (type === 1) {
        size = 6.2 + Math.random() * 5.2;
        speedY = 30 + Math.random() * 24;
        alpha = 0.45 + Math.random() * 0.34;
      } else {
        size = 11.5 + Math.random() * 7.5;
        speedY = 36 + Math.random() * 26;
        alpha = 0.56 + Math.random() * 0.34;
      }

      var yPos;
      if (spawnTopBias === 'top') {
        yPos = -18 - Math.random() * (vh * 0.22);
      } else if (spawnTopBias) {
        yPos = Math.random() * vh;
      } else {
        yPos = -16 - Math.random() * 30;
      }

      return {
        type: type,
        x: Math.random() * vw,
        y: yPos,
        size: size,
        speedY: speedY,
        driftX: (Math.random() - 0.5) * 10,
        swayAmp: 6 + Math.random() * 14,
        swayFreq: 0.0007 + Math.random() * 0.0009,
        phase: Math.random() * Math.PI * 2,
        alpha: alpha,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.9
      };
    }

    function populateFlakes(count, spawnMode) {
      while (flakes.length < count) {
        flakes.push(createFlake(spawnMode === 'top' ? 'top' : true));
      }
      if (flakes.length > count) {
        flakes.length = count;
      }
    }

    function sizeCanvas() {
      vw = Math.max(320, window.innerWidth || document.documentElement.clientWidth || 360);
      vh = Math.max(320, window.innerHeight || document.documentElement.clientHeight || 640);
      var nextDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      if (Math.abs(nextDpr - currentDpr) > 0.05) {
        currentDpr = nextDpr;
        sprites = createSpriteAtlas(currentDpr);
      }
      canvas.width = Math.floor(vw * currentDpr);
      canvas.height = Math.floor(vh * currentDpr);
      ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
    }

    function drawFrame() {
      ctx.clearRect(0, 0, vw, vh);
      var count = Math.min(activeCount, flakes.length);

      for (var i = 0; i < count; i++) {
        var f = flakes[i];
        var sprite = f.type === 0 ? sprites.dot : (f.type === 1 ? sprites.orb : sprites.crystal);
        ctx.globalAlpha = f.alpha;

        if (f.type === 2 && allowCrystalRotation) {
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.rot);
          ctx.drawImage(sprite, -f.size * 0.5, -f.size * 0.5, f.size, f.size);
          ctx.restore();
        } else {
          ctx.drawImage(sprite, f.x - f.size * 0.5, f.y - f.size * 0.5, f.size, f.size);
        }
      }
      ctx.globalAlpha = 1;
    }

    function updatePhysics(dtMs) {
      var dtSec = dtMs * 0.001;
      elapsedMs += dtMs;
      var wind = Math.sin(elapsedMs * 0.00038) * 14 + Math.cos(elapsedMs * 0.00017) * 6;
      var count = Math.min(activeCount, flakes.length);
      var spd = speedMultiplier;

      for (var i = 0; i < count; i++) {
        var f = flakes[i];
        f.y += f.speedY * spd * dtSec;
        var sway = Math.sin(elapsedMs * f.swayFreq + f.phase) * f.swayAmp;
        f.x += (wind + f.driftX + sway) * dtSec;
        if (f.type === 2 && allowCrystalRotation) {
          f.rot += f.rotSpeed * dtSec;
        }

        if (f.y > vh + 18) {
          f.y = -18;
          f.x = Math.random() * vw;
        }
        if (f.x < -22) {
          f.x = vw + 20;
        } else if (f.x > vw + 22) {
          f.x = -20;
        }
      }
    }

    function isIntroBlocking() {
      var overlay = document.getElementById('nexshotFusionOverlay');
      if (!overlay) return false;
      if (overlay.classList.contains('fusion-completed')) return false;
      return overlay.style.display !== 'none';
    }

    function stopLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTs = 0;
    }

    function tick(now) {
      rafId = null;
      if (document.hidden || reducedMotion || isIntroBlocking() || activeCount <= 0) {
        return;
      }

      if (!lastTs) {
        lastTs = now;
      }
      var rawDt = now - lastTs;
      lastTs = now;
      var dt = rawDt > 80 ? 80 : (rawDt < 1 ? 16.6 : rawDt);

      // Rolling frame time watchdog (~40 FPS threshold = 25ms)
      avgDelta = avgDelta * 0.88 + dt * 0.12;
      if (dt > FPS_THRESHOLD_MS && avgDelta > FPS_THRESHOLD_MS) {
        slowFrameStreak++;
        if (slowFrameStreak >= 16 && (now - lastStepDownTs) > 1500) {
          slowFrameStreak = 0;
          lastStepDownTs = now;
          allowCrystalRotation = false;
          if (activeCount > MIN_FLAKES) {
            activeCount = Math.max(MIN_FLAKES, Math.floor(activeCount * 0.72));
          } else if (!halfRate) {
            halfRate = true;
          }
        }
      } else if (avgDelta < 20 && slowFrameStreak > 0) {
        slowFrameStreak--;
      }

      updatePhysics(dt);

      if (halfRate) {
        frameSkipToggle = !frameSkipToggle;
        if (!frameSkipToggle) {
          drawFrame();
        }
      } else {
        drawFrame();
      }

      rafId = requestAnimationFrame(tick);
    }

    function startLoop() {
      if (reducedMotion || document.hidden || isIntroBlocking() || activeCount <= 0) {
        drawFrame();
        return;
      }
      if (rafId === null) {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    }

    function triggerSnowmanFeedback(btnEl, isIncrease, labelText) {
      if (!btnEl) return;
      var badge = btnEl.querySelector('.nex-snowman-badge');
      if (badge) {
        var iconClass = isIncrease ? 'fa-solid fa-plus' : 'fa-solid fa-minus';
        badge.innerHTML = '<i class="' + iconClass + '" aria-hidden="true"></i> <span>' + labelText + '</span>';
      }
      btnEl.classList.remove('is-clicked');
      void btnEl.offsetWidth;
      btnEl.classList.add('is-clicked', 'show-badge');

      var prevTimer = isIncrease ? badgeHideTimerL : badgeHideTimerR;
      if (prevTimer) clearTimeout(prevTimer);
      var timerId = setTimeout(function () {
        btnEl.classList.remove('show-badge', 'is-clicked');
      }, 1500);
      if (isIncrease) badgeHideTimerL = timerId;
      else badgeHideTimerR = timerId;
    }

    function applySnowLevel(nextLevel, direction) {
      var prevLevel = snowLevel;
      snowLevel = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, nextLevel));
      try {
        sessionStorage.setItem(SESSION_LEVEL_KEY, String(snowLevel));
      } catch (_) {}

      var spec = computeLevelSpec(snowLevel, profile);
      var prevCount = activeCount;
      activeCount = spec.count;
      speedMultiplier = spec.speedMult;

      if (activeCount > prevCount) {
        populateFlakes(activeCount, 'top');
      } else {
        populateFlakes(activeCount, false);
      }

      // If coming back up on an already-downscaled device, recover smoothly without exceeding spec
      if (activeCount <= 0) {
        stopLoop();
        drawFrame();
      } else if (reducedMotion || isIntroBlocking()) {
        drawFrame();
      } else {
        startLoop();
      }

      var incBtn = document.getElementById('nexSnowmanIncrease');
      var decBtn = document.getElementById('nexSnowmanDecrease');
      if (incBtn) {
        incBtn.setAttribute('aria-disabled', snowLevel >= MAX_LEVEL ? 'true' : 'false');
        incBtn.title = snowLevel >= MAX_LEVEL ? 'Max snowfall reached (' + spec.label + ')' : 'Click to increase snowfall (' + spec.label + ')';
      }
      if (decBtn) {
        decBtn.setAttribute('aria-disabled', snowLevel <= MIN_LEVEL ? 'true' : 'false');
        decBtn.title = snowLevel <= MIN_LEVEL ? 'Snowfall paused (' + spec.label + ')' : 'Click to decrease snowfall (' + spec.label + ')';
      }

      if (direction === 'up') {
        var upText = prevLevel >= MAX_LEVEL ? 'Max ' + spec.label : spec.label;
        triggerSnowmanFeedback(incBtn, true, upText);
      } else if (direction === 'down') {
        var downText = prevLevel <= MIN_LEVEL ? 'Min ' + spec.label : spec.label;
        triggerSnowmanFeedback(decBtn, false, downText);
      }
      return snowLevel;
    }

    sizeCanvas();
    populateFlakes(activeCount, true);
    drawFrame();

    var incSnowBtn = document.getElementById('nexSnowmanIncrease');
    var decSnowBtn = document.getElementById('nexSnowmanDecrease');
    if (incSnowBtn) {
      incSnowBtn.addEventListener('click', function (e) {
        e.preventDefault();
        applySnowLevel(snowLevel + 1, 'up');
      });
    }
    if (decSnowBtn) {
      decSnowBtn.addEventListener('click', function (e) {
        e.preventDefault();
        applySnowLevel(snowLevel - 1, 'down');
      });
    }

    _mounted = true;
    _stopLoopFn = stopLoop;
    window.NexChristmasSnow = {
      enabled: true,
      start: function () { startLoop(); return true; },
      stop: function () {
        stopLoop();
        window.NexChristmasSnow.enabled = false;
        var sc = document.getElementById(SCENE_ID);
        if (sc) sc.style.display = 'none';
      },
      increase: function () { return applySnowLevel(snowLevel + 1, 'up'); },
      decrease: function () { return applySnowLevel(snowLevel - 1, 'down'); },
      setLevel: function (lvl) { return applySnowLevel(Number(lvl) || 0, null); },
      getLevel: function () { return snowLevel; }
    };

    // Reveal scene cleanly on next frame
    requestAnimationFrame(function () {
      scene.classList.add('is-ready');
      startLoop();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    });

    window.addEventListener('resize', function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        sizeCanvas();
        profile = detectDeviceProfile(reducedMotion);
        var spec = computeLevelSpec(snowLevel, profile);
        if (spec.count < activeCount) {
          activeCount = spec.count;
          populateFlakes(activeCount, false);
        }
        for (var i = 0; i < flakes.length; i++) {
          if (flakes[i].x > vw) flakes[i].x = Math.random() * vw;
          if (flakes[i].y > vh) flakes[i].y = Math.random() * vh;
        }
        if (reducedMotion || isIntroBlocking() || activeCount <= 0) {
          drawFrame();
        }
      }, 180);
    }, { passive: true });

    function onMotionPrefChange(e) {
      reducedMotion = !!(e && e.matches);
      profile = detectDeviceProfile(reducedMotion);
      var spec = computeLevelSpec(snowLevel, profile);
      activeCount = spec.count;
      speedMultiplier = spec.speedMult;
      populateFlakes(activeCount, true);
      if (reducedMotion || activeCount <= 0) {
        stopLoop();
        allowCrystalRotation = false;
        drawFrame();
      } else {
        allowCrystalRotation = !profile.isLowEnd;
        startLoop();
      }
    }

    if (motionQuery) {
      if (typeof motionQuery.addEventListener === 'function') {
        motionQuery.addEventListener('change', onMotionPrefChange);
      } else if (typeof motionQuery.addListener === 'function') {
        motionQuery.addListener(onMotionPrefChange);
      }
    }

    // Pause snowfall while the full-screen 3D fusion intro is active on index.html
    var introOverlay = document.getElementById('nexshotFusionOverlay');
    if (introOverlay && typeof MutationObserver !== 'undefined') {
      var introObserver = new MutationObserver(function () {
        if (isIntroBlocking()) {
          stopLoop();
        } else {
          startLoop();
        }
      });
      introObserver.observe(introOverlay, {
        attributes: true,
        attributeFilter: ['style', 'class']
      });
    }
  }

  window.NexChristmasSnow = {
    enabled: false,
    start: function (forceByUser) {
      if (forceByUser) {
        try { localStorage.setItem(STORAGE_ENABLED_KEY, 'true'); } catch (_) {}
      }
      if (!forceByUser && !isSnowOptedIn()) return false;
      if (!_mounted) {
        mount();
      } else {
        var sc = document.getElementById(SCENE_ID);
        if (sc) sc.style.display = '';
        window.NexChristmasSnow.enabled = true;
      }
      return true;
    },
    stop: function () {
      if (typeof _stopLoopFn === 'function') _stopLoopFn();
      window.NexChristmasSnow.enabled = false;
      var sc = document.getElementById(SCENE_ID);
      if (sc) sc.style.display = 'none';
    },
    increase: function () { return 0; },
    decrease: function () { return 0; },
    setLevel: function () { return 0; },
    getLevel: function () { return 0; }
  };

  function bootIfOptedIn() {
    if (!isSnowOptedIn()) return;
    mount();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootIfOptedIn, { once: true });
  } else {
    bootIfOptedIn();
  }
})();
