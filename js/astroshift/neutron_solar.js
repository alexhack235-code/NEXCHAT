/**
 * AstroShift: Beyond Earth — Neutron Star Implosion, AI Warnings, Solar Harvesting & Energy Shield Loop
 * Exclusive Module: js/astroshift/neutron_solar.js
 * Attaches to window.AstroShift.hazard (Three.js r128 + browser APIs, classic script)
 */
(function (global) {
  'use strict';

  const AS = (global.AstroShift = global.AstroShift || {});
  AS.version = AS.version || '2.0.0';
  AS.assetsStatus = AS.assetsStatus || { total: 0, loaded: 0, failed: [], models: {} };
  AS.debug = AS.debug || {};
  AS._hooks = AS._hooks || { init: [], tick: [], onWarp: [] };
  AS._registerHook = AS._registerHook || function (phase, fn) {
    if (typeof fn === 'function' && AS._hooks[phase] && AS._hooks[phase].indexOf(fn) === -1) {
      AS._hooks[phase].push(fn);
    }
  };
  if (typeof AS.init !== 'function') {
    AS.init = function (ctx) { AS._hooks.init.slice().forEach(function (fn) { fn(ctx); }); };
  }
  if (typeof AS.tick !== 'function') {
    AS.tick = function (delta, now) { AS._hooks.tick.slice().forEach(function (fn) { fn(delta, now); }); };
  }
  if (typeof AS.onWarp !== 'function') {
    AS.onWarp = function (worldId, worldDef) { AS._hooks.onWarp.slice().forEach(function (fn) { fn(worldId, worldDef); }); };
  }

  // ============================================================
  // HAZARD & SHIELD STATE
  // ============================================================
  const hazardState = {
    ctx: null,
    initialized: false,
    phase: 'DORMANT',       // 'DORMANT' | 'WARNING' | 'CRITICAL' | 'DETONATING' | 'RESOLVED'
    outcome: null,          // null | 'SURVIVED' | 'DESTROYED'
    countdown: 0,
    detonationTimer: 0,
    cooldownTimer: 0,
    deepSpaceTimer: 0,
    klaxonTimer: 0,
    harvestedThisEncounter: false,
    isHarvesting: false,
    lastReason: null,
    lastTickStamp: -1,
    keyBound: false,
    uiBound: false,
    commsLog: [],

    // 3D FX objects
    fxGroup: null,
    neutronGroup: null,
    neutronCoreRef: null,
    shockwaveMesh: null,
    shockwaveMat: null,
    hexShieldMesh: null,
    hexShieldMat: null,
    solarBeamGroup: null,
    solarBeamOuter: null,
    solarBeamInner: null,
    breachFlashEl: null,
    audioCtx: null
  };

  // ============================================================
  // PROCEDURAL SHADER FALLBACKS (USED IF AS.shaders ABSENT)
  // ============================================================
  function buildFallbackHexShieldMat() {
    const THREE = global.THREE;
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uImpactTime: { value: -10 },
        uImpactPos: { value: new THREE.Vector3(0, 0, 1) },
        uOpacity: { value: 0.72 },
        uCharge: { value: 1.0 }
      },
      vertexShader: [
        'varying vec3 vNormalW;',
        'varying vec3 vViewDir;',
        'varying vec3 vLocalPos;',
        'void main() {',
        '  vLocalPos = position;',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  vNormalW = normalize(mat3(modelMatrix) * normal);',
        '  vViewDir = normalize(cameraPosition - wp.xyz);',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime;',
        'uniform float uImpactTime;',
        'uniform float uOpacity;',
        'uniform float uCharge;',
        'varying vec3 vNormalW;',
        'varying vec3 vViewDir;',
        'varying vec3 vLocalPos;',
        'void main() {',
        '  float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.2);',
        '  float grid = abs(sin(vLocalPos.x * 3.8 + uTime * 1.2) * sin(vLocalPos.y * 3.8) * sin(vLocalPos.z * 3.8));',
        '  float hexEdge = smoothstep(0.18, 0.02, grid);',
        '  float impactPulse = exp(-max(0.0, uTime - uImpactTime) * 3.0) * step(0.0, uTime - uImpactTime);',
        '  vec3 col = mix(vec3(0.0, 0.78, 1.0), vec3(0.75, 1.0, 1.0), clamp(fresnel + hexEdge * 0.6 + impactPulse, 0.0, 1.0));',
        '  float alpha = clamp((fresnel * 0.85 + hexEdge * 0.35 + impactPulse * 0.5) * uOpacity * (0.4 + 0.6 * uCharge), 0.05, 0.95);',
        '  gl_FragColor = vec4(col, alpha);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
  }

  function buildFallbackShockwaveMat() {
    const THREE = global.THREE;
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uColor: { value: new THREE.Color(0x00f2ff) }
      },
      vertexShader: [
        'varying vec3 vNormalW;',
        'varying vec3 vViewDir;',
        'void main() {',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  vNormalW = normalize(mat3(modelMatrix) * normal);',
        '  vViewDir = normalize(cameraPosition - wp.xyz);',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uProgress;',
        'uniform vec3 uColor;',
        'varying vec3 vNormalW;',
        'varying vec3 vViewDir;',
        'void main() {',
        '  float rim = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 1.8);',
        '  float fade = (1.0 - smoothstep(0.6, 1.0, uProgress));',
        '  gl_FragColor = vec4(mix(uColor, vec3(1.0), rim * 0.6), clamp((0.25 + rim * 0.9) * fade, 0.0, 0.95));',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
  }

  function buildProceduralNeutronStar() {
    const THREE = global.THREE;
    const g = new THREE.Group();
    g.name = 'Neutron_Star_Fallback';

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(24, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xb8f6ff })
    );
    core.name = 'Core_Sphere';
    g.add(core);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(46, 2.2, 10, 48), ringMat);
    ring1.name = 'Mag_Ring_01';
    ring1.rotation.x = Math.PI / 3;
    g.add(ring1);

    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(62, 1.6, 10, 48), ringMat);
    ring2.name = 'Mag_Ring_02';
    ring2.rotation.y = Math.PI / 3;
    g.add(ring2);

    let jetMat = null;
    if (AS.shaders && typeof AS.shaders.createNeutronJetMaterial === 'function') {
      try {
        jetMat = AS.shaders.createNeutronJetMaterial({ color: 0x00f2ff, coreColor: 0xffffff, intensity: 1.6, speed: 2.5 });
      } catch (e) {}
    }
    if (!jetMat) {
      jetMat = new THREE.MeshBasicMaterial({
        color: 0x33f6ff,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
    }

    const jetNorth = new THREE.Mesh(new THREE.ConeGeometry(22, 360, 20, 1, true), jetMat);
    jetNorth.name = 'Jet_North';
    jetNorth.position.y = 180;
    jetNorth.rotation.x = Math.PI;
    g.add(jetNorth);

    const jetSouth = new THREE.Mesh(new THREE.ConeGeometry(22, 360, 20, 1, true), jetMat);
    jetSouth.name = 'Jet_South';
    jetSouth.position.y = -180;
    g.add(jetSouth);

    return g;
  }

  // ============================================================
  // AUDIO & VOICE WARNINGS
  // ============================================================
  function getMasterVolFraction() {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    const vol = (gs && gs.settings && typeof gs.settings.masterVolume === 'number')
      ? gs.settings.masterVolume
      : 65;
    return Math.max(0, Math.min(1, vol / 100));
  }

  function playKlaxon(isCritical) {
    const vol = getMasterVolFraction();
    if (vol <= 0.01) return;

    try {
      const ca = hazardState.ctx && hazardState.ctx.refs && hazardState.ctx.refs.cyberAudio;
      const audioCtx = (ca && ca.ctx) || hazardState.audioCtx ||
        (global.AudioContext || global.webkitAudioContext ? new (global.AudioContext || global.webkitAudioContext)() : null);
      if (!audioCtx) return;
      hazardState.audioCtx = audioCtx;
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = isCritical ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(isCritical ? 880 : 620, now);
      osc.frequency.exponentialRampToValueAtTime(isCritical ? 440 : 420, now + 0.28);
      gain.gain.setValueAtTime(0.14 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.32);
    } catch (e) {}
  }

  function speakWarning(text) {
    if (getMasterVolFraction() <= 0.01) return;
    if (typeof global.speechSynthesis === 'undefined' || typeof global.SpeechSynthesisUtterance === 'undefined') return;
    try {
      global.speechSynthesis.cancel();
      const utter = new global.SpeechSynthesisUtterance(text);
      utter.rate = 1.08;
      utter.pitch = 0.92;
      utter.volume = Math.min(1, getMasterVolFraction());
      global.speechSynthesis.speak(utter);
    } catch (e) {}
  }

  // ============================================================
  // DOM & HUD SYNCHRONIZATION
  // ============================================================
  function syncShieldUI() {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    if (!gs) return;
    const val = Math.max(0, Math.min(100, gs.shield || 0));
    gs.shield = val;

    const fill = document.getElementById('fill-shield');
    const lbl = document.getElementById('label-shield');
    if (fill) fill.style.width = val.toFixed(1) + '%';
    if (lbl) {
      lbl.textContent = Math.round(val) + '%' + (gs.shieldActive ? ' [ACTIVE]' : '');
    }

    const shieldBtn = document.getElementById('btn-activate-shield');
    if (shieldBtn) {
      shieldBtn.classList.toggle('active', !!gs.shieldActive);
      shieldBtn.innerHTML = gs.shieldActive
        ? '<i class="fa-solid fa-shield-halved"></i> [G] SHIELD: ON'
        : '<i class="fa-solid fa-shield-halved"></i> [G] SHIELD: OFF';
    }

    const harvestBtn = document.getElementById('btn-harvest-solar');
    if (harvestBtn) {
      harvestBtn.classList.toggle('active', !!hazardState.isHarvesting);
      harvestBtn.innerHTML = hazardState.isHarvesting
        ? '<i class="fa-solid fa-sun fa-spin"></i> [H] HARVESTING SOLAR'
        : '<i class="fa-solid fa-sun"></i> [H] HARVEST SOLAR';
    }
  }

  function syncHealthUI() {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    if (!gs) return;
    const val = Math.max(0, Math.min(100, gs.health || 0));
    gs.health = val;
    const fill = document.getElementById('fill-health');
    const lbl = document.getElementById('label-health');
    if (fill) fill.style.width = val.toFixed(1) + '%';
    if (lbl) lbl.textContent = Math.round(val) + '%';
  }

  function pushComms(level, text) {
    const entry = {
      time: new Date().toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' }),
      level: level || 'AI',
      text
    };
    hazardState.commsLog.unshift(entry);
    if (hazardState.commsLog.length > 6) hazardState.commsLog.length = 6;

    const panel = document.getElementById('ai-comms-panel');
    if (!panel) return;
    const listEl = document.getElementById('ai-comms-log') || panel;
    const colorMap = {
      CRITICAL: '#ff3366',
      WARNING: '#ffb700',
      SOLAR: '#ffe066',
      SHIELD: '#00f2ff',
      TACTICAL: '#00ff88',
      INFO: '#9cc2e6'
    };
    listEl.innerHTML = hazardState.commsLog.map((item) => {
      const c = colorMap[item.level] || '#00f2ff';
      return '<div class="ai-comms-line" style="font-size:11px; line-height:1.35; margin-bottom:4px; color:#d8ecff;">' +
        '<span style="color:' + c + '; font-weight:800;">[' + item.level + ' ' + item.time + ']</span> ' +
        item.text + '</div>';
    }).join('');
  }

  function updateHazardHUD() {
    const banner = document.getElementById('ai-warning-banner');
    const titleEl = document.getElementById('ai-warning-title');
    const textEl = document.getElementById('ai-warning-text');
    const badge = document.getElementById('neutron-timer-badge');
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    const shieldVal = gs ? Math.round(gs.shield) : 0;
    const ready = !!(gs && gs.shieldActive && gs.shield >= 35);

    if (badge) {
      badge.dataset.phase = hazardState.phase;
      if (hazardState.phase === 'DORMANT') {
        badge.textContent = 'PULSAR: DORMANT';
        badge.style.borderColor = 'rgba(0, 242, 255, 0.35)';
        badge.style.color = '#8fa3b8';
      } else if (hazardState.phase === 'WARNING' || hazardState.phase === 'CRITICAL') {
        badge.textContent = 'IMPLOSION T-' + Math.max(0, hazardState.countdown).toFixed(1) + 's';
        badge.style.borderColor = hazardState.phase === 'CRITICAL' ? '#ff2255' : '#ffb700';
        badge.style.color = hazardState.phase === 'CRITICAL' ? '#ff4477' : '#ffcc33';
      } else if (hazardState.phase === 'DETONATING') {
        badge.textContent = 'SHOCKWAVE IMPACT!';
        badge.style.borderColor = '#ff1144';
        badge.style.color = '#ffffff';
      } else {
        badge.textContent = hazardState.outcome === 'SURVIVED' ? 'SHOCKWAVE DEFLECTED' : 'HULL BREACHED';
        badge.style.borderColor = hazardState.outcome === 'SURVIVED' ? '#00ff88' : '#ff2255';
        badge.style.color = hazardState.outcome === 'SURVIVED' ? '#00ff88' : '#ff3366';
      }
    }

    if (banner) {
      const show = hazardState.phase === 'WARNING' || hazardState.phase === 'CRITICAL' || hazardState.phase === 'DETONATING';
      banner.classList.toggle('visible', show);
      banner.classList.toggle('critical', hazardState.phase === 'CRITICAL' || hazardState.phase === 'DETONATING');
      banner.style.display = show ? 'flex' : 'none';
      if (show) {
        if (titleEl) {
          titleEl.textContent = hazardState.phase === 'DETONATING'
            ? 'NEUTRON STAR IMPLOSION — RELATIVISTIC SHOCKWAVE IMPACT!'
            : 'AI ALERT: NEUTRON STAR IMPLOSION DETECTED (' + Math.max(0, hazardState.countdown).toFixed(1) + 's)';
        }
        if (textEl) {
          textEl.textContent = ready
            ? 'SHIELD CHARGED (' + shieldVal + '%) & ACTIVE — BRACE FOR SHOCKWAVE IMPACT!'
            : 'HARNESS ENERGY FROM THE SUN [H] TO CHARGE SHIELD >= 35% (' + shieldVal + '%) AND ACTIVATE SHIP SHIELD [G]!';
        }
      }
    }
  }

  function bindControls() {
    if (hazardState.uiBound) return;
    hazardState.uiBound = true;

    const bind = (id, fn) => {
      const el = document.getElementById(id);
      if (el && !el._hazardBound) {
        el._hazardBound = true;
        el.addEventListener('click', fn);
      }
    };

    bind('btn-harvest-solar', toggleHarvest);
    bind('btn-activate-shield', toggleShield);
    bind('btn-phoenix-recover', recoverFromDestruction);
    bind('btn-accept-collapse', () => {
      const overlay = document.getElementById('ship-destroyed-overlay');
      if (overlay) {
        overlay.classList.remove('visible');
        overlay.style.display = 'none';
      }
      if (AS.story && typeof AS.story.triggerAbyssalEnding === 'function') {
        AS.story.triggerAbyssalEnding();
      }
    });
  }

  // ============================================================
  // CORE ACTIONS (TRIGGER, HARVEST, SHIELD, IMPACT, RECOVERY)
  // ============================================================
  function triggerImplosion(opts) {
    const cfg = opts || {};
    const warnSec = typeof cfg.warningSeconds === 'number' ? Math.max(1.5, cfg.warningSeconds) : 25;
    const gs = hazardState.ctx && hazardState.ctx.gameState;

    hazardState.phase = warnSec <= 8 ? 'CRITICAL' : 'WARNING';
    hazardState.outcome = null;
    hazardState.countdown = warnSec;
    hazardState.detonationTimer = 2.5;
    hazardState.klaxonTimer = 0;
    hazardState.harvestedThisEncounter = false;
    hazardState.lastReason = cfg.reason || 'MANUAL';

    // R2 Contract: EMP pulse drains unharvested excess shield to <= 25% so active solar harvesting is required
    if (gs && gs.shield > 25) {
      gs.shield = 25;
    }
    syncShieldUI();

    if (hazardState.neutronGroup) {
      hazardState.neutronGroup.visible = true;
    }
    if (hazardState.shockwaveMesh) {
      hazardState.shockwaveMesh.visible = false;
      hazardState.shockwaveMesh.scale.setScalar(1);
    }

    const msg = 'WARNING: Neutron Star Implosion imminent! Harness energy from the Sun [H] and activate ship shields [G] to survive impact.';
    pushComms('WARNING', msg);
    playKlaxon(warnSec <= 8);
    speakWarning('Warning! Neutron star implosion detected. Harness solar energy from the sun and activate shields.');
    updateHazardHUD();
  }

  function triggerTakeoverInstability(worldId) {
    if (hazardState.phase !== 'DORMANT' && hazardState.phase !== 'RESOLVED') return;
    pushComms('WARNING', 'Planetary defense overload in ' + (worldId || 'sector').toUpperCase() + ' destabilized the Neutron Star!');
    triggerImplosion({ warningSeconds: 22, reason: 'TAKEOVER', worldId });
  }

  function setShield(val) {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    if (!gs) return 0;
    gs.shield = Math.max(0, Math.min(100, Number(val) || 0));
    if (gs.shield <= 0) gs.shieldActive = false;
    syncShieldUI();
    updateHazardHUD();
    return gs.shield;
  }

  function toggleShield() {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    if (!gs) return false;
    if (!gs.shieldActive && (gs.shield || 0) <= 5) {
      pushComms('SHIELD', 'Shield capacitor depleted (<= 5%). Harness solar energy from the Sun [H] first!');
      syncShieldUI();
      return false;
    }
    gs.shieldActive = !gs.shieldActive;
    pushComms('SHIELD', gs.shieldActive ? 'Hexagonal Energy Shield Dome ENGAGED.' : 'Energy Shield Dome STANDBY.');
    syncShieldUI();
    updateHazardHUD();
    return gs.shieldActive;
  }

  function getActiveVesselWorldPos() {
    const ctx = hazardState.ctx;
    if (!ctx) return null;
    const gs = ctx.gameState;
    if (gs && gs.flightMode === 'starship') {
      if (AS.flight && typeof AS.flight.getShipPosition === 'function') {
        const sp = AS.flight.getShipPosition();
        if (sp) return sp.clone();
      }
      if (ctx.refs && ctx.refs.rocketStack) {
        return ctx.refs.rocketStack.position.clone().add(new ctx.THREE.Vector3(0, 45, 0));
      }
    }
    if (gs && gs.inVehicle && ctx.refs && ctx.refs.roverGroup) {
      return ctx.refs.roverGroup.position.clone().add(new ctx.THREE.Vector3(0, 1.5, 0));
    }
    if (ctx.player && ctx.player.pos) {
      return ctx.player.pos.clone().add(new ctx.THREE.Vector3(0, 1.2, 0));
    }
    return null;
  }

  function findSolarBeamSource() {
    const ctx = hazardState.ctx;
    if (!ctx || !ctx.gameState) return { inRange: true, pos: null, label: 'SUN' };
    if (ctx.gameState.isUnderground) {
      return { inRange: false, pos: null, hint: 'EXIT SUBWAY FOR SOLAR LOS [F]' };
    }
    const wid = ctx.gameState.currentWorld || 'earth';
    const pPos = getActiveVesselWorldPos();
    const relayPos = AS.systems && typeof AS.systems.getSolarRelayWorldPos === 'function'
      ? AS.systems.getSolarRelayWorldPos(wid)
      : null;
    const sunPos = AS.systems && typeof AS.systems.getSolarTargetWorldPos === 'function'
      ? AS.systems.getSolarTargetWorldPos(wid)
      : null;

    if (pPos && relayPos && pPos.distanceTo(relayPos) <= 450) {
      return { inRange: true, pos: relayPos, label: 'SOLAR RELAY' };
    }
    if (sunPos) {
      return { inRange: true, pos: sunPos, label: 'SYSTEM SUN' };
    }
    return { inRange: true, pos: relayPos, label: 'SOLAR COLLECTOR' };
  }

  function harvestTick(amount) {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    if (!gs) return 0;
    const wid = gs.currentWorld || 'earth';
    const wDef = AS.systems && typeof AS.systems.getWorldDef === 'function' ? AS.systems.getWorldDef(wid) : null;
    const yieldMult = wDef && wDef.solarYield ? wDef.solarYield : 1.0;
    const cmeMult = AS.events && typeof AS.events.getSolarMultiplier === 'function' ? AS.events.getSolarMultiplier() : 1.0;
    const gain = (typeof amount === 'number' ? amount : 24) * yieldMult * cmeMult;

    gs.solarEnergy = Math.min(100, (gs.solarEnergy || 0) + gain);
    gs.shield = Math.min(100, (gs.shield || 0) + gain);
    hazardState.harvestedThisEncounter = true;

    syncShieldUI();
    updateHazardHUD();
    return gs.shield;
  }

  function startHarvest() {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    if (!gs) return false;
    const src = findSolarBeamSource();
    if (!src.inRange) {
      const hintEl = document.getElementById('solar-range-hint');
      if (hintEl) hintEl.textContent = src.hint || 'APPROACH SUN OR SOLAR RELAY';
      pushComms('SOLAR', src.hint || 'Approach Sun or Solar Relay for line-of-sight.');
      return false;
    }
    hazardState.isHarvesting = true;
    gs.isHarvestingSolar = true;
    pushComms('SOLAR', 'Solar Collector Beam locked onto ' + src.label + '. Charging Shield...');
    syncShieldUI();
    return true;
  }

  function stopHarvest() {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    hazardState.isHarvesting = false;
    if (gs) gs.isHarvestingSolar = false;
    if (hazardState.solarBeamGroup) hazardState.solarBeamGroup.visible = false;
    syncShieldUI();
  }

  function toggleHarvest() {
    if (hazardState.isHarvesting) {
      stopHarvest();
      return false;
    }
    return startHarvest();
  }

  function resolveDetonationImpact() {
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    if (!gs) return;

    const survived = !!(gs.shieldActive && gs.shield >= 35);
    hazardState.phase = 'RESOLVED';
    hazardState.isHarvesting = false;
    gs.isHarvestingSolar = false;
    if (hazardState.solarBeamGroup) hazardState.solarBeamGroup.visible = false;

    if (survived) {
      hazardState.outcome = 'SURVIVED';
      gs.shield = Math.max(0, gs.shield - 35);
      if (gs.shield <= 0) gs.shieldActive = false;
      syncShieldUI();

      if (hazardState.hexShieldMat && hazardState.hexShieldMat.uniforms && hazardState.hexShieldMat.uniforms.uImpactTime) {
        hazardState.hexShieldMat.uniforms.uImpactTime.value = performance.now() * 0.001;
      }
      if (AS.flight && typeof AS.flight.addShake === 'function') {
        AS.flight.addShake(0.85);
      }

      pushComms('TACTICAL', 'NEUTRON SHOCKWAVE DEFLECTED — VESSEL INTACT!');
      speakWarning('Neutron shockwave deflected. Vessel intact.');

      if (AS.story && typeof AS.story.recordEvent === 'function') {
        AS.story.recordEvent('IMPLOSION_SURVIVED', { worldId: gs.currentWorld });
      }
      hazardState.cooldownTimer = 6.0;
    } else {
      hazardState.outcome = 'DESTROYED';
      gs.health = 0;
      gs.shieldActive = false;
      syncHealthUI();
      syncShieldUI();

      if (AS.flight && typeof AS.flight.addShake === 'function') {
        AS.flight.addShake(2.0);
      }

      pushComms('CRITICAL', 'HULL BREACHED BY NEUTRON IMPLOSION — EMERGENCY PHOENIX PROTOCOL AVAILABLE.');
      speakWarning('Critical hull breach. Ship destroyed by neutron implosion.');

      const overlay = document.getElementById('ship-destroyed-overlay');
      if (overlay) {
        if (global.document.exitPointerLock) {
          try { global.document.exitPointerLock(); } catch (e) {}
        }
        const reasonEl = document.getElementById('ship-destroyed-reason');
        if (reasonEl) {
          reasonEl.textContent = 'HULL BREACHED BY NEUTRON IMPLOSION — ' +
            (!gs.shieldActive ? 'Energy shield was NOT activated ([G]).' : 'Shield charge was below 35% threshold.');
        }
        overlay.classList.add('visible');
        overlay.style.display = 'flex';
      }

      if (AS.story && typeof AS.story.recordEvent === 'function') {
        AS.story.recordEvent('IMPLOSION_DESTROYED', { worldId: gs.currentWorld });
      }
    }

    updateHazardHUD();
  }

  function recoverFromDestruction(opts) {
    const ctx = hazardState.ctx;
    const gs = ctx && ctx.gameState;
    if (!ctx || !gs) return;

    const silent = !!(opts && opts.silent);

    gs.health = 100;
    gs.shield = 25;
    gs.shieldActive = false;
    gs.isHarvestingSolar = false;
    hazardState.isHarvesting = false;
    hazardState.phase = 'DORMANT';
    hazardState.outcome = null;
    hazardState.countdown = 0;
    hazardState.detonationTimer = 0;
    hazardState.cooldownTimer = 0;
    hazardState.deepSpaceTimer = 0;
    hazardState.klaxonTimer = 0;
    hazardState.harvestedThisEncounter = false;
    hazardState.lastReason = null;

    if (hazardState.shockwaveMesh) {
      hazardState.shockwaveMesh.visible = false;
      hazardState.shockwaveMesh.scale.setScalar(1);
    }
    if (hazardState.shockwaveMat && hazardState.shockwaveMat.uniforms && hazardState.shockwaveMat.uniforms.uProgress) {
      hazardState.shockwaveMat.uniforms.uProgress.value = 0;
    }
    if (hazardState.solarBeamGroup) hazardState.solarBeamGroup.visible = false;
    if (hazardState.hexShieldMesh) hazardState.hexShieldMesh.visible = false;

    if (AS.events && typeof AS.events.clearAll === 'function') {
      AS.events.clearAll();
    }

    const wid = gs.currentWorld || 'earth';
    const wDef = (ctx.WORLDS && ctx.WORLDS[wid]) || (AS.systems && AS.systems.getWorldDef(wid));
    if (hazardState.neutronGroup) {
      hazardState.neutronGroup.visible = !!(wDef && wDef.hasNeutronStar);
    }

    if (gs.flightMode === 'starship') {
      const isSpace = !!(wDef && wDef.isSpace);
      const safeAlt = isSpace ? 60 : 120;
      const safePos = new ctx.THREE.Vector3(0, safeAlt, isSpace ? 45 : 40);
      const safeQuat = new ctx.THREE.Quaternion();
      if (!isSpace) {
        safeQuat.setFromAxisAngle(new ctx.THREE.Vector3(1, 0, 0), Math.PI * 0.08);
      }

      if (AS.flight) {
        if (typeof AS.flight.resetCraftPose === 'function') {
          AS.flight.resetCraftPose(safePos, safeQuat);
        } else {
          if (AS.flight.shipPos) AS.flight.shipPos.copy(safePos);
          if (AS.flight.shipQuat) AS.flight.shipQuat.copy(safeQuat);
          if (AS.flight.shipVelocity) AS.flight.shipVelocity.set(0, 0, 0);
          if (AS.flight.angularVel) AS.flight.angularVel.set(0, 0, 0);
          if (typeof AS.flight._camPosInitialized !== 'undefined') AS.flight._camPosInitialized = false;
        }
        if (AS.flight.vanguardGroup) {
          AS.flight.vanguardGroup.position.copy(safePos);
          AS.flight.vanguardGroup.quaternion.copy(safeQuat);
        }
      }

      if (ctx.refs && ctx.refs.rocketStack) {
        const rs = ctx.refs.rocketStack;
        if (rs.parent && rs.parent !== ctx.scene && typeof rs.parent.worldToLocal === 'function') {
          rs.parent.updateMatrixWorld(true);
          rs.position.copy(rs.parent.worldToLocal(safePos.clone()));
        } else {
          rs.position.copy(safePos);
        }
      }
      if (gs.starship) {
        gs.starship.altitude = safeAlt;
        gs.starship.velY = 0;
        gs.starship.velHoriz = 0;
        gs.starship.speed = 0;
      }
    } else if (ctx.player && ctx.player.pos && wDef && wDef.spawnPos) {
      ctx.player.pos.copy(wDef.spawnPos);
      if (ctx.player.vel) ctx.player.vel.set(0, 0, 0);
    }

    const overlay = document.getElementById('ship-destroyed-overlay');
    if (overlay) {
      overlay.classList.remove('visible');
      overlay.style.display = 'none';
    }

    syncHealthUI();
    syncShieldUI();
    updateHazardHUD();

    if (!silent) {
      pushComms('INFO', 'Emergency Phoenix Recovery complete. Hull restored to 100%, Shield at 25%.');
      if (AS.story && typeof AS.story.recordEvent === 'function') {
        AS.story.recordEvent('PHOENIX_RECOVERY', { worldId: wid });
      }
    }
  }

  // ============================================================
  // LIFECYCLE HOOKS
  // ============================================================
  function init(ctx) {
    if (!ctx || !ctx.THREE || !ctx.scene || !ctx.gameState) return;
    if (hazardState.ctx === ctx && hazardState.initialized) return;
    hazardState.ctx = ctx;
    hazardState.initialized = true;

    const THREE = ctx.THREE;
    const gs = ctx.gameState;

    // R2 Contract: initialize shield to 20% (below 35% threshold)
    gs.shield = 20;
    gs.shieldActive = false;
    gs.solarEnergy = 20;
    gs.isHarvestingSolar = false;

    if (!hazardState.fxGroup) {
      hazardState.fxGroup = new THREE.Group();
      hazardState.fxGroup.name = 'AstroShift_NeutronSolarFX';
      ctx.scene.add(hazardState.fxGroup);

      // 1. Neutron Star Core + Jets
      hazardState.neutronGroup = buildProceduralNeutronStar();
      hazardState.neutronGroup.position.set(-560, 440, -920);
      hazardState.neutronGroup.visible = false;
      hazardState.fxGroup.add(hazardState.neutronGroup);

      if (AS.assets && typeof AS.assets.loadModel === 'function') {
        try {
          AS.assets.loadModel('neutron_star_core', (loadedNS) => {
            if (!loadedNS) return;
            loadedNS.position.copy(hazardState.neutronGroup.position);
            loadedNS.scale.setScalar(2.6);
            loadedNS.visible = hazardState.neutronGroup.visible;
            hazardState.fxGroup.remove(hazardState.neutronGroup);
            hazardState.fxGroup.add(loadedNS);
            hazardState.neutronGroup = loadedNS;
          });
        } catch (e) {}
      }

      // 2. Relativistic Implosion Shockwave Sphere
      if (AS.shaders && typeof AS.shaders.createShockwaveMaterial === 'function') {
        try {
          hazardState.shockwaveMat = AS.shaders.createShockwaveMaterial({
            color: 0x00f2ff,
            coreColor: 0xffffff,
            intensity: 1.8,
            progress: 0
          });
        } catch (e) {}
      }
      if (!hazardState.shockwaveMat) hazardState.shockwaveMat = buildFallbackShockwaveMat();
      hazardState.shockwaveMesh = new THREE.Mesh(
        new THREE.SphereGeometry(28, 36, 24),
        hazardState.shockwaveMat
      );
      hazardState.shockwaveMesh.visible = false;
      hazardState.fxGroup.add(hazardState.shockwaveMesh);

      // 3. Hexagonal Cyan Energy Shield Dome
      if (AS.shaders && typeof AS.shaders.createHexShieldMaterial === 'function') {
        try {
          hazardState.hexShieldMat = AS.shaders.createHexShieldMaterial({
            color: 0x00f2ff,
            edgeColor: 0x99ffff,
            opacity: 0.78,
            charge: 1.0
          });
        } catch (e) {}
      }
      if (!hazardState.hexShieldMat) hazardState.hexShieldMat = buildFallbackHexShieldMat();
      hazardState.hexShieldMesh = new THREE.Mesh(
        new THREE.SphereGeometry(1, 32, 24),
        hazardState.hexShieldMat
      );
      hazardState.hexShieldMesh.visible = false;
      hazardState.fxGroup.add(hazardState.hexShieldMesh);

      // 4. Solar Collector Tether Beam
      hazardState.solarBeamGroup = new THREE.Group();
      const beamGeo = new THREE.CylinderGeometry(0.45, 0.9, 1, 12, 1, true);
      beamGeo.translate(0, 0.5, 0);
      beamGeo.rotateX(Math.PI / 2);
      hazardState.solarBeamOuter = new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffaa00,
          transparent: true,
          opacity: 0.48,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide
        })
      );
      const innerGeo = new THREE.CylinderGeometry(0.18, 0.35, 1, 8, 1, true);
      innerGeo.translate(0, 0.5, 0);
      innerGeo.rotateX(Math.PI / 2);
      hazardState.solarBeamInner = new THREE.Mesh(
        innerGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffffcc,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending
        })
      );
      hazardState.solarBeamGroup.add(hazardState.solarBeamOuter);
      hazardState.solarBeamGroup.add(hazardState.solarBeamInner);
      hazardState.solarBeamGroup.visible = false;
      hazardState.fxGroup.add(hazardState.solarBeamGroup);
    }

    if (!hazardState.keyBound) {
      hazardState.keyBound = true;
      global.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
        if (e.code === 'KeyH' && !e.repeat) toggleHarvest();
        if (e.code === 'KeyG' && !e.repeat) toggleShield();
      });
    }

    bindControls();
    syncShieldUI();
    syncHealthUI();
    updateHazardHUD();
    pushComms('INFO', 'Aegis AI Online. Shield Reserve at 20%. Press [H] near Sun/Relay to harvest solar energy, [G] to activate shield.');
  }

  function onWarp(worldId, worldDef) {
    if (!hazardState.initialized) return;
    const def = worldDef || (AS.systems && AS.systems.getWorldDef(worldId));
    const gs = hazardState.ctx && hazardState.ctx.gameState;
    hazardState.deepSpaceTimer = 0;

    if (
      hazardState.phase === 'WARNING' ||
      hazardState.phase === 'CRITICAL' ||
      hazardState.phase === 'DETONATING' ||
      hazardState.phase === 'RESOLVED'
    ) {
      hazardState.phase = 'DORMANT';
      hazardState.outcome = null;
      hazardState.countdown = 0;
      hazardState.detonationTimer = 0;
      hazardState.cooldownTimer = 0;
      hazardState.klaxonTimer = 0;
      hazardState.harvestedThisEncounter = false;
      hazardState.lastReason = null;
      hazardState.isHarvesting = false;
      if (gs) gs.isHarvestingSolar = false;
      if (hazardState.solarBeamGroup) hazardState.solarBeamGroup.visible = false;
      if (hazardState.shockwaveMesh) {
        hazardState.shockwaveMesh.visible = false;
        hazardState.shockwaveMesh.scale.setScalar(1);
      }
      if (hazardState.shockwaveMat && hazardState.shockwaveMat.uniforms && hazardState.shockwaveMat.uniforms.uProgress) {
        hazardState.shockwaveMat.uniforms.uProgress.value = 0;
      }
    }

    if (hazardState.neutronGroup) {
      hazardState.neutronGroup.visible = !!(def && def.hasNeutronStar);
    }
    updateHazardHUD();
    syncShieldUI();
  }

  function tick(delta, now) {
    if (!hazardState.initialized || !hazardState.ctx || !hazardState.ctx.gameState) return;
    if (now !== undefined && hazardState.lastTickStamp === now) return;
    hazardState.lastTickStamp = now;

    const dt = Math.min(delta || 0.016, 0.05);
    const t = (now || performance.now()) * 0.001;
    const gs = hazardState.ctx.gameState;
    const wid = gs.currentWorld || 'earth';
    const wDef = AS.systems && typeof AS.systems.getWorldDef === 'function' ? AS.systems.getWorldDef(wid) : null;

    // 1. Rotate Neutron Star & magnetic rings
    if (hazardState.neutronGroup && hazardState.neutronGroup.visible) {
      const spinSpeed = hazardState.phase === 'CRITICAL' ? 4.2 : (hazardState.phase === 'DETONATING' ? 8.5 : 1.1);
      hazardState.neutronGroup.rotation.y += dt * spinSpeed;
      const r1 = hazardState.neutronGroup.getObjectByName('Mag_Ring_01');
      const r2 = hazardState.neutronGroup.getObjectByName('Mag_Ring_02');
      if (r1) r1.rotation.z += dt * spinSpeed * 1.3;
      if (r2) r2.rotation.x -= dt * spinSpeed * 1.1;
    }

    // 2. Solar Energy Harvesting Loop
    const vesselPos = getActiveVesselWorldPos();
    if (hazardState.isHarvesting) {
      const src = findSolarBeamSource();
      if (!src.inRange || !src.pos || !vesselPos) {
        if (hazardState.solarBeamGroup) hazardState.solarBeamGroup.visible = false;
      } else {
        harvestTick(24 * dt);
        if (hazardState.solarBeamGroup) {
          hazardState.solarBeamGroup.visible = true;
          hazardState.solarBeamGroup.position.copy(vesselPos);
          hazardState.solarBeamGroup.lookAt(src.pos);
          const dist = Math.max(4, vesselPos.distanceTo(src.pos));
          const pulse = 1.0 + Math.sin(t * 14.0) * 0.22;
          hazardState.solarBeamGroup.scale.set(pulse, pulse, dist);
        }
      }
    } else if (hazardState.solarBeamGroup) {
      hazardState.solarBeamGroup.visible = false;
    }

    // 3. Hex Energy Shield Dome Tracking & Passive Consumption (frozen during DETONATING impact window)
    if (gs.shieldActive && gs.shield > 0 && hazardState.phase !== 'DETONATING') {
      gs.shield = Math.max(0, gs.shield - 1.2 * dt);
      if (gs.shield <= 0) {
        gs.shieldActive = false;
        pushComms('SHIELD', 'Energy Shield depleted! Harness solar energy [H] to recharge.');
      }
      syncShieldUI();
    }

    if (hazardState.hexShieldMesh && vesselPos) {
      hazardState.hexShieldMesh.visible = !!gs.shieldActive;
      if (gs.shieldActive) {
        hazardState.hexShieldMesh.position.copy(vesselPos);
        const radius = gs.flightMode === 'starship' ? 28 : (gs.inVehicle ? 4.5 : 2.2);
        hazardState.hexShieldMesh.scale.setScalar(radius);
        if (hazardState.hexShieldMat && hazardState.hexShieldMat.uniforms) {
          if (hazardState.hexShieldMat.uniforms.uTime) hazardState.hexShieldMat.uniforms.uTime.value = t;
          if (hazardState.hexShieldMat.uniforms.uCharge) hazardState.hexShieldMat.uniforms.uCharge.value = Math.max(0.1, (gs.shield || 0) / 100);
        }
      }
    }

    // 4. Neutron Star Implosion State Machine
    if (hazardState.phase === 'DORMANT') {
      if ((wDef && (wDef.contested || wDef.isSpace)) && gs.health > 0) {
        hazardState.deepSpaceTimer += dt;
        if (hazardState.deepSpaceTimer >= 35.0) {
          hazardState.deepSpaceTimer = 0;
          triggerImplosion({ warningSeconds: 25, reason: 'AMBIENT', worldId: wid });
        }
      }
    } else if (hazardState.phase === 'WARNING' || hazardState.phase === 'CRITICAL') {
      hazardState.countdown -= dt;
      if (hazardState.countdown <= 8.0 && hazardState.phase === 'WARNING') {
        hazardState.phase = 'CRITICAL';
        pushComms('CRITICAL', 'CRITICAL: Implosion in < 8s! Charge Shield >= 35% [H] and Activate Shield [G] NOW!');
      }
      hazardState.klaxonTimer += dt;
      const klaxonInterval = hazardState.phase === 'CRITICAL' ? 1.1 : 3.2;
      if (hazardState.klaxonTimer >= klaxonInterval) {
        hazardState.klaxonTimer = 0;
        playKlaxon(hazardState.phase === 'CRITICAL');
      }
      if (hazardState.countdown <= 0) {
        hazardState.countdown = 0;
        hazardState.phase = 'DETONATING';
        hazardState.detonationTimer = 2.5;
        if (hazardState.shockwaveMesh && hazardState.neutronGroup) {
          hazardState.shockwaveMesh.visible = true;
          hazardState.shockwaveMesh.position.copy(hazardState.neutronGroup.position);
          hazardState.shockwaveMesh.scale.setScalar(1);
        }
        playKlaxon(true);
      }
      updateHazardHUD();
    } else if (hazardState.phase === 'DETONATING') {
      hazardState.detonationTimer -= dt;
      const prog = Math.max(0, Math.min(1, 1 - hazardState.detonationTimer / 2.5));
      if (hazardState.shockwaveMesh) {
        hazardState.shockwaveMesh.scale.setScalar(1 + prog * 95);
        if (hazardState.shockwaveMat && hazardState.shockwaveMat.uniforms && hazardState.shockwaveMat.uniforms.uProgress) {
          hazardState.shockwaveMat.uniforms.uProgress.value = prog;
        }
      }
      if (hazardState.detonationTimer <= 0) {
        if (hazardState.shockwaveMesh) hazardState.shockwaveMesh.visible = false;
        resolveDetonationImpact();
      } else {
        updateHazardHUD();
      }
    } else if (hazardState.phase === 'RESOLVED') {
      if (hazardState.outcome === 'SURVIVED' && hazardState.cooldownTimer > 0) {
        hazardState.cooldownTimer -= dt;
        if (hazardState.cooldownTimer <= 0) {
          hazardState.phase = 'DORMANT';
          hazardState.outcome = null;
          if (hazardState.neutronGroup && !(wDef && wDef.hasNeutronStar)) {
            hazardState.neutronGroup.visible = false;
          }
          updateHazardHUD();
        }
      }
    }
  }

  const hazardAPI = {
    init,
    tick,
    onWarp,
    triggerImplosion,
    triggerTakeoverInstability,
    startHarvest,
    stopHarvest,
    toggleHarvest,
    harvestTick,
    toggleShield,
    setShield,
    recoverFromDestruction,
    pushComms,
    getState() {
      const gs = hazardState.ctx && hazardState.ctx.gameState;
      return {
        phase: hazardState.phase,
        outcome: hazardState.outcome,
        countdown: hazardState.countdown,
        isHarvesting: hazardState.isHarvesting,
        shield: gs ? gs.shield : 20,
        shieldActive: gs ? !!gs.shieldActive : false,
        solarEnergy: gs ? gs.solarEnergy : 20,
        health: gs ? gs.health : 100
      };
    }
  };

  AS.hazard = hazardAPI;
  Object.assign(AS.debug, {
    triggerImplosion,
    setShield,
    harvestTick
  });

  AS._registerHook('init', init);
  AS._registerHook('tick', tick);
  AS._registerHook('onWarp', onWarp);
})(typeof window !== 'undefined' ? window : globalThis);
