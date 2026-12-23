/**
 * AstroShift: Beyond Earth — Star Systems, 3D Orbital Vistas & Planet Takeover Engine
 * Exclusive Module: js/astroshift/star_systems.js
 * Attaches to window.AstroShift.systems (Three.js r128 + browser APIs, classic script)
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
    AS.init = function (ctx) {
      AS._hooks.init.slice().forEach(function (fn) { fn(ctx); });
    };
  }
  if (typeof AS.tick !== 'function') {
    AS.tick = function (delta, now) {
      AS._hooks.tick.slice().forEach(function (fn) { fn(delta, now); });
    };
  }
  if (typeof AS.onWarp !== 'function') {
    AS.onWarp = function (worldId, worldDef) {
      AS._hooks.onWarp.slice().forEach(function (fn) { fn(worldId, worldDef); });
    };
  }

  // ============================================================
  // STAR SYSTEMS & EXPANDED 8-WORLD REGISTRY
  // ============================================================
  const STAR_SYSTEMS = {
    sol: {
      id: 'sol',
      name: 'SOL SYSTEM',
      subtitle: 'CRADLE OF HUMANITY',
      badgeColor: '#00f2ff',
      starName: 'SOL G2V',
      sunColor: 0xfff3d1,
      coronaColor: 0xffaa33,
      sunPos: [950, 720, -1150],
      hasNeutronStar: false,
      worlds: ['earth', 'mars', 'space']
    },
    kepler186: {
      id: 'kepler186',
      name: 'KEPLER-186 SYSTEM',
      subtitle: 'AMETHYST FRONTIER',
      badgeColor: '#dd77ff',
      starName: 'KEPLER-186 RED GIANT',
      sunColor: 0xff9944,
      coronaColor: 0xff5511,
      sunPos: [820, 620, -980],
      hasNeutronStar: false,
      worlds: ['nebula', 'pyros']
    },
    velapulsar: {
      id: 'velapulsar',
      name: 'VELA PULSAR SYSTEM',
      subtitle: 'NEUTRON WARZONE',
      badgeColor: '#ff3366',
      starName: 'VELA COMPANION B-STAR',
      sunColor: 0xffb36b,
      coronaColor: 0xff6622,
      sunPos: [880, 680, -1060],
      hasNeutronStar: true,
      neutronPos: [-560, 440, -920],
      worlds: ['cryovela', 'obsidian', 'singularity']
    }
  };

  function makeVec3Desc(x, y, z) {
    return (typeof global.THREE !== 'undefined')
      ? new global.THREE.Vector3(x, y, z)
      : { x, y, z };
  }

  const EXPANDED_WORLDS = {
    earth: {
      id: 'earth',
      systemId: 'sol',
      name: 'EARTH METROPOLIS (1.0G)',
      shortName: 'EARTH METROPOLIS',
      badge: '// EARTH METROPOLIS (1.0G)',
      gravity: 19.6,
      jumpForce: 8.5,
      floorY: 1.2,
      isSpace: false,
      contested: false,
      solarYield: 1.0,
      hasNeutronStar: false,
      planetNode: 'Earth_Hero',
      ringed: false,
      atmosphereColor: 0x3b9eff,
      bgColor: 0x5a9ee6,
      fogColor: 0xbeddfa,
      fogDensity: 0.0018,
      sunColor: 0xfffaea,
      ambientColor: 0x8ec4f5,
      groundColor: 0x18202c,
      sunPos: [950, 720, -1150],
      solarRelayPos: [55, 0, -55],
      themeColor: '#00f2ff',
      description: 'Cyber skyscraper metropolis, 2,400 MWe Nuclear Complex, -22m subway maglev, and orbital Aegis fleet.',
      spawnPos: makeVec3Desc(0, 1.2, 0)
    },
    mars: {
      id: 'mars',
      systemId: 'sol',
      name: 'MARS OBLIVION (0.38G)',
      shortName: 'MARS OBLIVION',
      badge: '// MARS OBLIVION (0.38G)',
      gravity: 7.4,
      jumpForce: 14.5,
      floorY: 1.2,
      isSpace: false,
      contested: true,
      solarYield: 1.15,
      hasNeutronStar: false,
      planetNode: 'Mars_Hero',
      ringed: false,
      atmosphereColor: 0xff6a33,
      bgColor: 0x240b04,
      fogColor: 0x260d05,
      fogDensity: 0.0042,
      sunColor: 0xffaa66,
      ambientColor: 0x441b10,
      groundColor: 0x4a180c,
      sunPos: [950, 720, -1150],
      solarRelayPos: [48, 0, -42],
      themeColor: '#ff7744',
      description: 'Crimson basalt craters, geodesic bio-domes, solar arrays, and 3 contested orbital defense relays.',
      spawnPos: makeVec3Desc(0, 1.2, 20)
    },
    space: {
      id: 'space',
      systemId: 'sol',
      name: 'ORBITAL ASTEROID BELT (0.0G)',
      shortName: 'SOL ORBITAL BELT',
      badge: '// ORBITAL ZERO-G BELT',
      gravity: 0.8,
      jumpForce: 18.0,
      floorY: 1.2,
      isSpace: true,
      contested: false,
      solarYield: 1.25,
      hasNeutronStar: false,
      planetNode: 'Earth_Hero',
      ringed: false,
      atmosphereColor: 0x00f2ff,
      bgColor: 0x010206,
      fogColor: 0x010206,
      fogDensity: 0.00045,
      sunColor: 0xffffff,
      ambientColor: 0x1a2234,
      groundColor: 0x05070a,
      sunPos: [950, 620, -1150],
      solarRelayPos: [120, 95, -140],
      themeColor: '#00ff88',
      description: 'Zero-gravity Aegis Mothership staging belt, escort corvettes, sculpted mineral asteroids, and Sol vista.',
      spawnPos: makeVec3Desc(0, 45.0, 30)
    },
    nebula: {
      id: 'nebula',
      systemId: 'kepler186',
      name: 'NEBULA PRIME (0.56G)',
      shortName: 'NEBULA PRIME',
      badge: '// NEBULA PRIME // KEPLER-186f (0.56G)',
      gravity: 11.0,
      jumpForce: 11.5,
      floorY: 1.2,
      isSpace: false,
      contested: true,
      solarYield: 1.1,
      hasNeutronStar: false,
      planetNode: 'Nebula_Hero',
      ringed: false,
      atmosphereColor: 0xcc55ff,
      bgColor: 0x12061e,
      fogColor: 0x140722,
      fogDensity: 0.0036,
      sunColor: 0xdd77ff,
      ambientColor: 0x331044,
      groundColor: 0x1e0b30,
      sunPos: [820, 620, -980],
      solarRelayPos: [-48, 0, -48],
      themeColor: '#dd77ff',
      description: 'Exoplanet Kepler-186f with bioluminescent plasma auroras, amethyst spires, and blockade relays.',
      spawnPos: makeVec3Desc(0, 1.2, 20)
    },
    pyros: {
      id: 'pyros',
      systemId: 'kepler186',
      name: 'PYROS FORGE (1.25G)',
      shortName: 'PYROS FORGE',
      badge: '// PYROS FORGE // 2X SOLAR (1.25G)',
      gravity: 24.5,
      jumpForce: 7.2,
      floorY: 1.2,
      isSpace: false,
      contested: true,
      solarYield: 2.0,
      hasNeutronStar: false,
      planetNode: 'Pyros_Hero',
      ringed: false,
      atmosphereColor: 0xff5511,
      bgColor: 0x260903,
      fogColor: 0x3b1206,
      fogDensity: 0.0038,
      sunColor: 0xff9933,
      ambientColor: 0x552211,
      groundColor: 0x2b0f08,
      sunPos: [680, 520, -820],
      solarRelayPos: [44, 0, -44],
      themeColor: '#ff5500',
      description: 'Molten industrial forge world close to Kepler-186. 2.0x Solar Harvesting rate; heavy defense ring.',
      spawnPos: makeVec3Desc(0, 1.2, 20)
    },
    cryovela: {
      id: 'cryovela',
      systemId: 'velapulsar',
      name: 'CRYO-VELA IX (0.72G)',
      shortName: 'CRYO-VELA IX',
      badge: '// CRYO-VELA IX (0.72G)',
      gravity: 14.1,
      jumpForce: 10.5,
      floorY: 1.2,
      isSpace: false,
      contested: true,
      solarYield: 1.0,
      hasNeutronStar: true,
      planetNode: 'CryoVela_Hero',
      ringed: true,
      atmosphereColor: 0x44ccff,
      bgColor: 0x061428,
      fogColor: 0x0a1e38,
      fogDensity: 0.0032,
      sunColor: 0xaaddff,
      ambientColor: 0x224466,
      groundColor: 0x162b40,
      sunPos: [880, 680, -1060],
      solarRelayPos: [50, 0, -40],
      themeColor: '#55ddff',
      description: 'Icy ringed frontier moon bathed in Vela pulsar aurora. Reflective cryosphere spires and ancient relay.',
      spawnPos: makeVec3Desc(0, 1.2, 20)
    },
    obsidian: {
      id: 'obsidian',
      systemId: 'velapulsar',
      name: 'OBSIDIAN CITADEL (0.90G)',
      shortName: 'OBSIDIAN CITADEL',
      badge: '// OBSIDIAN CITADEL // VELA SHADOW (0.90G)',
      gravity: 17.6,
      jumpForce: 9.2,
      floorY: 1.2,
      isSpace: false,
      contested: true,
      solarYield: 1.15,
      hasNeutronStar: true,
      planetNode: 'Obsidian_Hero',
      ringed: false,
      atmosphereColor: 0xff2255,
      bgColor: 0x0b0514,
      fogColor: 0x140822,
      fogDensity: 0.0035,
      sunColor: 0xff7755,
      ambientColor: 0x2a1438,
      groundColor: 0x120b1b,
      sunPos: [880, 680, -1060],
      solarRelayPos: [-45, 0, -45],
      themeColor: '#ff2266',
      description: 'Fortress world in the shadow of Vela Neutron Star. High-intensity implosion gauntlet and command citadel.',
      spawnPos: makeVec3Desc(0, 1.2, 22)
    },
    singularity: {
      id: 'singularity',
      systemId: 'velapulsar',
      name: 'VELA NEUTRON VERGE (0.0G)',
      shortName: 'VELA NEUTRON VERGE',
      badge: '// VELA NEUTRON VERGE (ZERO-G)',
      gravity: 0.6,
      jumpForce: 18.0,
      floorY: 1.2,
      isSpace: true,
      contested: true,
      solarYield: 1.35,
      hasNeutronStar: true,
      planetNode: 'Obsidian_Hero',
      ringed: true,
      atmosphereColor: 0x00f2ff,
      bgColor: 0x02030a,
      fogColor: 0x02040e,
      fogDensity: 0.0004,
      sunColor: 0xfff0d0,
      ambientColor: 0x182238,
      groundColor: 0x05070a,
      sunPos: [880, 680, -1060],
      solarRelayPos: [140, 110, -160],
      themeColor: '#00f2ff',
      description: 'Deep-space binary star & active pulsar warzone for capital fleet skirmish and story convergence.',
      spawnPos: makeVec3Desc(0, 55.0, 35)
    }
  };

  // ============================================================
  // INTERNAL STATE
  // ============================================================
  const state = {
    ctx: null,
    initialized: false,
    rootGroup: null,
    vistas: {},             // worldId -> vista record
    takeovers: {},          // worldId -> takeover state
    currentFilter: 'all',   // modal filter: 'all' | 'sol' | 'kepler186' | 'velapulsar'
    activeDecisionWorld: null,
    hudTimer: 0,
    enemyBolts: [],
    lastTickStamp: -1,
    lastWarpKey: null,
    lastWarpTime: 0,
    keyBound: false,
    modalBound: false,
    shaderMaterials: []
  };

  function initTakeovers() {
    Object.keys(EXPANDED_WORLDS).forEach((id) => {
      const w = EXPANDED_WORLDS[id];
      if (w.contested) {
        state.takeovers[id] = {
          worldId: id,
          progress: 0,
          status: 'CONTESTED',
          nodesDestroyed: 0,
          nodesCaptured: [false, false, false],
          interceptorsCleared: 0,
          disposition: null,
          instabilityTriggered: false
        };
      } else {
        state.takeovers[id] = {
          worldId: id,
          progress: 100,
          status: 'ALLIED',
          nodesDestroyed: 0,
          nodesCaptured: [true, true, true],
          interceptorsCleared: 0,
          disposition: 'LIBERATE',
          instabilityTriggered: false
        };
      }
    });
  }
  initTakeovers();

  // ============================================================
  // SHADER & ASSET RESOLUTION HELPERS (WITH PROCEDURAL FALLBACKS)
  // ============================================================
  function createFallbackCoronaMaterial(colorHex) {
    const THREE = global.THREE;
    const col = new THREE.Color(colorHex || 0xffaa33);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: col }
      },
      vertexShader: [
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = uv;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime;',
        'uniform vec3 uColor;',
        'varying vec2 vUv;',
        'void main() {',
        '  vec2 p = vUv * 2.0 - 1.0;',
        '  float r = length(p);',
        '  float angle = atan(p.y, p.x);',
        '  float flare = 0.85 + 0.15 * sin(angle * 7.0 + uTime * 1.8) * cos(angle * 3.0 - uTime * 1.1);',
        '  float glow = exp(-r * 3.2) * flare;',
        '  float core = smoothstep(0.45, 0.0, r);',
        '  vec3 col = mix(uColor, vec3(1.0, 0.98, 0.88), core);',
        '  float alpha = clamp(glow * 1.25, 0.0, 1.0) * smoothstep(1.0, 0.72, r);',
        '  gl_FragColor = vec4(col, alpha);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    state.shaderMaterials.push(mat);
    return mat;
  }

  function createFallbackAtmosphereMaterial(colorHex) {
    const THREE = global.THREE;
    const col = new THREE.Color(colorHex || 0x3b9eff);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: col },
        uIntensity: { value: 1.2 }
      },
      vertexShader: [
        'varying vec3 vNormalW;',
        'varying vec3 vViewDir;',
        'void main() {',
        '  vec4 worldPos = modelMatrix * vec4(position, 1.0);',
        '  vNormalW = normalize(mat3(modelMatrix) * normal);',
        '  vViewDir = normalize(cameraPosition - worldPos.xyz);',
        '  gl_Position = projectionMatrix * viewMatrix * worldPos;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uColor;',
        'uniform float uIntensity;',
        'varying vec3 vNormalW;',
        'varying vec3 vViewDir;',
        'void main() {',
        '  float fresnel = pow(1.0 - max(0.0, dot(normalize(vNormalW), normalize(vViewDir))), 3.2);',
        '  gl_FragColor = vec4(uColor * (0.8 + fresnel * 0.9), clamp(fresnel * uIntensity, 0.0, 0.9));',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide
    });
    state.shaderMaterials.push(mat);
    return mat;
  }

  function getCoronaMaterial(coreHex, coronaHex) {
    if (AS.shaders && typeof AS.shaders.createSolarCoronaMaterial === 'function') {
      try {
        const m = AS.shaders.createSolarCoronaMaterial({
          coreColor: coreHex || 0xfff3d1,
          coronaColor: coronaHex || 0xffaa33,
          intensity: 1.35
        });
        if (m) return m;
      } catch (e) {}
    }
    return createFallbackCoronaMaterial(coronaHex || coreHex);
  }

  function getAtmosphereMaterial(colorHex) {
    if (AS.shaders && typeof AS.shaders.createAtmosphereMaterial === 'function') {
      try {
        const m = AS.shaders.createAtmosphereMaterial({ color: colorHex, glowColor: colorHex, rimPower: 3.0, intensity: 1.25 });
        if (m) return m;
      } catch (e) {}
    }
    return createFallbackAtmosphereMaterial(colorHex);
  }

  function applyEnvToObj(obj, intensity) {
    if (obj && AS.shaders && typeof AS.shaders.applyEnvMapToObject === 'function') {
      try { AS.shaders.applyEnvMapToObject(obj, intensity || 1.15); } catch (e) {}
    }
  }

  function resolveAssetClone(modelName, subNodeName) {
    const key = modelName.replace(/\.glb$/i, '');
    const assets = AS.assets;
    let clone = null;

    if (assets) {
      if (typeof assets.cloneModel === 'function') {
        clone = assets.cloneModel(key, subNodeName) || assets.cloneModel(modelName, subNodeName);
      } else if (typeof assets.getModel === 'function') {
        clone = assets.getModel(key, subNodeName) || assets.getModel(modelName, subNodeName);
      }
    }
    if (!clone && AS.assetsStatus && AS.assetsStatus.models) {
      const rec = AS.assetsStatus.models[key] || AS.assetsStatus.models[modelName];
      if (rec && rec.scene) {
        clone = rec.scene.clone(true);
        if (subNodeName) {
          const sub = clone.getObjectByName(subNodeName);
          if (sub) {
            clone = sub.clone(true);
            clone.position.set(0, 0, 0);
          }
        }
      }
    }
    if (clone) applyEnvToObj(clone, 1.2);
    return clone;
  }

  function requestAsyncModelUpgrade(modelName, subNodeName, onUpgrade) {
    const key = modelName.replace(/\.glb$/i, '');
    if (AS.assets && typeof AS.assets.loadModel === 'function') {
      try {
        AS.assets.loadModel(key, (loadedObj) => {
          if (loadedObj && typeof onUpgrade === 'function') {
            applyEnvToObj(loadedObj, 1.2);
            onUpgrade(loadedObj);
          }
        }, subNodeName);
      } catch (e) {}
    }
  }

  // Procedural fallback builders (used only before .glb finishes loading or under file://)
  function buildProceduralMothership() {
    const THREE = global.THREE;
    const g = new THREE.Group();
    g.name = 'Aegis_Mothership_Fallback';

    const hullMat = new THREE.MeshStandardMaterial({ color: 0x3b4859, metalness: 0.85, roughness: 0.32 });
    const trussMat = new THREE.MeshStandardMaterial({ color: 0xb8662e, metalness: 0.78, roughness: 0.42 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x161c24, metalness: 0.9, roughness: 0.25 });
    const glowCyan = new THREE.MeshBasicMaterial({ color: 0x00f2ff });
    const glowOrange = new THREE.MeshBasicMaterial({ color: 0xffaa33 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x55ccff, transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.8 });

    // Central spine
    const spine = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 130), trussMat);
    g.add(spine);

    // Armored bow prow & bridge
    const bow = new THREE.Mesh(new THREE.BoxGeometry(26, 12, 42), hullMat);
    bow.position.set(0, 1, -48);
    g.add(bow);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(14, 10, 18), darkMat);
    bridge.position.set(0, 11, -42);
    g.add(bridge);

    // Hangar strips
    [-1, 1].forEach((side) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.4, 34), glowOrange);
      strip.position.set(side * 13.2, 0, -46);
      g.add(strip);
    });

    // 3 Rotating centrifuge rings
    ['Ring_01', 'Ring_02', 'Ring_03'].forEach((rName, idx) => {
      const ringGrp = new THREE.Group();
      ringGrp.name = rName;
      ringGrp.position.set(0, 0, -14 + idx * 20);
      const torus = new THREE.Mesh(new THREE.TorusGeometry(22, 2.2, 12, 36), hullMat);
      ringGrp.add(torus);
      const glass = new THREE.Mesh(new THREE.TorusGeometry(22, 2.5, 10, 36), canopyMat);
      ringGrp.add(glass);
      for (let s = 0; s < 4; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.4, 44, 1.4), trussMat);
        spoke.rotation.z = (s * Math.PI) / 4;
        ringGrp.add(spoke);
      }
      g.add(ringGrp);
    });

    // Swept wings
    [-1, 1].forEach((side) => {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(36, 2.2, 24), hullMat);
      wing.position.set(side * 24, -1, 22);
      wing.rotation.y = side * 0.35;
      g.add(wing);
    });

    // Rear thruster cluster
    const thrusters = new THREE.Group();
    thrusters.name = 'Thrusters_Main';
    thrusters.position.set(0, 0, 66);
    for (let t = 0; t < 7; t++) {
      const ang = (t / 6) * Math.PI * 2;
      const rad = t === 0 ? 0 : 7.5;
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.8, 7, 12), darkMat);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, 0);
      thrusters.add(nozzle);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(2.2, 14, 10), glowCyan);
      flame.rotation.x = Math.PI / 2;
      flame.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, 8);
      thrusters.add(flame);
    }
    g.add(thrusters);

    return g;
  }

  function buildProceduralCorvette() {
    const THREE = global.THREE;
    const g = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 2.0, 14.0),
      new THREE.MeshStandardMaterial({ color: 0x5c6e82, metalness: 0.85, roughness: 0.3 })
    );
    g.add(hull);
    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(11.0, 0.6, 4.5),
      new THREE.MeshStandardMaterial({ color: 0x263240, metalness: 0.9, roughness: 0.28 })
    );
    wing.position.set(0, 0, 1.5);
    g.add(wing);
    const thruster = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x00f2ff })
    );
    thruster.position.set(0, 0, 7.2);
    g.add(thruster);
    return g;
  }

  function buildProceduralInterceptor() {
    const THREE = global.THREE;
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.ConeGeometry(1.8, 7.5, 6),
      new THREE.MeshStandardMaterial({ color: 0x1b1e26, metalness: 0.88, roughness: 0.25 })
    );
    body.rotation.x = -Math.PI / 2;
    g.add(body);
    const wings = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, 0.25, 2.4),
      new THREE.MeshStandardMaterial({ color: 0x2c1018, metalness: 0.8, roughness: 0.35 })
    );
    g.add(wings);
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xff2244 })
    );
    core.position.set(0, 0, 2.2);
    g.add(core);
    return g;
  }

  function buildProceduralRelayNode() {
    const THREE = global.THREE;
    const g = new THREE.Group();
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 2.4, 14, 8),
      new THREE.MeshStandardMaterial({ color: 0x8ea0b5, metalness: 0.88, roughness: 0.26 })
    );
    g.add(spire);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(4.5, 0.45, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xff3355 })
    );
    ring.name = 'Beacon_Ring';
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    const panelMat = new THREE.MeshStandardMaterial({ color: 0x0a2448, metalness: 0.9, roughness: 0.18 });
    [-1, 1].forEach((side) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.25, 2.6), panelMat);
      panel.position.set(side * 5.2, 2.0, 0);
      g.add(panel);
    });
    return g;
  }

  function buildProceduralPlanetMesh(worldDef, radius) {
    const THREE = global.THREE;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx2d = c.getContext('2d');
    const baseHex = '#' + new THREE.Color(worldDef.groundColor || 0x224466).getHexString();
    const accentHex = '#' + new THREE.Color(worldDef.atmosphereColor || 0x44aaff).getHexString();
    const grad = ctx2d.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, accentHex);
    grad.addColorStop(0.25, baseHex);
    grad.addColorStop(0.5, accentHex);
    grad.addColorStop(0.75, baseHex);
    grad.addColorStop(1, accentHex);
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, 512, 256);

    for (let i = 0; i < 65; i++) {
      ctx2d.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.18)';
      ctx2d.beginPath();
      ctx2d.arc(Math.random() * 512, Math.random() * 256, 8 + Math.random() * 28, 0, Math.PI * 2);
      ctx2d.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.SphereGeometry(radius, 48, 32);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.72,
      metalness: 0.18
    });
    return new THREE.Mesh(geo, mat);
  }

  // ============================================================
  // 3D VISTA BUILDER PER WORLD
  // ============================================================
  function buildWorldVista(worldId) {
    const THREE = global.THREE;
    const worldDef = EXPANDED_WORLDS[worldId];
    if (!worldDef || !state.rootGroup) return null;

    const sys = STAR_SYSTEMS[worldDef.systemId] || STAR_SYSTEMS.sol;
    const vistaGroup = new THREE.Group();
    vistaGroup.name = 'Vista_' + worldId;
    state.rootGroup.add(vistaGroup);

    const record = {
      worldId,
      group: vistaGroup,
      solarStarGroup: null,
      solarRelayGroup: null,
      solarRelayPos: new THREE.Vector3(
        worldDef.solarRelayPos[0],
        worldDef.solarRelayPos[1],
        worldDef.solarRelayPos[2]
      ),
      mothership: null,
      mothershipRings: [],
      corvettes: [],
      asteroids: [],
      nodes: [],
      interceptors: [],
      surfaceFX: [],
      upgradedFromGlb: false
    };

    // 1. Visible Radiant Sun / Star (in EVERY space and planetary sky)
    const sunPos = worldDef.sunPos || sys.sunPos;
    const solarStarGroup = new THREE.Group();
    solarStarGroup.position.set(sunPos[0], sunPos[1], sunPos[2]);
    solarStarGroup.name = 'solarStarGroup_' + worldId;

    const sunCoreRadius = worldId === 'pyros' ? 95 : 70;
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(sunCoreRadius, 32, 24),
      new THREE.MeshBasicMaterial({ color: sys.sunColor || 0xfff3d1 })
    );
    solarStarGroup.add(sunCore);

    const coronaPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(sunCoreRadius * 5.2, sunCoreRadius * 5.2),
      getCoronaMaterial(sys.sunColor || 0xfff3d1, sys.coronaColor || 0xffaa33)
    );
    coronaPlane.lookAt(0, 0, 0);
    solarStarGroup.add(coronaPlane);
    vistaGroup.add(solarStarGroup);
    record.solarStarGroup = solarStarGroup;

    // 2. Hero Sculpted Planet + Atmosphere Rim Shader (in sky / orbit)
    const planetPivot = new THREE.Group();
    const planetDist = worldDef.isSpace ? new THREE.Vector3(620, 260, -820) : new THREE.Vector3(-420, 340, -980);
    const planetRadius = worldDef.isSpace ? 150 : 120;
    planetPivot.position.copy(planetDist);

    const planetHolder = new THREE.Group();
    planetPivot.add(planetHolder);
    const glbPlanet = resolveAssetClone('planet_orbital_pack', worldDef.planetNode);
    if (glbPlanet) {
      glbPlanet.scale.setScalar(planetRadius);
      planetHolder.add(glbPlanet);
    } else {
      planetHolder.add(buildProceduralPlanetMesh(worldDef, planetRadius));
      requestAsyncModelUpgrade('planet_orbital_pack', worldDef.planetNode, (loadedPlanet) => {
        while (planetHolder.children.length) planetHolder.remove(planetHolder.children[0]);
        loadedPlanet.scale.setScalar(planetRadius);
        planetHolder.add(loadedPlanet);
      });
    }

    const atmoShell = new THREE.Mesh(
      new THREE.SphereGeometry(planetRadius * 1.07, 40, 28),
      getAtmosphereMaterial(worldDef.atmosphereColor)
    );
    planetPivot.add(atmoShell);

    if (worldDef.ringed) {
      const ringHolder = new THREE.Group();
      planetPivot.add(ringHolder);
      const ringClone = resolveAssetClone('planet_orbital_pack', 'Planetary_Ring');
      if (ringClone) {
        ringClone.scale.setScalar(planetRadius);
        ringClone.rotation.x = 0.38;
        ringHolder.add(ringClone);
      } else {
        const ringGeo = new THREE.RingGeometry(planetRadius * 1.35, planetRadius * 2.15, 64);
        const ringMat = new THREE.MeshStandardMaterial({
          color: worldDef.atmosphereColor || 0x66ccff,
          transparent: true,
          opacity: 0.65,
          roughness: 0.5,
          side: THREE.DoubleSide
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2.6;
        ringMesh.rotation.y = 0.25;
        ringHolder.add(ringMesh);
        requestAsyncModelUpgrade('planet_orbital_pack', 'Planetary_Ring', (loadedRing) => {
          while (ringHolder.children.length) ringHolder.remove(ringHolder.children[0]);
          loadedRing.scale.setScalar(planetRadius);
          loadedRing.rotation.x = 0.38;
          ringHolder.add(loadedRing);
        });
      }
    }
    vistaGroup.add(planetPivot);

    // 3. Aegis Mothership in high orbit (dramatic Star Wars scale framing)
    const msClone = resolveAssetClone('mothership_aegis');
    const mothership = msClone || buildProceduralMothership();
    const msPos = worldDef.isSpace ? new THREE.Vector3(-140, 95, -240) : new THREE.Vector3(240, 320, -480);
    mothership.position.copy(msPos);
    mothership.scale.setScalar(worldDef.isSpace ? 1.45 : 1.85);
    mothership.rotation.y = 0.45;
    mothership.rotation.z = -0.06;
    vistaGroup.add(mothership);
    record.mothership = mothership;

    const bindMothershipRings = (msObj) => {
      record.mothershipRings.length = 0;
      ['Ring_01', 'Ring_02', 'Ring_03'].forEach((rName, idx) => {
        const ringObj = msObj.getObjectByName(rName);
        if (ringObj) record.mothershipRings.push({ obj: ringObj, speed: (idx % 2 === 0 ? 1 : -1) * (0.28 + idx * 0.12) });
      });
    };
    bindMothershipRings(mothership);
    if (!msClone) {
      requestAsyncModelUpgrade('mothership_aegis', null, (loadedMs) => {
        loadedMs.position.copy(msPos);
        loadedMs.scale.setScalar(worldDef.isSpace ? 1.45 : 1.85);
        loadedMs.rotation.y = 0.45;
        loadedMs.rotation.z = -0.06;
        vistaGroup.remove(record.mothership);
        vistaGroup.add(loadedMs);
        record.mothership = loadedMs;
        bindMothershipRings(loadedMs);
      });
    }

    // 4. Escort Corvettes flanking Mothership
    const corvetteCount = worldDef.isSpace ? 4 : 2;
    for (let c = 0; c < corvetteCount; c++) {
      const cModel = resolveAssetClone('escort_corvette') || buildProceduralCorvette();
      const angle = (c / corvetteCount) * Math.PI * 2;
      cModel.scale.setScalar(worldDef.isSpace ? 1.6 : 1.4);
      vistaGroup.add(cModel);
      record.corvettes.push({
        mesh: cModel,
        center: msPos.clone(),
        radius: 95 + c * 28,
        angle,
        heightOffset: (c % 2 === 0 ? 18 : -16),
        speed: 0.12 + c * 0.03
      });
    }

    // 5. Sculpted Asteroids (for space worlds & orbital frontier rings)
    if (worldDef.isSpace || worldId === 'pyros' || worldId === 'cryovela' || worldId === 'obsidian') {
      const astNames = ['Asteroid_A', 'Asteroid_B', 'Asteroid_C'];
      const astCount = worldDef.isSpace ? 26 : 12;
      const astFallbackMat = new THREE.MeshStandardMaterial({ color: 0x3b404c, roughness: 0.9, metalness: 0.25 });
      for (let a = 0; a < astCount; a++) {
        const subName = astNames[a % astNames.length];
        const glbAst = resolveAssetClone('asteroid_pack', subName);
        const astMesh = glbAst ||
          new THREE.Mesh(new THREE.DodecahedronGeometry(4 + Math.random() * 10, 1), astFallbackMat);
        const rad = worldDef.isSpace ? (90 + Math.random() * 340) : (220 + Math.random() * 260);
        const ang = (a / astCount) * Math.PI * 2 + Math.random() * 0.3;
        const ay = worldDef.isSpace ? ((Math.random() - 0.5) * 180 + 50) : (160 + Math.random() * 140);
        astMesh.position.set(Math.cos(ang) * rad, ay, Math.sin(ang) * rad);
        if (glbAst) {
          astMesh.scale.setScalar(2.2 + Math.random() * 3.8);
        }
        vistaGroup.add(astMesh);
        record.asteroids.push({
          mesh: astMesh,
          rx: (Math.random() - 0.5) * 0.35,
          ry: (Math.random() - 0.5) * 0.45
        });
      }
    }

    // 6. Planetary Surface Landmarks for New Surface Worlds (pyros, cryovela, obsidian)
    if (worldId === 'pyros') {
      const basaltMat = new THREE.MeshStandardMaterial({ color: 0x220c08, roughness: 0.88, metalness: 0.3 });
      const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff5500 });
      for (let i = 0; i < 22; i++) {
        const ang = (i / 22) * Math.PI * 2;
        const rad = 36 + Math.random() * 115;
        const h = 14 + Math.random() * 36;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(5 + Math.random() * 6, h, 6), basaltMat);
        spire.position.set(Math.cos(ang) * rad, h / 2, Math.sin(ang) * rad);
        vistaGroup.add(spire);
      }
      // Molten forge trenches & thermal ring
      const lavaRing = new THREE.Mesh(new THREE.RingGeometry(24, 30, 48), lavaMat);
      lavaRing.rotation.x = -Math.PI / 2;
      lavaRing.position.y = 0.08;
      vistaGroup.add(lavaRing);
      for (let f = 0; f < 4; f++) {
        const fa = (f / 4) * Math.PI * 2;
        const forge = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 28, 12), basaltMat);
        forge.position.set(Math.cos(fa) * 68, 14, Math.sin(fa) * 68);
        vistaGroup.add(forge);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(3.8, 12, 12), lavaMat);
        cap.position.set(Math.cos(fa) * 68, 28.5, Math.sin(fa) * 68);
        vistaGroup.add(cap);
      }
    } else if (worldId === 'cryovela') {
      const iceMat = new THREE.MeshStandardMaterial({ color: 0x8be9ff, roughness: 0.14, metalness: 0.25, transparent: true, opacity: 0.86 });
      const cryoRockMat = new THREE.MeshStandardMaterial({ color: 0x1a334d, roughness: 0.65, metalness: 0.45 });
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        const rad = 34 + Math.random() * 110;
        const h = 12 + Math.random() * 38;
        const iceSpire = new THREE.Mesh(new THREE.ConeGeometry(3.2 + Math.random() * 4, h, 5), iceMat);
        iceSpire.position.set(Math.cos(ang) * rad, h / 2, Math.sin(ang) * rad);
        iceSpire.rotation.z = (Math.random() - 0.5) * 0.22;
        vistaGroup.add(iceSpire);
      }
      const cryoLake = new THREE.Mesh(
        new THREE.CircleGeometry(32, 36),
        new THREE.MeshStandardMaterial({ color: 0x226688, roughness: 0.08, metalness: 0.85 })
      );
      cryoLake.rotation.x = -Math.PI / 2;
      cryoLake.position.set(-30, 0.05, 30);
      vistaGroup.add(cryoLake);
      const vault = new THREE.Mesh(new THREE.BoxGeometry(16, 10, 16), cryoRockMat);
      vault.position.set(0, 5, -75);
      vistaGroup.add(vault);
    } else if (worldId === 'obsidian') {
      const obMat = new THREE.MeshStandardMaterial({ color: 0x120a1f, roughness: 0.35, metalness: 0.9 });
      const redTrim = new THREE.MeshBasicMaterial({ color: 0xff1e56 });
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const rad = 42 + (i % 2) * 38;
        const h = 20 + (i % 3) * 14;
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(5, h, 5), obMat);
        pylon.position.set(Math.cos(ang) * rad, h / 2, Math.sin(ang) * rad);
        vistaGroup.add(pylon);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.2, 5.2), redTrim);
        strip.position.set(Math.cos(ang) * rad, h - 2, Math.sin(ang) * rad);
        vistaGroup.add(strip);
      }
      // Central Obsidian Citadel Keep
      const citadel = new THREE.Mesh(new THREE.CylinderGeometry(12, 18, 52, 8), obMat);
      citadel.position.set(0, 26, -95);
      vistaGroup.add(citadel);
      const crown = new THREE.Mesh(new THREE.TorusGeometry(14, 1.0, 8, 24), redTrim);
      crown.rotation.x = Math.PI / 2;
      crown.position.set(0, 52, -95);
      vistaGroup.add(crown);
    }

    // 7. Sector Solar Collector Relay (accessible target for on-foot/rover & spaceflight harvesting)
    const relayGroup = new THREE.Group();
    relayGroup.position.copy(record.solarRelayPos);
    const relayBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 3.2, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0x263242, metalness: 0.85, roughness: 0.3 })
    );
    relayBase.position.y = 6;
    relayGroup.add(relayBase);
    const relayCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.6, 1),
      new THREE.MeshBasicMaterial({ color: 0xffcc33 })
    );
    relayCore.position.y = 14.5;
    relayGroup.add(relayCore);
    const relayRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.2, 0.35, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xffaa00 })
    );
    relayRing.position.y = 14.5;
    relayRing.rotation.x = Math.PI / 2;
    relayGroup.add(relayRing);
    vistaGroup.add(relayGroup);
    record.solarRelayGroup = relayGroup;
    record.solarRelayRing = relayRing;
    record.solarRelayCore = relayCore;

    // 8. Contested Worlds: 3 Defense Nodes / Relays + Enemy Interceptors
    if (worldDef.contested) {
      const nodeCoords = worldDef.isSpace
        ? [[-110, 65, -90], [125, 80, -110], [0, 110, -190]]
        : [[-65, 16, -65], [72, 18, -58], [0, 24, -125]];

      nodeCoords.forEach((coords, idx) => {
        const nodeMesh = resolveAssetClone('space_station_relay') || buildProceduralRelayNode();
        nodeMesh.position.set(coords[0], coords[1], coords[2]);
        nodeMesh.scale.setScalar(worldDef.isSpace ? 1.8 : 1.15);
        vistaGroup.add(nodeMesh);

        // Tactical status halo around node
        const haloMat = new THREE.MeshBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
        const halo = new THREE.Mesh(new THREE.RingGeometry(6.5, 7.6, 24), haloMat);
        halo.rotation.x = Math.PI / 2;
        nodeMesh.add(halo);

        record.nodes.push({
          id: 'node-' + idx,
          index: idx,
          mesh: nodeMesh,
          halo,
          haloMat,
          beaconRing: nodeMesh.getObjectByName('Beacon_Ring'),
          hp: 100,
          maxHp: 100,
          captureProgress: 0,
          cleared: false,
          dispositionColor: 0xff3355
        });
      });

      const intCount = worldId === 'obsidian' || worldId === 'singularity' ? 4 : 3;
      for (let i = 0; i < intCount; i++) {
        const intMesh = resolveAssetClone('enemy_interceptor') || buildProceduralInterceptor();
        const ang = (i / intCount) * Math.PI * 2;
        const rad = worldDef.isSpace ? 120 : 85;
        const iy = worldDef.isSpace ? (70 + i * 16) : (32 + i * 8);
        intMesh.position.set(Math.cos(ang) * rad, iy, Math.sin(ang) * rad - 40);
        intMesh.scale.setScalar(worldDef.isSpace ? 1.6 : 1.2);
        vistaGroup.add(intMesh);

        record.interceptors.push({
          id: 'interceptor-' + i,
          mesh: intMesh,
          center: new THREE.Vector3(0, iy, -50),
          radius: rad,
          angle: ang,
          speed: 0.45 + i * 0.1,
          hp: 80,
          maxHp: 80,
          alive: true,
          fireCooldown: 2.5 + i * 1.1
        });
      }
    }

    state.vistas[worldId] = record;
    return record;
  }

  function showVistaForWorld(worldId) {
    Object.keys(state.vistas).forEach((id) => {
      const v = state.vistas[id];
      if (v && v.group) v.group.visible = (id === worldId);
    });
    if (!state.vistas[worldId]) {
      buildWorldVista(worldId);
    }
    const active = state.vistas[worldId];
    if (active && active.group) active.group.visible = true;
  }

  // ============================================================
  // TAKEOVER LOGIC & COMBAT INTEGRATION
  // ============================================================
  function syncTakeoverProgress(worldId) {
    const tk = state.takeovers[worldId];
    const worldDef = EXPANDED_WORLDS[worldId];
    if (!tk || !worldDef || !worldDef.contested) return;

    if (tk.disposition) {
      tk.progress = 100;
      return;
    }

    // Trigger mid-takeover neutron star instability at >= 45%
    if (tk.progress >= 45 && !tk.instabilityTriggered) {
      tk.instabilityTriggered = true;
      if (AS.hazard && typeof AS.hazard.triggerTakeoverInstability === 'function') {
        AS.hazard.triggerTakeoverInstability(worldId);
      }
    }

    if (tk.progress >= 100) {
      tk.progress = 100;
      if (AS.story && typeof AS.story.recordEvent === 'function') {
        AS.story.recordEvent('TAKEOVER_READY', { worldId });
      }
      openTakeoverDecisionModal(worldId);
    }
    updateTakeoverHUD();
    renderPlanetsModal(state.currentFilter);
  }

  function markNodeCleared(worldId, node, mode) {
    if (!node || node.cleared) return;
    node.cleared = true;
    node.hp = 0;

    if (node.haloMat) node.haloMat.color.setHex(0x00ff88);
    if (node.beaconRing && node.beaconRing.material) {
      node.beaconRing.material.color.setHex(0x00ff88);
    }

    const tk = state.takeovers[worldId];
    if (tk) {
      if (mode === 'destroyed') tk.nodesDestroyed = Math.min(3, tk.nodesDestroyed + 1);
      tk.nodesCaptured[node.index] = true;
      const clearedCount = tk.nodesCaptured.filter(Boolean).length;
      tk.progress = Math.min(100, Math.max(tk.progress, clearedCount >= 3 ? 100 : clearedCount * 34));
    }

    if (state.ctx && state.ctx.gameState) {
      state.ctx.gameState.tokens = (state.ctx.gameState.tokens || 0) + 100;
      const tokEl = document.getElementById('hud-tokens');
      if (tokEl) tokEl.textContent = state.ctx.gameState.tokens.toLocaleString();
    }
    if (state.ctx && state.ctx.refs && state.ctx.refs.cyberAudio) {
      try { state.ctx.refs.cyberAudio.playLootChime(); } catch (e) {}
    }

    if (AS.hazard && typeof AS.hazard.pushComms === 'function') {
      AS.hazard.pushComms(
        'TACTICAL',
        'SECTOR RELAY ' + (node.index + 1) + '/3 SECURED (' + (mode === 'destroyed' ? 'NEUTRALIZED' : 'CAPTURED') + ').'
      );
    }

    syncTakeoverProgress(worldId);
  }

  function handleProjectileHit(pos, radius, damage) {
    if (!pos || !state.ctx || !state.ctx.gameState) return false;
    const worldId = state.ctx.gameState.currentWorld || 'earth';
    const vista = state.vistas[worldId];
    if (!vista) return false;

    const hitRad = radius || 2.0;
    const dmg = damage || 32;

    // Check Defense Nodes
    for (let i = 0; i < vista.nodes.length; i++) {
      const node = vista.nodes[i];
      if (node.cleared || !node.mesh) continue;
      const d = pos.distanceTo(node.mesh.position);
      if (d <= 11.5 + hitRad) {
        node.hp = Math.max(0, node.hp - dmg);
        if (node.hp <= 0) {
          markNodeCleared(worldId, node, 'destroyed');
        } else if (node.haloMat) {
          node.haloMat.color.setHex(0xffaa00);
        }
        return true;
      }
    }

    // Check Enemy Interceptors
    for (let j = 0; j < vista.interceptors.length; j++) {
      const enemy = vista.interceptors[j];
      if (!enemy.alive || !enemy.mesh) continue;
      const d = pos.distanceTo(enemy.mesh.position);
      if (d <= 8.5 + hitRad) {
        enemy.hp = Math.max(0, enemy.hp - dmg);
        if (enemy.hp <= 0) {
          enemy.alive = false;
          enemy.mesh.visible = false;
          const tk = state.takeovers[worldId];
          if (tk && !tk.disposition) {
            tk.interceptorsCleared += 1;
            tk.progress = Math.min(100, tk.progress + 12);
          }
          if (state.ctx.gameState) {
            state.ctx.gameState.tokens = (state.ctx.gameState.tokens || 0) + 60;
            const tokEl = document.getElementById('hud-tokens');
            if (tokEl) tokEl.textContent = state.ctx.gameState.tokens.toLocaleString();
          }
          syncTakeoverProgress(worldId);
        }
        return true;
      }
    }
    return false;
  }

  function interactTakeover() {
    if (!state.ctx || !state.ctx.gameState) return;
    const worldId = state.ctx.gameState.currentWorld || 'earth';
    const tk = state.takeovers[worldId];
    const worldDef = EXPANDED_WORLDS[worldId];
    if (!tk || !worldDef) return;

    if (!worldDef.contested) {
      if (AS.hazard && typeof AS.hazard.pushComms === 'function') {
        AS.hazard.pushComms('INFO', worldDef.shortName + ' is already secured under Allied control.');
      }
      return;
    }

    if (tk.progress >= 100 && !tk.disposition) {
      openTakeoverDecisionModal(worldId);
      return;
    }

    const vista = state.vistas[worldId];
    const pPos = state.ctx.player && state.ctx.player.pos;
    if (!vista || !pPos) return;

    // Capture nearest uncleared node if within range (or capture next available if in starship tactical pass)
    let nearest = null;
    let bestDist = Infinity;
    vista.nodes.forEach((n) => {
      if (n.cleared) return;
      const d = pPos.distanceTo(n.mesh.position);
      if (d < bestDist) {
        bestDist = d;
        nearest = n;
      }
    });

    const maxRange = state.ctx.gameState.flightMode === 'starship' ? 65 : 28;
    if (nearest && bestDist <= maxRange) {
      markNodeCleared(worldId, nearest, 'captured');
    } else if (nearest && AS.hazard && typeof AS.hazard.pushComms === 'function') {
      AS.hazard.pushComms(
        'TACTICAL',
        'Approach Relay ' + (nearest.index + 1) + ' (' + Math.round(bestDist) + 'm away) or fire weapons to neutralize.'
      );
    }
  }

  function completeTakeover(worldId, disposition) {
    const id = worldId || (state.ctx && state.ctx.gameState ? state.ctx.gameState.currentWorld : 'mars');
    const tk = state.takeovers[id];
    const validDispositions = ['CONQUER', 'LIBERATE', 'HARVEST_CORE'];
    const choice = validDispositions.indexOf(disposition) >= 0 ? disposition : 'CONQUER';
    if (!tk) return null;

    tk.progress = 100;
    tk.nodesCaptured = [true, true, true];
    tk.disposition = choice;
    tk.status = choice === 'CONQUER' ? 'CONQUERED' : (choice === 'LIBERATE' ? 'ALLIED' : 'HARVESTED');

    const vista = state.vistas[id];
    if (vista) {
      const colHex = choice === 'CONQUER' ? 0xff4466 : (choice === 'LIBERATE' ? 0x00ff88 : 0xffcc00);
      vista.nodes.forEach((n) => {
        n.cleared = true;
        if (n.haloMat) n.haloMat.color.setHex(colHex);
      });
    }

    if (state.ctx && state.ctx.gameState) {
      const bonus = choice === 'CONQUER' ? 350 : (choice === 'LIBERATE' ? 250 : 500);
      state.ctx.gameState.tokens = (state.ctx.gameState.tokens || 0) + bonus;
      const tokEl = document.getElementById('hud-tokens');
      if (tokEl) tokEl.textContent = state.ctx.gameState.tokens.toLocaleString();

      if (choice === 'HARVEST_CORE') {
        if (AS.hazard && typeof AS.hazard.setShield === 'function') {
          AS.hazard.setShield(100);
        } else {
          state.ctx.gameState.shield = 100;
        }
      }
    }

    closeTakeoverDecisionModal();
    updateTakeoverHUD();
    renderPlanetsModal(state.currentFilter);

    if (AS.story && typeof AS.story.recordEvent === 'function') {
      AS.story.recordEvent('PLANET_TAKEOVER', { worldId: id, disposition: choice, takeover: Object.assign({}, tk) });
    }
    return Object.assign({}, tk);
  }

  function resetTakeovers() {
    initTakeovers();
    Object.keys(state.vistas).forEach((id) => {
      const v = state.vistas[id];
      const w = EXPANDED_WORLDS[id];
      if (!v || !w) return;
      v.nodes.forEach((n) => {
        n.cleared = !w.contested;
        n.hp = n.maxHp;
        n.captureProgress = 0;
        if (n.haloMat) n.haloMat.color.setHex(w.contested ? 0xff3355 : 0x00ff88);
      });
      v.interceptors.forEach((e) => {
        e.alive = true;
        e.hp = e.maxHp;
        if (e.mesh) e.mesh.visible = true;
      });
    });
    updateTakeoverHUD();
    renderPlanetsModal(state.currentFilter);
  }

  // ============================================================
  // UI & HUD RENDERING (#modal-planets, #takeover-hud, #takeover-decision-modal)
  // ============================================================
  function bindModalEvents() {
    if (state.modalBound) return;
    state.modalBound = true;

    const mapBtn = (id, handler) => {
      const el = document.getElementById(id);
      if (el && !el._astroBound) {
        el._astroBound = true;
        el.addEventListener('click', handler);
      }
    };

    mapBtn('btn-takeover-conquer', () => completeTakeover(state.activeDecisionWorld, 'CONQUER'));
    mapBtn('btn-takeover-liberate', () => completeTakeover(state.activeDecisionWorld, 'LIBERATE'));
    mapBtn('btn-takeover-harvest', () => completeTakeover(state.activeDecisionWorld, 'HARVEST_CORE'));
    mapBtn('btn-takeover-close', closeTakeoverDecisionModal);
    mapBtn('btn-command-takeover', () => {
      const wid = state.ctx && state.ctx.gameState ? state.ctx.gameState.currentWorld : 'mars';
      const tk = state.takeovers[wid];
      if (tk && tk.progress >= 100 && !tk.disposition) openTakeoverDecisionModal(wid);
      else interactTakeover();
    });

    ['all', 'sol', 'kepler186', 'velapulsar'].forEach((sysKey) => {
      mapBtn('ptab-' + sysKey, () => {
        state.currentFilter = sysKey;
        renderPlanetsModal(sysKey);
      });
    });
  }

  function openTakeoverDecisionModal(worldId) {
    bindModalEvents();
    const id = worldId || (state.ctx && state.ctx.gameState ? state.ctx.gameState.currentWorld : 'mars');
    state.activeDecisionWorld = id;
    const worldDef = EXPANDED_WORLDS[id];
    const modal = document.getElementById('takeover-decision-modal');
    if (!modal) return;

    const titleEl = document.getElementById('takeover-decision-world');
    if (titleEl && worldDef) titleEl.textContent = worldDef.name + ' // SECTOR SECURED';
    const descEl = document.getElementById('takeover-decision-desc');
    if (descEl && worldDef) {
      descEl.textContent = 'All defense relays neutralized in ' + worldDef.shortName +
        '. Select strategic fleet disposition to shape the galactic campaign.';
    }
    if (document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (e) {}
    }
    modal.classList.add('visible');
    modal.style.display = 'flex';
  }

  function closeTakeoverDecisionModal() {
    const modal = document.getElementById('takeover-decision-modal');
    if (modal) {
      modal.classList.remove('visible');
      modal.style.display = 'none';
    }
  }

  function updateTakeoverHUD() {
    const hud = document.getElementById('takeover-hud');
    if (!hud || !state.ctx || !state.ctx.gameState) return;

    const wid = state.ctx.gameState.currentWorld || 'earth';
    const worldDef = EXPANDED_WORLDS[wid];
    const tk = state.takeovers[wid];
    if (!worldDef || !tk) return;

    const nameEl = document.getElementById('takeover-world-name');
    if (nameEl) nameEl.textContent = worldDef.shortName;

    const fillEl = document.getElementById('takeover-progress-fill');
    if (fillEl) fillEl.style.width = Math.round(tk.progress) + '%';

    const txtEl = document.getElementById('takeover-progress-text');
    if (txtEl) txtEl.textContent = Math.round(tk.progress) + '%';

    const statusEl = document.getElementById('takeover-status-badge');
    if (statusEl) {
      statusEl.textContent = tk.status;
      statusEl.dataset.status = tk.status;
    }

    for (let i = 0; i < 3; i++) {
      const pip = document.getElementById('tnode-' + i);
      if (pip) {
        const done = !!tk.nodesCaptured[i];
        pip.classList.toggle('captured', done);
        pip.style.background = done ? '#00ff88' : 'rgba(255, 51, 85, 0.35)';
        pip.style.borderColor = done ? '#00ff88' : '#ff3355';
      }
    }

    const cmdBtn = document.getElementById('btn-command-takeover');
    if (cmdBtn) {
      if (!worldDef.contested) {
        cmdBtn.textContent = 'SECTOR ALLIED';
        cmdBtn.disabled = true;
      } else if (tk.disposition) {
        cmdBtn.textContent = 'SECTOR ' + tk.status;
        cmdBtn.disabled = true;
      } else if (tk.progress >= 100) {
        cmdBtn.textContent = '[T] COMMAND SECTOR';
        cmdBtn.disabled = false;
      } else {
        cmdBtn.textContent = '[T] CAPTURE RELAY';
        cmdBtn.disabled = false;
      }
    }
  }

  function renderPlanetsModal(filterSystem) {
    bindModalEvents();
    const activeFilter = filterSystem || state.currentFilter || 'all';
    state.currentFilter = activeFilter;

    ['all', 'sol', 'kepler186', 'velapulsar'].forEach((sysKey) => {
      const tab = document.getElementById('ptab-' + sysKey);
      if (tab) tab.classList.toggle('active', sysKey === activeFilter);
    });

    const curWorld = (state.ctx && state.ctx.gameState) ? state.ctx.gameState.currentWorld : 'earth';
    const grid = document.getElementById('planets-systems-grid');

    if (grid) {
      grid.innerHTML = '';
      Object.keys(STAR_SYSTEMS).forEach((sysId) => {
        if (activeFilter !== 'all' && activeFilter !== sysId) return;
        const sys = STAR_SYSTEMS[sysId];

        const secHeader = document.createElement('div');
        secHeader.className = 'system-section-header';
        secHeader.style.cssText = 'grid-column: 1 / -1; display:flex; justify-content:space-between; align-items:center; padding:6px 10px; border-left:3px solid ' +
          sys.badgeColor + '; background:rgba(255,255,255,0.04); border-radius:6px; margin-top:4px;';
        secHeader.innerHTML =
          '<span style="font-family:Orbitron,sans-serif; font-size:12px; font-weight:800; color:' + sys.badgeColor + ';">' +
          sys.name + ' // ' + sys.subtitle + '</span>' +
          '<span style="font-size:11px; color:#8fa3b8;">' + (sys.hasNeutronStar ? 'PULSAR HAZARD ACTIVE' : 'STANDARD CORONA') + '</span>';
        grid.appendChild(secHeader);

        sys.worlds.forEach((wid) => {
          const w = EXPANDED_WORLDS[wid];
          const tk = state.takeovers[wid] || { status: 'CONTESTED', progress: 0 };
          const isCurrent = wid === curWorld;

          const card = document.createElement('div');
          card.className = 'planet-card' + (isCurrent ? ' active' : '');
          card.id = 'pcard-' + wid;
          card.style.cssText = 'background:rgba(10,18,32,0.88); border:' +
            (isCurrent ? '2px solid #00f2ff' : '1px solid rgba(255,255,255,0.16)') +
            '; border-radius:12px; padding:14px; cursor:pointer; transition:all 0.2s;';
          card.onclick = function () {
            if (typeof global.warpToWorld === 'function') global.warpToWorld(wid);
            else if (state.ctx && state.ctx.callbacks && typeof state.ctx.callbacks.warpToWorld === 'function') {
              state.ctx.callbacks.warpToWorld(wid);
            }
          };

          const gLabel = (w.gravity / 19.6).toFixed(2) + 'G';
          card.innerHTML =
            '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">' +
              '<span style="font-family:Orbitron,sans-serif; font-size:13px; font-weight:800; color:' + w.themeColor + ';">' + w.shortName + '</span>' +
              '<span style="font-size:10px; background:rgba(0,242,255,0.14); color:#e2f4ff; padding:2px 6px; border-radius:4px; font-weight:700;">' + gLabel + '</span>' +
            '</div>' +
            '<p style="font-size:11px; color:#8fa3b8; line-height:1.45; margin-bottom:10px;">' + w.description + '</p>' +
            '<div style="display:flex; justify-content:space-between; align-items:center; font-size:10px; font-weight:700; margin-bottom:6px;">' +
              '<span style="color:#ffcc44;">SOLAR YIELD: ' + w.solarYield.toFixed(1) + 'x</span>' +
              '<span id="ptakeover-' + wid + '" style="color:' + (tk.status === 'CONTESTED' ? '#ff5577' : '#00ff88') + ';">' + tk.status + ' (' + Math.round(tk.progress) + '%)</span>' +
            '</div>' +
            '<div style="font-size:11px; font-weight:800; display:flex; justify-content:space-between; color:' + (isCurrent ? '#00f2ff' : w.themeColor) + ';">' +
              '<span>' + sys.name + '</span>' +
              '<span id="pstat-' + wid + '">' + (isCurrent ? 'CURRENT WORLD' : 'WARP TRANSIT →') + '</span>' +
            '</div>';
          grid.appendChild(card);
        });
      });
    } else {
      // Fallback update of existing static cards if dynamic container is absent
      Object.keys(EXPANDED_WORLDS).forEach((wid) => {
        const card = document.getElementById('pcard-' + wid);
        const stat = document.getElementById('pstat-' + wid);
        const tkEl = document.getElementById('ptakeover-' + wid);
        const tk = state.takeovers[wid];
        if (card) {
          card.classList.toggle('active', wid === curWorld);
          card.style.border = wid === curWorld ? '2px solid #00f2ff' : '1px solid rgba(255,255,255,0.16)';
        }
        if (stat) stat.textContent = wid === curWorld ? 'CURRENT WORLD' : 'WARP TRANSIT →';
        if (tkEl && tk) tkEl.textContent = tk.status + ' (' + Math.round(tk.progress) + '%)';
      });
    }
  }

  // ============================================================
  // PUBLIC API & LIFECYCLE
  // ============================================================
  const systemsAPI = {
    STAR_SYSTEMS,
    WORLDS: EXPANDED_WORLDS,

    init(ctx) {
      if (!ctx || !ctx.THREE || !ctx.scene) return;
      if (state.ctx === ctx && state.initialized) return;
      state.ctx = ctx;
      state.initialized = true;

      // Merge expanded worlds into dom.html WORLDS registry
      if (ctx.WORLDS) {
        Object.keys(EXPANDED_WORLDS).forEach((id) => {
          const def = EXPANDED_WORLDS[id];
          if (ctx.WORLDS[id]) {
            Object.assign(ctx.WORLDS[id], def);
          } else {
            ctx.WORLDS[id] = def;
          }
        });
      }

      if (!state.rootGroup) {
        state.rootGroup = new ctx.THREE.Group();
        state.rootGroup.name = 'AstroShift_StarSystemsRoot';
        ctx.scene.add(state.rootGroup);
      }

      if (!state.keyBound) {
        state.keyBound = true;
        global.addEventListener('keydown', (e) => {
          if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
          if (e.code === 'KeyT' && !e.repeat) {
            interactTakeover();
          }
        });
      }

      bindModalEvents();
      const startWorld = (ctx.gameState && ctx.gameState.currentWorld) || 'earth';
      showVistaForWorld(startWorld);
      renderPlanetsModal(state.currentFilter);
      updateTakeoverHUD();
    },

    onWarp(worldId, worldDef) {
      if (!state.initialized) return;
      const wid = worldId || (state.ctx && state.ctx.gameState ? state.ctx.gameState.currentWorld : 'earth');
      const nowMs = Date.now();
      if (state.lastWarpKey === wid && nowMs - state.lastWarpTime < 80) return;
      state.lastWarpKey = wid;
      state.lastWarpTime = nowMs;

      const def = EXPANDED_WORLDS[wid] || worldDef;
      showVistaForWorld(wid);

      // Update ground / sky visibility cleanly for new worlds (pyros, cryovela, obsidian, singularity)
      if (state.ctx && state.ctx.refs) {
        const refs = state.ctx.refs;
        const isSpace = !!(def && def.isSpace);
        if (refs.spaceportGroup) refs.spaceportGroup.visible = !isSpace;
        if (refs.roverGroup) refs.roverGroup.visible = !isSpace;
        if (refs.groundMesh) refs.groundMesh.visible = !isSpace;
        if (refs.skyMesh && wid !== 'earth') refs.skyMesh.visible = false;
      }

      // Clear transient enemy bolts on warp
      for (let i = state.enemyBolts.length - 1; i >= 0; i--) {
        const b = state.enemyBolts[i];
        if (b.mesh && state.rootGroup) state.rootGroup.remove(b.mesh);
      }
      state.enemyBolts.length = 0;

      renderPlanetsModal(state.currentFilter);
      updateTakeoverHUD();

      if (AS.story && typeof AS.story.recordEvent === 'function') {
        AS.story.recordEvent('WARP_WORLD', { worldId: wid, systemId: def ? def.systemId : 'sol' });
      }
    },

    tick(delta, now) {
      if (!state.initialized || !state.ctx || !state.ctx.gameState) return;
      if (now !== undefined && state.lastTickStamp === now) return;
      state.lastTickStamp = now;

      const dt = Math.min(delta || 0.016, 0.05);
      const t = (now || performance.now()) * 0.001;
      const wid = state.ctx.gameState.currentWorld || 'earth';
      const vista = state.vistas[wid];

      for (let i = 0; i < state.shaderMaterials.length; i++) {
        const m = state.shaderMaterials[i];
        if (m && m.uniforms && m.uniforms.uTime) m.uniforms.uTime.value = t;
      }

      if (vista) {
        // Keep sun corona facing camera
        if (vista.solarStarGroup && state.ctx.camera) {
          const corona = vista.solarStarGroup.children[1];
          if (corona) corona.lookAt(state.ctx.camera.position);
        }

        // Spin solar relay beacon
        if (vista.solarRelayRing) vista.solarRelayRing.rotation.z += dt * 1.4;
        if (vista.solarRelayCore) vista.solarRelayCore.rotation.y += dt * 1.8;

        // Animate Mothership centrifuge rings
        for (let r = 0; r < vista.mothershipRings.length; r++) {
          const mr = vista.mothershipRings[r];
          mr.obj.rotation.z += mr.speed * dt;
        }

        // Orbit escort corvettes
        for (let c = 0; c < vista.corvettes.length; c++) {
          const cv = vista.corvettes[c];
          cv.angle += cv.speed * dt;
          cv.mesh.position.set(
            cv.center.x + Math.cos(cv.angle) * cv.radius,
            cv.center.y + cv.heightOffset + Math.sin(t + c) * 4,
            cv.center.z + Math.sin(cv.angle) * cv.radius
          );
          cv.mesh.rotation.y = -cv.angle;
        }

        // Tumble asteroids
        for (let a = 0; a < vista.asteroids.length; a++) {
          const ast = vista.asteroids[a];
          ast.mesh.rotation.x += ast.rx * dt;
          ast.mesh.rotation.y += ast.ry * dt;
        }

        // Animate Defense Nodes & proximity capture
        const pPos = state.ctx.player && state.ctx.player.pos;
        const captureRad = state.ctx.gameState.flightMode === 'starship' ? 28 : 14;
        for (let n = 0; n < vista.nodes.length; n++) {
          const node = vista.nodes[n];
          if (node.beaconRing) node.beaconRing.rotation.z += dt * 2.2;
          if (!node.cleared && pPos && node.mesh) {
            const d = pPos.distanceTo(node.mesh.position);
            if (d <= captureRad) {
              node.captureProgress += dt * 45;
              if (node.captureProgress >= 100) {
                markNodeCleared(wid, node, 'captured');
              }
            }
          }
        }

        // Patrol Enemy Interceptors & light combat fire
        for (let e = 0; e < vista.interceptors.length; e++) {
          const en = vista.interceptors[e];
          if (!en.alive || !en.mesh) continue;
          en.angle += en.speed * dt;
          en.mesh.position.set(
            en.center.x + Math.cos(en.angle) * en.radius,
            en.center.y + Math.sin(t * 1.5 + e) * 6,
            en.center.z + Math.sin(en.angle) * en.radius
          );
          en.mesh.rotation.y = -en.angle;

          if (pPos && en.mesh.position.distanceTo(pPos) < 160) {
            en.fireCooldown -= dt;
            if (en.fireCooldown <= 0) {
              en.fireCooldown = 3.2 + Math.random() * 1.8;
              const THREE = global.THREE;
              const bolt = new THREE.Mesh(
                new THREE.SphereGeometry(0.45, 6, 6),
                new THREE.MeshBasicMaterial({ color: 0xff2255 })
              );
              bolt.position.copy(en.mesh.position);
              const dir = pPos.clone().sub(en.mesh.position).normalize();
              state.rootGroup.add(bolt);
              state.enemyBolts.push({ mesh: bolt, dir, speed: 58, life: 3.0 });
            }
          }
        }

        // Check dom.html projectiles hitting Defense Nodes & Interceptors
        const projArr = (state.ctx.refs && state.ctx.refs.projectiles) || state.ctx.projectiles;
        if (Array.isArray(projArr)) {
          for (let p = 0; p < projArr.length; p++) {
            const pr = projArr[p];
            if (!pr || pr.life <= 0 || !pr.mesh) continue;
            if (handleProjectileHit(pr.mesh.position, 2.0, pr.damage || 35)) {
              pr.life = 0;
            }
          }
        }
      }

      // Update enemy plasma bolts
      const playerPos = state.ctx.player && state.ctx.player.pos;
      for (let b = state.enemyBolts.length - 1; b >= 0; b--) {
        const bolt = state.enemyBolts[b];
        bolt.life -= dt;
        bolt.mesh.position.addScaledVector(bolt.dir, bolt.speed * dt);
        let remove = bolt.life <= 0;
        if (!remove && playerPos && bolt.mesh.position.distanceTo(playerPos) < 3.2) {
          remove = true;
          const gs = state.ctx.gameState;
          if (gs.health > 0) {
            if (gs.shieldActive && gs.shield > 0) {
              const nextShield = Math.max(0, gs.shield - 4);
              if (AS.hazard && typeof AS.hazard.setShield === 'function') AS.hazard.setShield(nextShield);
              else gs.shield = nextShield;
            } else {
              gs.health = Math.max(10, gs.health - 4);
              const fh = document.getElementById('fill-health');
              const lh = document.getElementById('label-health');
              if (fh) fh.style.width = gs.health + '%';
              if (lh) lh.textContent = Math.round(gs.health) + '%';
            }
          }
        }
        if (remove) {
          if (bolt.mesh.geometry && typeof bolt.mesh.geometry.dispose === 'function') bolt.mesh.geometry.dispose();
          if (bolt.mesh.material && typeof bolt.mesh.material.dispose === 'function') bolt.mesh.material.dispose();
          state.rootGroup.remove(bolt.mesh);
          state.enemyBolts.splice(b, 1);
        }
      }

      state.hudTimer += dt;
      if (state.hudTimer >= 0.15) {
        state.hudTimer = 0;
        updateTakeoverHUD();
      }
    },

    getWorldDef(worldId) {
      return EXPANDED_WORLDS[worldId] || null;
    },

    getTakeoverState(worldId) {
      return state.takeovers[worldId] ? Object.assign({}, state.takeovers[worldId]) : null;
    },

    getAllTakeovers() {
      const out = {};
      Object.keys(state.takeovers).forEach((k) => {
        out[k] = Object.assign({}, state.takeovers[k]);
      });
      return out;
    },

    getCampaignCounts() {
      let conquered = 0;
      let allied = 0;
      let harvested = 0;
      let contestedCompleted = 0;
      Object.keys(state.takeovers).forEach((id) => {
        const w = EXPANDED_WORLDS[id];
        const tk = state.takeovers[id];
        if (!w || !tk || !w.contested) return;
        if (tk.status === 'CONQUERED') { conquered++; contestedCompleted++; }
        else if (tk.status === 'ALLIED') { allied++; contestedCompleted++; }
        else if (tk.status === 'HARVESTED') { harvested++; contestedCompleted++; }
      });
      return { conquered, allied, harvested, contestedCompleted };
    },

    getSolarTargetWorldPos(worldId) {
      const wid = worldId || (state.ctx && state.ctx.gameState ? state.ctx.gameState.currentWorld : 'earth');
      const vista = state.vistas[wid];
      if (vista && vista.solarStarGroup) return vista.solarStarGroup.position.clone();
      const def = EXPANDED_WORLDS[wid];
      if (def && def.sunPos && global.THREE) return new global.THREE.Vector3(def.sunPos[0], def.sunPos[1], def.sunPos[2]);
      return null;
    },

    getSolarRelayWorldPos(worldId) {
      const wid = worldId || (state.ctx && state.ctx.gameState ? state.ctx.gameState.currentWorld : 'earth');
      const vista = state.vistas[wid];
      if (vista && vista.solarRelayPos) return vista.solarRelayPos.clone();
      const def = EXPANDED_WORLDS[wid];
      if (def && def.solarRelayPos && global.THREE) {
        return new global.THREE.Vector3(def.solarRelayPos[0], def.solarRelayPos[1], def.solarRelayPos[2]);
      }
      return null;
    },

    getRadarTargets(worldId) {
      const wid = worldId || (state.ctx && state.ctx.gameState ? state.ctx.gameState.currentWorld : 'earth');
      const vista = state.vistas[wid];
      const targets = [];
      if (!vista) return targets;
      if (vista.solarRelayPos) {
        targets.push({ x: vista.solarRelayPos.x, y: vista.solarRelayPos.y, z: vista.solarRelayPos.z, color: '#ffcc00', label: 'SOLAR RELAY', type: 'solar' });
      }
      vista.nodes.forEach((n) => {
        if (!n.cleared && n.mesh) {
          targets.push({ x: n.mesh.position.x, y: n.mesh.position.y, z: n.mesh.position.z, color: '#ff3366', label: n.id.toUpperCase(), type: 'node' });
        }
      });
      vista.interceptors.forEach((e) => {
        if (e.alive && e.mesh) {
          targets.push({ x: e.mesh.position.x, y: e.mesh.position.y, z: e.mesh.position.z, color: '#ff7700', label: 'INTERCEPTOR', type: 'enemy' });
        }
      });
      return targets;
    },

    handleProjectileHit,
    interactTakeover,
    completeTakeover,
    resetTakeovers,
    openTakeoverDecisionModal,
    closeTakeoverDecisionModal,
    renderPlanetsModal,
    updateTakeoverHUD
  };

  AS.systems = systemsAPI;
  AS.debug.completeTakeover = completeTakeover;

  AS._registerHook('init', function (ctx) { systemsAPI.init(ctx); });
  AS._registerHook('tick', function (delta, now) { systemsAPI.tick(delta, now); });
  AS._registerHook('onWarp', function (worldId, worldDef) { systemsAPI.onWarp(worldId, worldDef); });
})(typeof window !== 'undefined' ? window : globalThis);
