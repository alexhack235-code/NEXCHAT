/**
 * AstroShift: Beyond Earth — Dynamic Real-Life Inspired Space Disasters & Events
 * Exclusive Module: js/astroshift/space_events.js
 * Attaches to window.AstroShift.events (Three.js r128 + browser APIs, classic script)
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
  // SPACE EVENT & DISASTER CATALOG (SPEC §4.6)
  // ============================================================
  const EVENT_CATALOG = {
    METEOROID_SHOWER: {
      type: 'METEOROID_SHOWER',
      title: 'HYPERVELOCITY METEOROID STORM',
      commsLevel: 'WARNING',
      duration: 18,
      description: 'Leonid-class hypervelocity meteoroids crossing flight corridor. Engage Shield [G] or shoot rocks down!'
    },
    SPACE_PIRATES: {
      type: 'SPACE_PIRATES',
      title: 'CORSAIR RAIDER AMBUSH',
      commsLevel: 'CRITICAL',
      duration: 32,
      description: 'Hostile Space Pirate interceptors dropped out of warp! Neutralize raiders for NEX bounty.'
    },
    SOLAR_CME: {
      type: 'SOLAR_CME',
      title: 'CARRINGTON CORONAL MASS EJECTION',
      commsLevel: 'SOLAR',
      duration: 20,
      description: 'Carrington-class Solar Storm! [H] Solar Harvesting DOUBLED (2.0x); activate Shield [G] against EMP drain.'
    },
    KESSLER_DEBRIS: {
      type: 'KESSLER_DEBRIS',
      title: 'KESSLER SYNDROME DEBRIS CASCADE',
      commsLevel: 'WARNING',
      duration: 20,
      description: 'Orbital satellite cascade spinning through lanes! Activate Shield [G] or blast wreckage clear.'
    },
    MAGNETAR_FLARE: {
      type: 'MAGNETAR_FLARE',
      title: 'MAGNETAR GAMMA-RAY FLARE',
      commsLevel: 'CRITICAL',
      duration: 15,
      description: 'SGR 1806-20 Magnetar starquake burst! Tactical radar jammed unless Shield [G] is active.'
    },
    GRAVITY_ANOMALY: {
      type: 'GRAVITY_ANOMALY',
      title: 'GRAVITATIONAL SHEAR EDDY',
      commsLevel: 'WARNING',
      duration: 16,
      description: 'Localized tidal gravity well pulling vessel! Engage [Shift] afterburner / 6-DOF thrust to break free.'
    }
  };

  const EVENT_TYPES = Object.keys(EVENT_CATALOG);

  const evState = {
    ctx: null,
    initialized: false,
    rootGroup: null,
    activeEvents: [],
    autoEnabled: true,
    autoTimer: 18,
    autoIndex: 0,
    seq: 0,
    lastTickStamp: -1,
    keysDown: {},
    keyBound: false,
    pirateBoltGeo: null,
    pirateBoltMat: null,
    boltPool: []
  };

  function getActiveAnchorPos() {
    const ctx = evState.ctx;
    if (!ctx) return null;
    const gs = ctx.gameState;
    if (gs && gs.flightMode === 'starship') {
      if (AS.flight && typeof AS.flight.getShipPosition === 'function') {
        const sp = AS.flight.getShipPosition();
        if (sp) return sp.clone();
      }
      if (ctx.refs && ctx.refs.rocketStack) {
        return ctx.refs.rocketStack.position.clone().add(new ctx.THREE.Vector3(0, 40, 0));
      }
    }
    if (gs && gs.inVehicle && ctx.refs && ctx.refs.roverGroup) {
      return ctx.refs.roverGroup.position.clone();
    }
    if (ctx.player && ctx.player.pos) return ctx.player.pos.clone();
    return new ctx.THREE.Vector3(0, 10, 0);
  }

  function announceEvent(def, active) {
    if (AS.hazard && typeof AS.hazard.pushComms === 'function') {
      AS.hazard.pushComms(def.commsLevel, def.title + ': ' + def.description);
    }
    const banner = typeof global.document !== 'undefined' ? global.document.getElementById('ai-warning-banner') : null;
    const titleEl = typeof global.document !== 'undefined' ? global.document.getElementById('ai-warning-title') : null;
    const textEl = typeof global.document !== 'undefined' ? global.document.getElementById('ai-warning-text') : null;
    // Only take over #ai-warning-banner if neutron implosion isn't actively counting down
    const hazardPhase = AS.hazard && typeof AS.hazard.getState === 'function' ? AS.hazard.getState().phase : 'DORMANT';
    if (banner && hazardPhase === 'DORMANT') {
      banner.classList.toggle('visible', !!active);
      banner.style.display = active ? 'flex' : 'none';
      if (active) {
        if (titleEl) titleEl.textContent = 'SPACE EVENT: ' + def.title;
        if (textEl) textEl.textContent = def.description;
      }
    }
  }

  function clearBannerIfIdle() {
    const hazardPhase = AS.hazard && typeof AS.hazard.getState === 'function' ? AS.hazard.getState().phase : 'DORMANT';
    if (hazardPhase !== 'DORMANT' || evState.activeEvents.length > 0) return;
    const banner = typeof global.document !== 'undefined' ? global.document.getElementById('ai-warning-banner') : null;
    if (banner) {
      banner.classList.remove('visible');
      banner.style.display = 'none';
    }
  }

  function setRadarJammed(jammed) {
    if (typeof global.document === 'undefined') return;
    const radar = global.document.getElementById('minimap-canvas');
    if (radar) {
      radar.style.filter = jammed ? 'hue-rotate(140deg) contrast(1.8) blur(1.2px)' : '';
      radar.style.opacity = jammed ? '0.45' : '1';
    }
  }

  function setEmpHudGlitch(glitching) {
    if (typeof global.document === 'undefined') return;
    const badge = global.document.getElementById('hud-world-badge');
    if (badge) {
      badge.style.textShadow = glitching ? '2px 0 #ff3366, -2px 0 #ffaa00' : '';
    }
  }

  function syncShieldAndHealth() {
    const gs = evState.ctx && evState.ctx.gameState;
    if (!gs || typeof global.document === 'undefined') return;
    const fh = global.document.getElementById('fill-health');
    const lh = global.document.getElementById('label-health');
    if (fh) fh.style.width = Math.max(0, Math.min(100, gs.health)).toFixed(1) + '%';
    if (lh) lh.textContent = Math.round(gs.health) + '%';
    if (AS.hazard && typeof AS.hazard.setShield === 'function') {
      AS.hazard.setShield(gs.shield);
    }
  }

  function applyHullOrShieldDamage(shieldCost, hullDamage) {
    const gs = evState.ctx && evState.ctx.gameState;
    if (!gs || gs.health <= 0) return;
    if (gs.shieldActive && gs.shield > 0) {
      gs.shield = Math.max(0, gs.shield - shieldCost);
      if (gs.shield <= 0) gs.shieldActive = false;
    } else {
      // Minor space hazards leave a small safety floor (10%) so only Neutron Implosion causes full ship destruction
      gs.health = Math.max(10, gs.health - hullDamage);
    }
    syncShieldAndHealth();
  }

  // ============================================================
  // 3D EVENT SPAWNERS
  // ============================================================
  function buildInterceptorMesh(THREE) {
    if (AS.assets && typeof AS.assets.cloneModel === 'function') {
      const glb = AS.assets.cloneModel('enemy_interceptor');
      if (glb) return glb;
    }
    const g = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.ConeGeometry(1.7, 7.2, 6),
      new THREE.MeshStandardMaterial({ color: 0x26121b, metalness: 0.85, roughness: 0.28 })
    );
    hull.rotation.x = -Math.PI / 2;
    g.add(hull);
    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(8.2, 0.25, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x441624, metalness: 0.8, roughness: 0.35 })
    );
    g.add(wing);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xff2244 })
    );
    core.position.set(0, 0, 2.2);
    g.add(core);
    return g;
  }

  function spawnEventInstance(type, opts) {
    const THREE = evState.ctx.THREE;
    const def = EVENT_CATALOG[type];
    const duration = (opts && typeof opts.duration === 'number') ? Math.max(3, opts.duration) : def.duration;
    const anchor = getActiveAnchorPos();

    const group = new THREE.Group();
    group.name = 'SpaceEvent_' + type + '_' + (++evState.seq);
    evState.rootGroup.add(group);

    const inst = {
      id: group.name,
      type,
      title: def.title,
      description: def.description,
      duration,
      remaining: duration,
      group,
      entities: [],
      bolts: [],
      tickTimer: 0,
      vortexCenter: null
    };

    if (type === 'METEOROID_SHOWER') {
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x5c4738, roughness: 0.88, metalness: 0.22 });
      const trailMat = new THREE.MeshBasicMaterial({ color: 0xff7722, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending });
      for (let i = 0; i < 16; i++) {
        const mGrp = new THREE.Group();
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.6 + Math.random() * 2.2, 1), rockMat);
        mGrp.add(rock);
        const tail = new THREE.Mesh(new THREE.ConeGeometry(1.4, 12, 8), trailMat);
        tail.rotation.x = Math.PI / 2;
        tail.position.z = 6.5;
        mGrp.add(tail);

        const spawnOffset = new THREE.Vector3(
          (Math.random() - 0.5) * 140,
          28 + Math.random() * 55,
          -95 - Math.random() * 80
        );
        mGrp.position.copy(anchor).add(spawnOffset);
        const vel = new THREE.Vector3(
          (Math.random() - 0.5) * 18,
          -14 - Math.random() * 14,
          48 + Math.random() * 26
        );
        mGrp.lookAt(mGrp.position.clone().add(vel));
        group.add(mGrp);
        inst.entities.push({ mesh: mGrp, vel, hp: 35, alive: true, radius: 3.5, bounty: 35 });
      }
    } else if (type === 'SPACE_PIRATES') {
      for (let i = 0; i < 3; i++) {
        const raider = buildInterceptorMesh(THREE);
        raider.scale.setScalar(1.35);
        const ang = (i / 3) * Math.PI * 2;
        raider.position.set(
          anchor.x + Math.cos(ang) * 75,
          anchor.y + 18 + i * 7,
          anchor.z + Math.sin(ang) * 75
        );
        group.add(raider);
        inst.entities.push({
          mesh: raider,
          angle: ang,
          radius: 68 + i * 14,
          heightOff: 14 + i * 6,
          speed: 0.65 + i * 0.12,
          hp: 90,
          alive: true,
          fireCooldown: 1.8 + i * 0.8,
          bounty: 85
        });
      }
    } else if (type === 'SOLAR_CME') {
      const wave = new THREE.Mesh(
        new THREE.SphereGeometry(28, 28, 20),
        new THREE.MeshBasicMaterial({
          color: 0xffaa22,
          transparent: true,
          opacity: 0.24,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false
        })
      );
      wave.position.copy(anchor);
      group.add(wave);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(45, 2.2, 10, 48),
        new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending })
      );
      ring.position.copy(anchor);
      ring.rotation.x = Math.PI / 2.4;
      group.add(ring);
      inst.entities.push({ mesh: wave, ring, kind: 'cme' });
    } else if (type === 'KESSLER_DEBRIS') {
      const metalMat = new THREE.MeshStandardMaterial({ color: 0x8d9fb0, metalness: 0.92, roughness: 0.25 });
      const panelMat = new THREE.MeshStandardMaterial({ color: 0x102c54, metalness: 0.88, roughness: 0.15 });
      for (let i = 0; i < 16; i++) {
        const dGrp = new THREE.Group();
        const plate = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.35, 2.2), i % 2 === 0 ? metalMat : panelMat);
        dGrp.add(plate);
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.4, 8), metalMat);
        strut.rotation.z = Math.PI / 2;
        dGrp.add(strut);
        const ang = (i / 16) * Math.PI * 2;
        const rad = 26 + (i % 4) * 18;
        dGrp.position.set(
          anchor.x + Math.cos(ang) * rad,
          anchor.y + 4 + (i % 3) * 6,
          anchor.z + Math.sin(ang) * rad
        );
        group.add(dGrp);
        inst.entities.push({
          mesh: dGrp,
          angle: ang,
          radius: rad,
          heightOff: 3 + (i % 3) * 5,
          speed: 0.9 + (i % 4) * 0.25,
          rx: (Math.random() - 0.5) * 3.0,
          ry: (Math.random() - 0.5) * 3.0,
          hp: 30,
          alive: true,
          bounty: 25
        });
      }
    } else if (type === 'MAGNETAR_FLARE') {
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(3.5, 9.0, 260, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xcc44ff,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false
        })
      );
      beam.position.copy(anchor).add(new THREE.Vector3(-45, 70, -90));
      beam.rotation.z = 0.45;
      group.add(beam);
      const pulseRing = new THREE.Mesh(
        new THREE.TorusGeometry(32, 1.8, 10, 48),
        new THREE.MeshBasicMaterial({ color: 0x00f2ff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending })
      );
      pulseRing.position.copy(anchor).add(new THREE.Vector3(-45, 30, -90));
      group.add(pulseRing);
      inst.entities.push({ mesh: beam, pulseRing, kind: 'magnetar' });
    } else if (type === 'GRAVITY_ANOMALY') {
      const center = anchor.clone().add(new THREE.Vector3(38, 18, -55));
      inst.vortexCenter = center;
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(5.5, 24, 18),
        new THREE.MeshBasicMaterial({ color: 0x090214 })
      );
      core.position.copy(center);
      group.add(core);
      for (let r = 0; r < 3; r++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(11 + r * 6, 0.7, 10, 42),
          new THREE.MeshBasicMaterial({
            color: r === 0 ? 0xaa33ff : 0x00f2ff,
            transparent: true,
            opacity: 0.72 - r * 0.15,
            blending: THREE.AdditiveBlending
          })
        );
        ring.position.copy(center);
        ring.rotation.x = Math.PI / 2 + r * 0.35;
        group.add(ring);
        inst.entities.push({ mesh: ring, speed: (r % 2 === 0 ? 1 : -1) * (1.8 + r * 0.6), kind: 'vortex' });
      }
    }

    evState.activeEvents.push(inst);
    announceEvent(def, true);
    if (AS.story && typeof AS.story.recordEvent === 'function') {
      AS.story.recordEvent('SPACE_EVENT', { type, title: def.title });
    }
    return inst;
  }

  function acquirePirateBolt(THREE) {
    if (!evState.pirateBoltGeo) {
      evState.pirateBoltGeo = new THREE.SphereGeometry(0.45, 6, 6);
    }
    if (!evState.pirateBoltMat) {
      evState.pirateBoltMat = new THREE.MeshBasicMaterial({ color: 0xff2244 });
    }
    if (evState.boltPool.length > 0) {
      const mesh = evState.boltPool.pop();
      mesh.visible = true;
      return mesh;
    }
    return new THREE.Mesh(evState.pirateBoltGeo, evState.pirateBoltMat);
  }

  function releasePirateBolt(boltMesh, parentGroup) {
    if (!boltMesh) return;
    if (parentGroup) parentGroup.remove(boltMesh);
    else if (boltMesh.parent) boltMesh.parent.remove(boltMesh);
    boltMesh.visible = false;
    if (evState.boltPool.length < 64) {
      evState.boltPool.push(boltMesh);
    }
  }

  function removeEventInstance(idx) {
    const inst = evState.activeEvents[idx];
    if (!inst) return;
    if (Array.isArray(inst.bolts)) {
      for (let b = inst.bolts.length - 1; b >= 0; b--) {
        releasePirateBolt(inst.bolts[b].mesh, inst.group);
      }
      inst.bolts.length = 0;
    }
    if (inst.group && evState.rootGroup) {
      evState.rootGroup.remove(inst.group);
    }
    evState.activeEvents.splice(idx, 1);
    if (inst.type === 'MAGNETAR_FLARE' && !evState.activeEvents.some((e) => e.type === 'MAGNETAR_FLARE')) {
      setRadarJammed(false);
    }
    if (inst.type === 'SOLAR_CME' && !evState.activeEvents.some((e) => e.type === 'SOLAR_CME')) {
      setEmpHudGlitch(false);
    }
    clearBannerIfIdle();
  }

  // ============================================================
  // PUBLIC ACTIONS & PROJECTILE HIT CHECK
  // ============================================================
  function trigger(type, opts) {
    const key = EVENT_CATALOG[type] ? type : 'METEOROID_SHOWER';
    if (!evState.initialized || !evState.rootGroup) {
      return {
        id: 'pending_' + key,
        type: key,
        title: EVENT_CATALOG[key].title,
        duration: EVENT_CATALOG[key].duration,
        remaining: EVENT_CATALOG[key].duration
      };
    }
    const inst = spawnEventInstance(key, opts);
    return {
      id: inst.id,
      type: inst.type,
      title: inst.title,
      duration: inst.duration,
      remaining: inst.remaining
    };
  }

  function handleProjectileHit(pos, radius, damage) {
    if (!pos || evState.activeEvents.length === 0) return false;
    const hitR = radius || 2.0;
    const dmg = damage || 35;

    for (let i = 0; i < evState.activeEvents.length; i++) {
      const ev = evState.activeEvents[i];
      if (ev.type !== 'SPACE_PIRATES' && ev.type !== 'METEOROID_SHOWER' && ev.type !== 'KESSLER_DEBRIS') continue;

      for (let j = 0; j < ev.entities.length; j++) {
        const ent = ev.entities[j];
        if (!ent.alive || !ent.mesh) continue;
        if (pos.distanceTo(ent.mesh.position) <= (ent.radius || 7.5) + hitR) {
          ent.hp -= dmg;
          if (ent.hp <= 0) {
            ent.alive = false;
            ent.mesh.visible = false;
            if (evState.ctx && evState.ctx.gameState) {
              evState.ctx.gameState.tokens = (evState.ctx.gameState.tokens || 0) + (ent.bounty || 50);
              const tokEl = typeof global.document !== 'undefined' ? global.document.getElementById('hud-tokens') : null;
              if (tokEl) tokEl.textContent = evState.ctx.gameState.tokens.toLocaleString();
            }
            if (ev.type === 'SPACE_PIRATES' && AS.story && typeof AS.story.recordEvent === 'function') {
              AS.story.recordEvent('SPACE_EVENT', { type: 'SPACE_PIRATES', subEvent: 'PIRATE_DEFEATED' });
            }
            const remainingAlive = ev.entities.some((e) => e.alive);
            if (!remainingAlive) {
              if (AS.hazard && typeof AS.hazard.pushComms === 'function') {
                AS.hazard.pushComms('TACTICAL', ev.title + ' CLEARED! +150 NEX Bonus awarded.');
              }
              if (evState.ctx && evState.ctx.gameState) {
                evState.ctx.gameState.tokens = (evState.ctx.gameState.tokens || 0) + 150;
              }
              ev.remaining = Math.min(ev.remaining, 0.5);
            }
          }
          return true;
        }
      }
    }
    return false;
  }

  function clearAll() {
    for (let i = evState.activeEvents.length - 1; i >= 0; i--) {
      removeEventInstance(i);
    }
    setRadarJammed(false);
    setEmpHudGlitch(false);
  }

  function resolveActiveEvent(idOrType) {
    if (evState.activeEvents.length === 0) {
      setRadarJammed(false);
      setEmpHudGlitch(false);
      clearBannerIfIdle();
      return null;
    }
    let idx = -1;
    if (!idOrType) {
      idx = evState.activeEvents.length - 1;
    } else {
      for (let i = evState.activeEvents.length - 1; i >= 0; i--) {
        if (evState.activeEvents[i].id === idOrType) {
          idx = i;
          break;
        }
      }
      if (idx === -1) {
        for (let i = evState.activeEvents.length - 1; i >= 0; i--) {
          if (evState.activeEvents[i].type === idOrType) {
            idx = i;
            break;
          }
        }
      }
    }
    if (idx === -1) return null;

    const target = evState.activeEvents[idx];
    const resolved = {
      id: target.id,
      type: target.type,
      title: target.title
    };
    removeEventInstance(idx);
    if (AS.hazard && typeof AS.hazard.pushComms === 'function') {
      AS.hazard.pushComms('INFO', resolved.title + ' resolved.');
    }
    return resolved;
  }

  // ============================================================
  // LIFECYCLE HOOKS
  // ============================================================
  function init(ctx) {
    if (!ctx || !ctx.THREE || !ctx.scene) return;
    if (evState.ctx === ctx && evState.initialized) return;
    evState.ctx = ctx;
    evState.initialized = true;

    if (!evState.rootGroup) {
      evState.rootGroup = new ctx.THREE.Group();
      evState.rootGroup.name = 'AstroShift_SpaceEventsRoot';
      ctx.scene.add(evState.rootGroup);
    }

    if (!evState.keyBound && typeof global.addEventListener === 'function') {
      evState.keyBound = true;
      global.addEventListener('keydown', (e) => { evState.keysDown[e.code] = true; });
      global.addEventListener('keyup', (e) => { evState.keysDown[e.code] = false; });
    }
  }

  function onWarp() {
    if (!evState.initialized) return;
    clearAll();
    evState.autoTimer = 20;
  }

  function tick(delta, now) {
    if (!evState.initialized || !evState.ctx || !evState.ctx.gameState) return;
    if (now !== undefined && evState.lastTickStamp === now) return;
    evState.lastTickStamp = now;

    const dt = Math.min(delta || 0.016, 0.05);
    const gs = evState.ctx.gameState;
    const anchor = getActiveAnchorPos();

    // Periodic automatic space disaster/event trigger in deep space & contested worlds
    if (evState.autoEnabled && evState.activeEvents.length === 0 && gs.health > 0) {
      const wDef = AS.systems && typeof AS.systems.getWorldDef === 'function'
        ? AS.systems.getWorldDef(gs.currentWorld || 'earth')
        : null;
      const hazardPhase = AS.hazard && typeof AS.hazard.getState === 'function' ? AS.hazard.getState().phase : 'DORMANT';
      if (wDef && (wDef.contested || wDef.isSpace) && hazardPhase === 'DORMANT') {
        evState.autoTimer -= dt;
        if (evState.autoTimer <= 0) {
          evState.autoTimer = 28 + Math.random() * 12;
          const nextType = EVENT_TYPES[evState.autoIndex % EVENT_TYPES.length];
          evState.autoIndex += 1;
          trigger(nextType);
        }
      }
    }

    // Check dom.html projectiles hitting pirate / meteor / debris targets
    const projArr = (evState.ctx.refs && evState.ctx.refs.projectiles) || evState.ctx.projectiles;
    if (Array.isArray(projArr) && evState.activeEvents.length > 0) {
      for (let p = 0; p < projArr.length; p++) {
        const pr = projArr[p];
        if (!pr || pr.life <= 0 || !pr.mesh) continue;
        if (handleProjectileHit(pr.mesh.position, 2.2, pr.damage || 35)) {
          pr.life = 0;
        }
      }
    }

    // Simulate active events
    for (let i = evState.activeEvents.length - 1; i >= 0; i--) {
      const ev = evState.activeEvents[i];
      ev.remaining -= dt;
      ev.tickTimer += dt;

      if (ev.type === 'METEOROID_SHOWER') {
        ev.entities.forEach((ent) => {
          if (!ent.alive) return;
          ent.mesh.position.addScaledVector(ent.vel, dt);
          ent.mesh.rotation.x += dt * 3.0;
          if (anchor && ent.mesh.position.distanceTo(anchor) < 4.5) {
            ent.alive = false;
            ent.mesh.visible = false;
            applyHullOrShieldDamage(5, 8);
          } else if (anchor && ent.mesh.position.z > anchor.z + 95) {
            ent.mesh.position.set(
              anchor.x + (Math.random() - 0.5) * 140,
              anchor.y + 30 + Math.random() * 45,
              anchor.z - 110
            );
          }
        });
      } else if (ev.type === 'SPACE_PIRATES') {
        ev.entities.forEach((ent) => {
          if (!ent.alive) return;
          ent.angle += ent.speed * dt;
          if (anchor) {
            ent.mesh.position.set(
              anchor.x + Math.cos(ent.angle) * ent.radius,
              anchor.y + ent.heightOff,
              anchor.z + Math.sin(ent.angle) * ent.radius
            );
            ent.mesh.rotation.y = -ent.angle;
            ent.fireCooldown -= dt;
            if (ent.fireCooldown <= 0) {
              ent.fireCooldown = 2.8 + Math.random() * 1.4;
              const THREE = evState.ctx.THREE;
              const bolt = acquirePirateBolt(THREE);
              bolt.position.copy(ent.mesh.position);
              const dir = anchor.clone().sub(ent.mesh.position).normalize();
              ev.group.add(bolt);
              ev.bolts.push({ mesh: bolt, dir, speed: 52, life: 3.0 });
            }
          }
        });
        for (let b = ev.bolts.length - 1; b >= 0; b--) {
          const bolt = ev.bolts[b];
          bolt.life -= dt;
          bolt.mesh.position.addScaledVector(bolt.dir, bolt.speed * dt);
          let rem = bolt.life <= 0;
          if (!rem && anchor && bolt.mesh.position.distanceTo(anchor) < 3.4) {
            rem = true;
            applyHullOrShieldDamage(4, 5);
          }
          if (rem) {
            releasePirateBolt(bolt.mesh, ev.group);
            ev.bolts.splice(b, 1);
          }
        }
      } else if (ev.type === 'SOLAR_CME') {
        if (anchor && ev.entities[0]) {
          ev.entities[0].mesh.position.copy(anchor);
          ev.entities[0].mesh.scale.setScalar(1 + Math.sin(ev.tickTimer * 3.0) * 0.18);
          ev.entities[0].ring.position.copy(anchor);
          ev.entities[0].ring.rotation.z += dt * 1.2;
        }
        setEmpHudGlitch(!gs.shieldActive);
        if (!gs.shieldActive && ev.tickTimer >= 1.0) {
          ev.tickTimer = 0;
          applyHullOrShieldDamage(0, 1);
        }
      } else if (ev.type === 'KESSLER_DEBRIS') {
        ev.entities.forEach((ent) => {
          if (!ent.alive) return;
          ent.angle += ent.speed * dt;
          ent.mesh.rotation.x += ent.rx * dt;
          ent.mesh.rotation.y += ent.ry * dt;
          if (anchor) {
            ent.mesh.position.set(
              anchor.x + Math.cos(ent.angle) * ent.radius,
              anchor.y + ent.heightOff,
              anchor.z + Math.sin(ent.angle) * ent.radius
            );
            if (ent.mesh.position.distanceTo(anchor) < 4.2) {
              ent.alive = false;
              ent.mesh.visible = false;
              applyHullOrShieldDamage(3, 6);
            }
          }
        });
      } else if (ev.type === 'MAGNETAR_FLARE') {
        if (ev.entities[0]) {
          ev.entities[0].pulseRing.scale.setScalar(1 + (ev.tickTimer % 2.0) * 1.4);
        }
        setRadarJammed(!gs.shieldActive);
        if (!gs.shieldActive && ev.tickTimer >= 1.0) {
          ev.tickTimer = 0;
          applyHullOrShieldDamage(0, 1.2);
        }
      } else if (ev.type === 'GRAVITY_ANOMALY') {
        ev.entities.forEach((ent) => {
          ent.mesh.rotation.z += ent.speed * dt;
        });
        if (ev.vortexCenter && anchor) {
          const boostActive = !!(evState.keysDown.ShiftLeft || evState.keysDown.ShiftRight || gs.shieldActive);
          const pullStrength = boostActive ? 1.1 : 4.5;
          const pullDir = ev.vortexCenter.clone().sub(anchor);
          if (pullDir.lengthSq() > 1e-6) pullDir.normalize();
          if (gs.flightMode === 'starship') {
            if (AS.flight && AS.flight.shipPos) {
              AS.flight.shipPos.addScaledVector(pullDir, pullStrength * dt);
              if (AS.flight.shipVelocity) {
                AS.flight.shipVelocity.addScaledVector(pullDir, pullStrength * 1.5 * dt);
              }
              if (AS.flight.vanguardGroup && AS.flight.vanguardGroup.visible) {
                AS.flight.vanguardGroup.position.copy(AS.flight.shipPos);
              }
              if (evState.ctx.refs && evState.ctx.refs.rocketStack) {
                evState.ctx.refs.rocketStack.position.copy(AS.flight.shipPos);
              }
            } else if (evState.ctx.refs && evState.ctx.refs.rocketStack) {
              evState.ctx.refs.rocketStack.position.addScaledVector(pullDir, pullStrength * dt);
            }
          } else if (gs.inVehicle && evState.ctx.refs && evState.ctx.refs.roverGroup) {
            evState.ctx.refs.roverGroup.position.x += pullDir.x * pullStrength * dt;
            evState.ctx.refs.roverGroup.position.z += pullDir.z * pullStrength * dt;
          } else if (evState.ctx.player && evState.ctx.player.pos) {
            evState.ctx.player.pos.x += pullDir.x * pullStrength * dt;
            evState.ctx.player.pos.z += pullDir.z * pullStrength * dt;
          }
        }
      }

      if (ev.remaining <= 0) {
        removeEventInstance(i);
      }
    }
  }

  const eventsAPI = {
    EVENT_CATALOG,
    init,
    tick,
    onWarp,
    trigger,
    resolveActiveEvent,
    clearAll,
    handleProjectileHit,
    getActiveEvents() {
      return evState.activeEvents.map((e) => ({
        id: e.id,
        type: e.type,
        title: e.title,
        duration: e.duration,
        remaining: Math.max(0, e.remaining)
      }));
    },
    getCatalog() {
      return Object.assign({}, EVENT_CATALOG);
    },
    setAutoEnabled(bool) {
      evState.autoEnabled = !!bool;
      return evState.autoEnabled;
    },
    getSolarMultiplier() {
      return evState.activeEvents.some((e) => e.type === 'SOLAR_CME') ? 2.0 : 1.0;
    }
  };

  AS.events = eventsAPI;
  AS.debug.triggerSpaceEvent = (type, opts) => eventsAPI.trigger(type, opts);

  AS._registerHook('init', init);
  AS._registerHook('tick', tick);
  AS._registerHook('onWarp', onWarp);
})(typeof window !== 'undefined' ? window : globalThis);
