(function () {
  'use strict';

  const AS = window.AstroShift = window.AstroShift || {};
  AS.version = AS.version || '2.0.0';
  AS.assetsStatus = AS.assetsStatus || { total: 0, loaded: 0, failed: [], models: {}, ready: false };
  AS.debug = AS.debug || {};
  AS._hooks = AS._hooks || { init: [], tick: [], onWarp: [] };
  AS._registerHook = AS._registerHook || function (phase, fn) {
    if (typeof fn === 'function' && AS._hooks[phase] && AS._hooks[phase].indexOf(fn) === -1) {
      AS._hooks[phase].push(fn);
    }
  };

  const MODEL_CATALOG = [
    { key: 'mothership_aegis', file: 'assets/astroshift/models/mothership_aegis.glb' },
    { key: 'starfighter_vanguard', file: 'assets/astroshift/models/starfighter_vanguard.glb' },
    { key: 'escort_corvette', file: 'assets/astroshift/models/escort_corvette.glb' },
    { key: 'enemy_interceptor', file: 'assets/astroshift/models/enemy_interceptor.glb' },
    { key: 'space_station_relay', file: 'assets/astroshift/models/space_station_relay.glb' },
    { key: 'neutron_star_core', file: 'assets/astroshift/models/neutron_star_core.glb' },
    { key: 'planet_orbital_pack', file: 'assets/astroshift/models/planet_orbital_pack.glb' },
    { key: 'asteroid_pack', file: 'assets/astroshift/models/asteroid_pack.glb' }
  ];

  class AssetLoader {
    constructor() {
      this.ctx = null;
      this.THREE = null;
      this.scene = null;
      this.templates = {};
      this.waiters = {};
      this.spawnedInstances = [];
      this.localTextures = null;
      this._preloading = false;
      this._preloadPromise = null;
    }

    init(ctx) {
      this.ctx = ctx || {};
      this.THREE = this.ctx.THREE || window.THREE;
      this.scene = this.ctx.scene || null;
      this.getLocalPBRTextures();
      this.preloadAll();
    }

    _getEnvMap() {
      if (AS.shaders && AS.shaders.envMapEnabled && AS.shaders.envMap) {
        return AS.shaders.envMap;
      }
      if (this.scene && this.scene.environment) {
        return this.scene.environment;
      }
      return null;
    }

    _processLoadedScene(root) {
      const envMap = this._getEnvMap();
      const envEnabled = AS.shaders ? AS.shaders.envMapEnabled : !!envMap;
      const nodes = [];
      let meshCount = 0;

      root.traverse((obj) => {
        if (obj.name) nodes.push(obj.name);
        if (!obj.isMesh) return;
        meshCount++;

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        let isTranslucent = false;

        mats.forEach((mat) => {
          if (!mat) return;
          if (mat.transparent && mat.opacity < 0.85) isTranslucent = true;
          if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
            if (!mat.userData) mat.userData = {};
            if (mat.roughness !== undefined) {
              mat.roughness = Math.max(0.08, Math.min(0.95, mat.roughness));
            }
            if (mat.metalness !== undefined) {
              mat.metalness = Math.max(0.0, Math.min(0.98, mat.metalness));
            }
            const baseEnv = Math.max(mat.envMapIntensity !== undefined ? mat.envMapIntensity : 1.0, 1.25);
            mat.userData.baseEnvIntensity = baseEnv;
            mat.envMap = envEnabled ? envMap : null;
            mat.envMapIntensity = envEnabled ? baseEnv : 0.0;
            mat.needsUpdate = true;
          }
        });

        obj.castShadow = !isTranslucent;
        obj.receiveShadow = true;
      });

      return { meshCount: meshCount, nodes: nodes };
    }

    _buildProceduralFallback(key) {
      const THREE = this.THREE || window.THREE;
      const group = new THREE.Group();
      group.name = key + '_procedural';
      const hullMat = new THREE.MeshStandardMaterial({ color: 0x8b9bb4, metalness: 0.85, roughness: 0.28 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x263244, metalness: 0.78, roughness: 0.42 });
      const copperMat = new THREE.MeshStandardMaterial({ color: 0xd97736, metalness: 0.88, roughness: 0.32 });
      const glowCyan = new THREE.MeshBasicMaterial({ color: 0x00f2ff });
      const glowRed = new THREE.MeshBasicMaterial({ color: 0xff3355 });

      if (key === 'mothership_aegis') {
        const hull = new THREE.Mesh(new THREE.BoxGeometry(22, 12, 76), hullMat);
        hull.position.set(0, 0, -24);
        group.add(hull);
        const spine = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 92), copperMat);
        spine.position.set(0, 0, 18);
        group.add(spine);
        ['Ring_01', 'Ring_02', 'Ring_03'].forEach((rName, idx) => {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(24, 2.2, 12, 36), hullMat);
          ring.name = rName;
          ring.position.set(0, 0, -6 + idx * 24);
          group.add(ring);
        });
        const shieldAnchor = new THREE.Object3D();
        shieldAnchor.name = 'Shield_Anchor';
        group.add(shieldAnchor);
      } else if (key === 'starfighter_vanguard') {
        const body = new THREE.Mesh(new THREE.ConeGeometry(1.4, 12, 6), hullMat);
        body.rotation.x = -Math.PI / 2;
        group.add(body);
        const wingL = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.25, 3.2), darkMat);
        wingL.position.set(-3.4, 0, 1.4);
        group.add(wingL);
        const wingR = wingL.clone();
        wingR.position.x = 3.4;
        group.add(wingR);
        const tL = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 1.4, 10), glowCyan);
        tL.name = 'Thruster_L';
        tL.rotation.x = Math.PI / 2;
        tL.position.set(-1.1, 0, 5.8);
        group.add(tL);
        const tR = tL.clone();
        tR.name = 'Thruster_R';
        tR.position.x = 1.1;
        group.add(tR);
      } else if (key === 'escort_corvette') {
        const main = new THREE.Mesh(new THREE.BoxGeometry(6, 4.5, 22), hullMat);
        main.name = 'Hull_Main';
        group.add(main);
        const turret = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 8), darkMat);
        turret.name = 'Turret_Top';
        turret.position.y = 2.8;
        group.add(turret);
      } else if (key === 'enemy_interceptor') {
        const main = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 0), darkMat);
        main.name = 'Hull_Main';
        group.add(main);
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 10), glowRed);
        core.name = 'Core_Red';
        group.add(core);
      } else if (key === 'space_station_relay') {
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.4, 24, 12), hullMat);
        spire.name = 'Core_Spire';
        group.add(spire);
        const beacon = new THREE.Mesh(new THREE.TorusGeometry(9, 0.5, 8, 28), glowCyan);
        beacon.name = 'Beacon_Ring';
        beacon.rotation.x = Math.PI / 2;
        group.add(beacon);
      } else if (key === 'neutron_star_core') {
        const core = new THREE.Mesh(new THREE.SphereGeometry(12, 24, 24), glowCyan);
        core.name = 'Core_Sphere';
        group.add(core);
        const mag1 = new THREE.Mesh(new THREE.TorusGeometry(24, 0.8, 8, 36), glowCyan);
        mag1.name = 'Mag_Ring_01';
        mag1.rotation.x = Math.PI / 3;
        group.add(mag1);
      } else if (key === 'planet_orbital_pack') {
        const defs = [
          ['Earth_Hero', 0x2266cc],
          ['Mars_Hero', 0xb84a27],
          ['Nebula_Hero', 0x7733cc],
          ['Pyros_Hero', 0xff5511],
          ['CryoVela_Hero', 0x88ddff],
          ['Obsidian_Hero', 0x33384a]
        ];
        defs.forEach(([n, col]) => {
          const p = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 24), new THREE.MeshStandardMaterial({ color: col, roughness: 0.72, metalness: 0.12 }));
          p.name = n;
          group.add(p);
        });
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.35, 2.15, 48), new THREE.MeshStandardMaterial({ color: 0xaad8ff, side: THREE.DoubleSide, transparent: true, opacity: 0.65 }));
        ring.name = 'Planetary_Ring';
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
      } else if (key === 'asteroid_pack') {
        ['Asteroid_A', 'Asteroid_B', 'Asteroid_C'].forEach((n, idx) => {
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1 + idx * 0.2, 1), darkMat);
          rock.name = n;
          group.add(rock);
        });
      }

      return group;
    }

    preloadAll(onComplete) {
      if (this._preloadPromise) {
        if (typeof onComplete === 'function') {
          this._preloadPromise.then(onComplete);
        }
        return this._preloadPromise;
      }

      const THREE = this.THREE || window.THREE;
      AS.assetsStatus.total = MODEL_CATALOG.length;
      AS.assetsStatus.loaded = 0;
      AS.assetsStatus.failed = [];
      AS.assetsStatus.models = {};
      AS.assetsStatus.ready = false;

      const isFileProto = (typeof window !== 'undefined' && window.location && window.location.protocol === 'file:');
      const hasGLTFLoader = THREE && typeof THREE.GLTFLoader === 'function';

      if (isFileProto || !hasGLTFLoader) {
        this._preloadPromise = Promise.resolve().then(() => {
          MODEL_CATALOG.forEach((entry) => {
            const fallback = this._buildProceduralFallback(entry.key);
            const info = this._processLoadedScene(fallback);
            this.templates[entry.key] = fallback;
            AS.assetsStatus.loaded++;
            AS.assetsStatus.models[entry.key] = {
              meshCount: info.meshCount,
              nodes: info.nodes,
              sizeKB: 0,
              source: 'procedural'
            };
            this._notifyWaiters(entry.key);
          });
          AS.assetsStatus.ready = true;
          if (typeof onComplete === 'function') onComplete(AS.assetsStatus);
          return AS.assetsStatus;
        });
        return this._preloadPromise;
      }

      const loader = new THREE.GLTFLoader();
      const promises = MODEL_CATALOG.map((entry) => new Promise((resolve) => {
        let lastSizeKB = 0;
        loader.load(
          entry.file,
          (gltf) => {
            const root = (gltf && gltf.scene) ? gltf.scene : null;
            if (!root) {
              AS.assetsStatus.failed.push(entry.key);
              const fb = this._buildProceduralFallback(entry.key);
              const fbInfo = this._processLoadedScene(fb);
              this.templates[entry.key] = fb;
              AS.assetsStatus.models[entry.key] = { meshCount: 0, nodes: fbInfo.nodes, sizeKB: lastSizeKB, source: 'failed' };
              this._notifyWaiters(entry.key);
              resolve();
              return;
            }

            const info = this._processLoadedScene(root);
            if (info.meshCount <= 0) {
              AS.assetsStatus.failed.push(entry.key);
            }
            this.templates[entry.key] = root;
            AS.assetsStatus.loaded++;
            AS.assetsStatus.models[entry.key] = {
              meshCount: info.meshCount,
              nodes: info.nodes,
              sizeKB: lastSizeKB,
              source: 'glb'
            };
            this._notifyWaiters(entry.key);
            resolve();
          },
          (xhr) => {
            if (xhr && xhr.loaded) {
              lastSizeKB = Math.round((xhr.total || xhr.loaded) / 1024);
            }
          },
          (err) => {
            console.warn('[AstroShift.assets] Failed to load model ' + entry.key + ':', err);
            AS.assetsStatus.failed.push(entry.key);
            const fb = this._buildProceduralFallback(entry.key);
            const fbInfo = this._processLoadedScene(fb);
            this.templates[entry.key] = fb;
            AS.assetsStatus.models[entry.key] = {
              meshCount: fbInfo.meshCount,
              nodes: fbInfo.nodes,
              sizeKB: 0,
              source: 'fallback'
            };
            this._notifyWaiters(entry.key);
            resolve();
          }
        );
      }));

      this._preloadPromise = Promise.all(promises).then(() => {
        AS.assetsStatus.ready = true;
        if (typeof onComplete === 'function') onComplete(AS.assetsStatus);
        return AS.assetsStatus;
      });

      return this._preloadPromise;
    }

    _notifyWaiters(key) {
      const list = this.waiters[key];
      if (!list || !list.length) return;
      this.waiters[key] = [];
      list.forEach((item) => {
        try {
          item.cb(this.cloneModel(key, item.subNodeName));
        } catch (err) {
          console.error('[AstroShift.assets] loadModel callback error:', err);
        }
      });
    }

    _cloneWithIsolatedMaterials(sourceObj) {
      const clone = sourceObj.clone(true);
      const envMap = this._getEnvMap();
      const envEnabled = AS.shaders ? AS.shaders.envMapEnabled : !!envMap;

      clone.traverse((node) => {
        if (!node.isMesh) return;
        if (Array.isArray(node.material)) {
          node.material = node.material.map((m) => (m && typeof m.clone === 'function' ? m.clone() : m));
        } else if (node.material && typeof node.material.clone === 'function') {
          node.material = node.material.clone();
        }
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach((mat) => {
          if (mat && (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) {
            const baseEnv = (mat.userData && mat.userData.baseEnvIntensity !== undefined)
              ? mat.userData.baseEnvIntensity
              : Math.max(mat.envMapIntensity !== undefined ? mat.envMapIntensity : 1.0, 1.25);
            mat.userData = Object.assign({}, mat.userData, { baseEnvIntensity: baseEnv });
            mat.envMap = envEnabled ? envMap : null;
            mat.envMapIntensity = envEnabled ? baseEnv : 0.0;
            mat.needsUpdate = true;
          }
        });
      });
      return clone;
    }

    cloneModel(name, subNodeName) {
      const tpl = this.templates[name];
      if (!tpl) return null;

      let source = tpl;
      if (subNodeName) {
        let found = tpl.getObjectByName(subNodeName);
        if (!found) {
          const lower = subNodeName.toLowerCase();
          tpl.traverse((child) => {
            if (!found && child.name && child.name.toLowerCase().indexOf(lower) !== -1) {
              found = child;
            }
          });
        }
        if (found) {
          source = found;
        }
      }

      const cloned = this._cloneWithIsolatedMaterials(source);
      if (subNodeName && source !== tpl) {
        cloned.position.set(0, 0, 0);
      }
      this.spawnedInstances.push(cloned);
      return cloned;
    }

    getModel(name, subNodeName) {
      return this.cloneModel(name, subNodeName);
    }

    loadModel(name, callback, subNodeName) {
      if (typeof callback !== 'function') return;
      if (this.templates[name]) {
        callback(this.cloneModel(name, subNodeName));
        return;
      }
      if (!this.waiters[name]) this.waiters[name] = [];
      this.waiters[name].push({ cb: callback, subNodeName: subNodeName });
      if (!this._preloadPromise) {
        this.preloadAll();
      }
    }

    refreshEnvironment(envMap, intensity) {
      const targetEnv = envMap !== undefined ? envMap : this._getEnvMap();
      const applyRoot = (root) => {
        if (!root) return;
        root.traverse((obj) => {
          if (!obj.isMesh || !obj.material) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((mat) => {
            if (mat && (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) {
              const baseEnv = (mat.userData && mat.userData.baseEnvIntensity !== undefined)
                ? mat.userData.baseEnvIntensity
                : 1.25;
              mat.envMap = targetEnv;
              mat.envMapIntensity = targetEnv ? (typeof intensity === 'number' ? intensity : baseEnv) : 0.0;
              mat.needsUpdate = true;
            }
          });
        });
      };

      Object.keys(this.templates).forEach((k) => applyRoot(this.templates[k]));
      this.spawnedInstances.forEach((inst) => applyRoot(inst));
    }

    // Local Procedural Canvas PBR Textures (replaces raw.githubusercontent.com fetches)
    getLocalPBRTextures() {
      if (this.localTextures) return this.localTextures;
      const THREE = this.THREE || window.THREE;
      if (!THREE || typeof document === 'undefined') return null;

      const makePlanetTex = (kind) => {
        const w = 512;
        const h = 256;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');

        if (kind === 'earth') {
          const ocean = ctx.createLinearGradient(0, 0, 0, h);
          ocean.addColorStop(0, '#dbeafe');
          ocean.addColorStop(0.1, '#0c4a6e');
          ocean.addColorStop(0.5, '#075985');
          ocean.addColorStop(0.9, '#0c4a6e');
          ocean.addColorStop(1, '#e0f2fe');
          ctx.fillStyle = ocean;
          ctx.fillRect(0, 0, w, h);

          // Procedural continents & mountain ridges
          for (let i = 0; i < 42; i++) {
            const cx = ((i * 97) % w);
            const cy = 36 + ((i * 53) % (h - 72));
            const rx = 22 + (i % 5) * 11;
            const ry = 14 + (i % 4) * 8;
            ctx.fillStyle = (i % 3 === 0) ? '#2f6f3e' : (i % 3 === 1 ? '#4d7c3f' : '#857048');
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx, ry, (i * 0.4) % Math.PI, 0, Math.PI * 2);
            ctx.fill();
          }

          // Swirl atmospheric cloud bands
          ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
          for (let cl = 0; cl < 55; cl++) {
            const x = (cl * 71) % w;
            const y = 20 + ((cl * 37) % (h - 40));
            ctx.beginPath();
            ctx.ellipse(x, y, 28 + (cl % 4) * 14, 5 + (cl % 3) * 3, 0.12, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (kind === 'mars') {
          const g = ctx.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, '#d8c5ba');
          g.addColorStop(0.12, '#9a3412');
          g.addColorStop(0.5, '#b4441a');
          g.addColorStop(0.88, '#7c2d12');
          g.addColorStop(1, '#d8c5ba');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);

          for (let i = 0; i < 65; i++) {
            const x = (i * 83) % w;
            const y = 24 + ((i * 41) % (h - 48));
            const r = 4 + (i % 6) * 4;
            ctx.fillStyle = (i % 2 === 0) ? 'rgba(67, 20, 7, 0.45)' : 'rgba(234, 88, 12, 0.28)';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (kind === 'ice') {
          const g = ctx.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, '#f0f9ff');
          g.addColorStop(0.5, '#7dd3fc');
          g.addColorStop(1, '#e0f2fe');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(12, 74, 110, 0.42)';
          ctx.lineWidth = 2;
          for (let i = 0; i < 40; i++) {
            ctx.beginPath();
            ctx.moveTo((i * 43) % w, (i * 19) % h);
            ctx.lineTo(((i * 43) + 60) % w, ((i * 19) + 35) % h);
            ctx.stroke();
          }
        } else if (kind === 'lava') {
          ctx.fillStyle = '#1f120d';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#ff6b1a';
          ctx.lineWidth = 3;
          for (let i = 0; i < 48; i++) {
            ctx.beginPath();
            const sx = (i * 67) % w;
            const sy = (i * 29) % h;
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + 38, sy + ((i % 2 === 0) ? 18 : -18));
            ctx.stroke();
          }
        } else if (kind === 'nebula') {
          const g = ctx.createLinearGradient(0, 0, w, h);
          g.addColorStop(0, '#2e1065');
          g.addColorStop(0.5, '#7e22ce');
          g.addColorStop(1, '#0e7490');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 24; i++) {
            ctx.fillStyle = (i % 2 === 0) ? 'rgba(56, 189, 248, 0.25)' : 'rgba(244, 114, 182, 0.25)';
            ctx.fillRect(0, (i * 11) % h, w, 6);
          }
        } else if (kind === 'hull') {
          ctx.fillStyle = '#526071';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = '#2b3544';
          ctx.lineWidth = 2;
          for (let y = 0; y < h; y += 32) {
            for (let x = 0; x < w; x += 64) {
              ctx.strokeRect(x + 2, y + 2, 60, 28);
            }
          }
        } else {
          // moon / basalt
          ctx.fillStyle = '#64748b';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 70; i++) {
            const x = (i * 73) % w;
            const y = (i * 47) % h;
            const r = 3 + (i % 7) * 3;
            ctx.fillStyle = (i % 2 === 0) ? 'rgba(30, 41, 59, 0.45)' : 'rgba(203, 213, 225, 0.25)';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        return tex;
      };

      const normC = document.createElement('canvas');
      normC.width = 256;
      normC.height = 256;
      const nctx = normC.getContext('2d');
      const img = nctx.createImageData(256, 256);
      for (let i = 0; i < img.data.length; i += 4) {
        const gx = Math.sin((i / 4) * 0.13) * 18;
        const gy = Math.cos((i / 4) * 0.07) * 18;
        img.data[i] = 128 + gx;
        img.data[i + 1] = 128 + gy;
        img.data[i + 2] = 255;
        img.data[i + 3] = 255;
      }
      nctx.putImageData(img, 0, 0);
      const normalTex = new THREE.CanvasTexture(normC);
      normalTex.wrapS = normalTex.wrapT = THREE.RepeatWrapping;

      this.localTextures = {
        earth: makePlanetTex('earth'),
        mars: makePlanetTex('mars'),
        moon: makePlanetTex('moon'),
        ice: makePlanetTex('ice'),
        lava: makePlanetTex('lava'),
        nebula: makePlanetTex('nebula'),
        hull: makePlanetTex('hull'),
        normal: normalTex
      };
      return this.localTextures;
    }
  }

  const assets = new AssetLoader();
  AS.assets = assets;

  AS._registerHook('init', function (ctx) {
    assets.init(ctx);
  });
})();
