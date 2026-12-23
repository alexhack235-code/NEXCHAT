(function () {
  'use strict';

  const AS = window.AstroShift = window.AstroShift || {};
  AS.version = AS.version || '2.0.0';
  AS.debug = AS.debug || {};
  AS._hooks = AS._hooks || { init: [], tick: [], onWarp: [] };
  AS._registerHook = AS._registerHook || function (phase, fn) {
    if (typeof fn === 'function' && AS._hooks[phase] && AS._hooks[phase].indexOf(fn) === -1) {
      AS._hooks[phase].push(fn);
    }
  };

  class FlightCameraController {
    constructor() {
      this.ctx = null;
      this.THREE = null;
      this.scene = null;
      this.camera = null;
      this.gameState = null;

      this.shipPos = null;
      this.shipQuat = null;
      this.shipVelocity = null;
      this.angularVel = null;
      this._rocketNoseAlignQuat = null;

      this.framing = 'chase'; // 'chase' | 'cockpit' | 'cinematic'
      this.flightAssist = true;
      this.flightInertia = 0.35;
      this.flightSens = 1.0;
      this.camDynamics = true;
      this.baseFov = 65;

      this._currentFov = 65;
      this._shakeAmount = 0;
      this._camPosInitialized = false;
      this._camPosSmoothed = null;
      this._camLookSmoothed = null;
      this._wasPiloting = false;

      // Vanguard Starfighter & VFX
      this.vanguardGroup = null;
      this._vanguardThrusters = [];
      this._streakLines = null;
      this._streakPositions = null;
      this._streakCount = 160;
      this._streakSeeds = [];
      this._bolts = [];
      this._boltGeo = null;
      this._boltMats = {};
      this._lastFireTime = 0;
      this._mouseDeltaX = 0;
      this._mouseDeltaY = 0;
      this._isBoosting = false;
    }

    init(ctx) {
      this.ctx = ctx || {};
      const THREE = this.ctx.THREE || window.THREE;
      if (!THREE) return;
      this.THREE = THREE;
      this.scene = this.ctx.scene || null;
      this.camera = this.ctx.camera || null;
      this.gameState = this.ctx.gameState || null;

      this.shipPos = new THREE.Vector3(0, 2, 0);
      this.shipQuat = new THREE.Quaternion();
      this.shipVelocity = new THREE.Vector3();
      this.angularVel = new THREE.Vector3(); // x: pitch, y: yaw, z: roll
      this._rocketNoseAlignQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
      this._camPosSmoothed = new THREE.Vector3();
      this._camLookSmoothed = new THREE.Vector3();

      this.enforceCameraPlanes();
      this._initSpeedStreaks();
      this._initVanguardCraft();

      if (this.gameState && this.gameState.settings) {
        this.applySettings(this.gameState.settings);
      }
    }

    enforceCameraPlanes() {
      if (!this.camera) return;
      let dirty = false;
      if (Math.abs(this.camera.near - 0.35) > 0.01) {
        this.camera.near = 0.35;
        dirty = true;
      }
      if (this.camera.far < 12000) {
        this.camera.far = 12000;
        dirty = true;
      }
      if (dirty) this.camera.updateProjectionMatrix();
    }

    applySettings(s) {
      if (!s) return;
      if (s.camFraming) this.framing = s.camFraming;
      if (s.flightAssist !== undefined) this.flightAssist = !!s.flightAssist;
      if (s.flightInertia !== undefined) this.flightInertia = Math.max(0, Math.min(1, Number(s.flightInertia)));
      if (s.flightSens !== undefined) this.flightSens = Math.max(0.4, Math.min(2.5, Number(s.flightSens)));
      if (s.camDynamics !== undefined) this.camDynamics = !!s.camDynamics;
      if (s.fov !== undefined) this.baseFov = Number(s.fov) || 65;
    }

    setFraming(mode) {
      if (mode === 'chase' || mode === 'cockpit' || mode === 'cinematic') {
        this.framing = mode;
        if (this.gameState && this.gameState.settings) {
          this.gameState.settings.camFraming = mode;
        }
      }
    }

    toggleFraming() {
      const order = ['chase', 'cockpit', 'cinematic'];
      const next = order[(order.indexOf(this.framing) + 1) % order.length];
      this.setFraming(next);
      return next;
    }

    setFlightAssist(enabled) {
      this.flightAssist = !!enabled;
    }

    setInertia(val) {
      this.flightInertia = Math.max(0, Math.min(1, Number(val)));
    }

    setSensitivity(val) {
      this.flightSens = Math.max(0.4, Math.min(2.5, Number(val)));
    }

    setCamDynamics(enabled) {
      this.camDynamics = !!enabled;
    }

    setBaseFov(val) {
      this.baseFov = Math.max(45, Math.min(100, Number(val) || 65));
    }

    addShake(amount) {
      this._shakeAmount = Math.min(2.5, this._shakeAmount + (Number(amount) || 0.25));
    }

    isDeepSpaceMode() {
      if (!this.gameState) return false;
      const w = this.gameState.currentWorld;
      return w === 'space' || w === 'singularity' || (this.gameState.starship && this.gameState.starship.altitude > 110);
    }

    getShipPosition() {
      return this.shipPos ? this.shipPos.clone() : null;
    }

    getShipQuaternion() {
      return this.shipQuat ? this.shipQuat.clone() : null;
    }

    getForwardVector() {
      const THREE = this.THREE || window.THREE;
      if (!THREE || !this.shipQuat) return null;
      return new THREE.Vector3(0, 0, -1).applyQuaternion(this.shipQuat).normalize();
    }

    onMouseMove(dx, dy) {
      if (!this.gameState || this.gameState.flightMode !== 'starship') return;
      this._mouseDeltaX += dx;
      this._mouseDeltaY += dy;
    }

    _initVanguardCraft() {
      const THREE = this.THREE;
      if (!THREE || !this.scene) return;

      this.vanguardGroup = new THREE.Group();
      this.vanguardGroup.name = 'VanguardStarfighterRoot';
      this.vanguardGroup.visible = false;
      this.scene.add(this.vanguardGroup);

      const attachModel = (model) => {
        if (!model) return;
        // Scale starfighter comfortably for epic Star Wars silhouette
        model.scale.setScalar(1.35);
        this.vanguardGroup.add(model);

        // Locate or add twin ion engine glow plumes
        let foundThruster = false;
        model.traverse((obj) => {
          if (obj.isMesh && obj.name && /thruster/i.test(obj.name)) {
            foundThruster = true;
            const plume = new THREE.Mesh(
              new THREE.ConeGeometry(0.42, 4.5, 10),
              new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false })
            );
            plume.rotation.x = Math.PI / 2;
            plume.position.set(0, 0, 2.3);
            obj.add(plume);
            this._vanguardThrusters.push(plume);
          }
        });

        if (!foundThruster) {
          [-1.35, 1.35].forEach((tx) => {
            const plume = new THREE.Mesh(
              new THREE.ConeGeometry(0.45, 5.2, 10),
              new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false })
            );
            plume.rotation.x = Math.PI / 2;
            plume.position.set(tx, 0.1, 6.2);
            this.vanguardGroup.add(plume);
            this._vanguardThrusters.push(plume);
          });
        }
      };

      if (AS.assets) {
        AS.assets.loadModel('starfighter_vanguard', attachModel);
      }
    }

    _initSpeedStreaks() {
      const THREE = this.THREE;
      if (!THREE || !this.scene) return;

      const geo = new THREE.BufferGeometry();
      this._streakPositions = new Float32Array(this._streakCount * 6);
      this._streakSeeds = [];
      for (let i = 0; i < this._streakCount; i++) {
        const radius = 16 + Math.random() * 48;
        const angle = Math.random() * Math.PI * 2;
        const sx = Math.cos(angle) * radius;
        const sy = Math.sin(angle) * radius;
        const sz = (Math.random() - 0.5) * 180;
        this._streakSeeds.push({ radius: radius, angle: angle, x: sx, y: sy, z: sz });
        this._streakPositions[i * 6] = sx;
        this._streakPositions[i * 6 + 1] = sy;
        this._streakPositions[i * 6 + 2] = sz;
        this._streakPositions[i * 6 + 3] = sx;
        this._streakPositions[i * 6 + 4] = sy;
        this._streakPositions[i * 6 + 5] = sz;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(this._streakPositions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xa5f3fc,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this._streakLines = new THREE.LineSegments(geo, mat);
      this._streakLines.frustumCulled = false;
      this.scene.add(this._streakLines);
    }

    _getRocketWorldPos(out) {
      const THREE = this.THREE || window.THREE;
      const target = out || (THREE ? new THREE.Vector3() : null);
      if (!target) return null;
      const refs = (this.ctx && this.ctx.refs) ? this.ctx.refs : {};
      const rocketStack = refs.rocketStack;
      if (!rocketStack) return target.set(0, 0, 0);
      if (typeof rocketStack.updateWorldMatrix === 'function') {
        rocketStack.updateWorldMatrix(true, false);
      }
      if (typeof rocketStack.getWorldPosition === 'function') {
        rocketStack.getWorldPosition(target);
      } else {
        target.copy(rocketStack.position);
      }
      return target;
    }

    _applyShipPosToRocket() {
      const THREE = this.THREE || window.THREE;
      const refs = (this.ctx && this.ctx.refs) ? this.ctx.refs : {};
      const rocketStack = refs.rocketStack;
      if (!rocketStack || !this.shipPos || !THREE) return;
      if (rocketStack.parent && rocketStack.parent !== this.scene && typeof rocketStack.parent.worldToLocal === 'function') {
        if (typeof rocketStack.parent.updateWorldMatrix === 'function') {
          rocketStack.parent.updateWorldMatrix(true, false);
        }
        const localPos = this.shipPos.clone();
        rocketStack.parent.worldToLocal(localPos);
        rocketStack.position.copy(localPos);
      } else {
        rocketStack.position.copy(this.shipPos);
      }
    }

    resetCraftPose(worldPos, worldQuat) {
      const THREE = this.THREE || window.THREE;
      if (!THREE) return;
      if (!this.shipPos) this.shipPos = new THREE.Vector3();
      if (!this.shipQuat) this.shipQuat = new THREE.Quaternion();
      if (!this.shipVelocity) this.shipVelocity = new THREE.Vector3();
      if (!this.angularVel) this.angularVel = new THREE.Vector3();

      if (worldPos) {
        this.shipPos.copy(worldPos);
      }
      if (worldQuat) {
        this.shipQuat.copy(worldQuat).normalize();
      } else {
        this.shipQuat.identity();
      }
      this.shipVelocity.set(0, 0, 0);
      this.angularVel.set(0, 0, 0);
      this._camPosInitialized = false;

      this._applyShipPosToRocket();
      const refs = (this.ctx && this.ctx.refs) ? this.ctx.refs : {};
      if (refs.rocketStack && this._rocketNoseAlignQuat) {
        refs.rocketStack.quaternion.copy(this.shipQuat).multiply(this._rocketNoseAlignQuat);
      }
      if (this.vanguardGroup) {
        this.vanguardGroup.position.copy(this.shipPos);
        this.vanguardGroup.quaternion.copy(this.shipQuat);
      }
      if (this.gameState && this.gameState.starship) {
        this.gameState.starship.altitude = Math.max(0, this.shipPos.y);
        this.gameState.starship.speed = 0;
        this.gameState.starship.velY = 0;
        this.gameState.starship.velHoriz = 0;
      }
      if (this.ctx && this.ctx.player && this.ctx.player.pos) {
        this.ctx.player.pos.copy(this.shipPos);
      }
    }

    _syncCraftEnter() {
      const refs = (this.ctx && this.ctx.refs) ? this.ctx.refs : {};
      const rocketStack = refs.rocketStack;
      const isSpace = this.isDeepSpaceMode();

      if (rocketStack) {
        this._getRocketWorldPos(this.shipPos);
      } else if (this.ctx && this.ctx.player && this.ctx.player.pos) {
        this.shipPos.copy(this.ctx.player.pos);
      }

      if (isSpace) {
        this.shipQuat.identity();
        if (this.shipPos.y < 30) this.shipPos.y = 60;
      } else {
        // Steep dramatic upward climb orientation (~74 deg pitch up)
        this.shipQuat.setFromAxisAngle(new this.THREE.Vector3(1, 0, 0), Math.PI * 0.41);
      }

      this._applyShipPosToRocket();
      this.shipVelocity.set(0, 0, 0);
      this.angularVel.set(0, 0, 0);
      this._camPosInitialized = false;
    }

    onWarp(worldId) {
      this._camPosInitialized = false;
      this.shipVelocity.set(0, 0, 0);
      this.angularVel.set(0, 0, 0);
      const isSpace = worldId === 'space' || worldId === 'singularity';
      if (isSpace) {
        this.shipPos.set(0, 60, 45);
        this.shipQuat.identity();
      } else {
        this.shipPos.set(0, 120, 40);
        this.shipQuat.setFromAxisAngle(new this.THREE.Vector3(1, 0, 0), Math.PI * 0.08);
      }
      if (!this.gameState || this.gameState.flightMode === 'starship') {
        this._applyShipPosToRocket();
      }
    }

    fireCannons(colorHex) {
      const THREE = this.THREE;
      if (!THREE || !this.scene || !this.gameState || this.gameState.flightMode !== 'starship') return false;
      const now = performance.now();
      if (now - this._lastFireTime < 140) return false;
      this._lastFireTime = now;

      const forward = this.getForwardVector();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.shipQuat).normalize();
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.shipQuat).normalize();

      const hex = (typeof colorHex === 'number') ? colorHex : 0x00f2ff;
      if (!this._boltGeo) {
        this._boltGeo = new THREE.CylinderGeometry(0.18, 0.18, 6.5, 6);
        this._boltGeo.rotateX(Math.PI / 2);
      }
      if (!this._boltMats[hex]) {
        this._boltMats[hex] = new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.95
        });
      }
      const boltGeo = this._boltGeo;
      const boltMat = this._boltMats[hex];

      [-3.2, 3.2].forEach((sideOffset) => {
        const bolt = new THREE.Mesh(boltGeo, boltMat);
        const spawn = this.shipPos.clone()
          .addScaledVector(forward, 6.0)
          .addScaledVector(right, sideOffset)
          .addScaledVector(up, -0.4);
        bolt.position.copy(spawn);
        bolt.quaternion.copy(this.shipQuat);
        this.scene.add(bolt);

        this._bolts.push({
          mesh: bolt,
          vel: forward.clone().multiplyScalar(420).add(this.shipVelocity),
          damage: 38,
          life: 2.2
        });
      });

      if (this.ctx && this.ctx.callbacks && typeof this.ctx.callbacks.playLaser === 'function') {
        this.ctx.callbacks.playLaser();
      } else if (typeof window.cyberAudio !== 'undefined' && window.cyberAudio && window.cyberAudio.playLaser) {
        window.cyberAudio.playLaser();
      }
      this.addShake(0.06);
      return true;
    }

    _updateBolts(dt) {
      for (let i = this._bolts.length - 1; i >= 0; i--) {
        const b = this._bolts[i];
        b.life -= dt;
        b.mesh.position.addScaledVector(b.vel, dt);

        let hit = false;
        if (AS.systems && typeof AS.systems.checkProjectileHit === 'function') {
          hit = AS.systems.checkProjectileHit(b.mesh.position, b.damage);
        }

        if (hit || b.life <= 0) {
          if (b.mesh.parent) b.mesh.parent.remove(b.mesh);
          this._bolts.splice(i, 1);
        }
      }
    }

    _updateSpeedStreaks(dt, speed, active) {
      if (!this._streakLines || !this._streakPositions) return;
      const mat = this._streakLines.material;
      if (!active || speed < 14) {
        mat.opacity = 0.0;
        return;
      }

      const THREE = this.THREE || window.THREE;
      const normSpeed = Math.min(1.0, (speed - 14) / 110);
      mat.opacity = Math.min(0.35, normSpeed * (this._isBoosting ? 0.35 : 0.24));

      const dir = (this.shipVelocity && this.shipVelocity.lengthSq() > 0.1)
        ? this.shipVelocity.clone().normalize()
        : (this.getForwardVector() || new THREE.Vector3(0, 0, -1));
      const shipUp = this.shipQuat
        ? new THREE.Vector3(0, 1, 0).applyQuaternion(this.shipQuat)
        : new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(dir, shipUp);
      if (right.lengthSq() < 1e-4) {
        right.set(1, 0, 0);
        if (this.shipQuat) right.applyQuaternion(this.shipQuat);
      } else {
        right.normalize();
      }
      const up = new THREE.Vector3().crossVectors(right, dir).normalize();

      const streakLen = 3.0 + normSpeed * (this._isBoosting ? 24.0 : 14.0);
      const center = this.camera ? this.camera.position : (this.shipPos || new THREE.Vector3());

      for (let i = 0; i < this._streakCount; i++) {
        const seed = this._streakSeeds[i];
        seed.z -= speed * dt * 0.65;

        if (seed.z < -90) {
          seed.z += 180;
          const radius = 16 + Math.random() * 48;
          const angle = Math.random() * Math.PI * 2;
          seed.radius = radius;
          seed.angle = angle;
          seed.x = Math.cos(angle) * radius;
          seed.y = Math.sin(angle) * radius;
        } else if (seed.z > 90) {
          seed.z -= 180;
        }

        const wx = center.x + right.x * seed.x + up.x * seed.y + dir.x * seed.z;
        const wy = center.y + right.y * seed.x + up.y * seed.y + dir.y * seed.z;
        const wz = center.z + right.z * seed.x + up.z * seed.y + dir.z * seed.z;

        const idx = i * 6;
        this._streakPositions[idx] = wx;
        this._streakPositions[idx + 1] = wy;
        this._streakPositions[idx + 2] = wz;
        this._streakPositions[idx + 3] = wx - dir.x * streakLen;
        this._streakPositions[idx + 4] = wy - dir.y * streakLen;
        this._streakPositions[idx + 5] = wz - dir.z * streakLen;
      }
      this._streakLines.geometry.attributes.position.needsUpdate = true;
    }

    update(delta, now) {
      const THREE = this.THREE;
      if (!THREE || !this.camera || !this.gameState) return;
      const dt = Math.min(delta || 0.016, 0.05);

      this.enforceCameraPlanes();
      this._updateBolts(dt);

      const isPiloting = (this.gameState.flightMode === 'starship');
      if (isPiloting && !this._wasPiloting) {
        this._syncCraftEnter();
      }
      if (!isPiloting && this._wasPiloting) {
        this.camera.up.set(0, 1, 0);
        if (!this.gameState.isAiming) {
          this.camera.fov = this.baseFov;
          this.camera.updateProjectionMatrix();
        }
      }
      this._wasPiloting = isPiloting;

      const refs = (this.ctx && this.ctx.refs) ? this.ctx.refs : {};
      const rocketStack = refs.rocketStack;
      const keys = (this.ctx && this.ctx.keys) ? this.ctx.keys : (window._astroKeys || {});

      if (!isPiloting) {
        if (this.vanguardGroup) this.vanguardGroup.visible = false;
        if (rocketStack) rocketStack.visible = true;
        this._updateSpeedStreaks(dt, 0, false);

        // Apply decaying camera shake (e.g. neutron implosion) even on foot/rover
        if (this._shakeAmount > 0.001 && this.camDynamics) {
          this.camera.position.x += (Math.random() - 0.5) * this._shakeAmount * 0.6;
          this.camera.position.y += (Math.random() - 0.5) * this._shakeAmount * 0.6;
          this._shakeAmount *= Math.exp(-6.0 * dt);
        }
        return;
      }

      // Sync settings live
      if (this.gameState.settings) this.applySettings(this.gameState.settings);

      // 1. Controls & Throttle
      const st = this.gameState.starship;
      if (keys['KeyW']) st.throttle = Math.min(100, (st.throttle || 0) + dt * 65);
      if (keys['KeyS']) st.throttle = Math.max(0, (st.throttle || 0) - dt * 75);
      this._isBoosting = !!(keys['ShiftLeft'] || keys['ShiftRight']);

      // Fire cannons on Space or ControlLeft while piloting
      if (keys['Space'] || keys['ControlLeft']) {
        this.fireCannons();
      }

      // 2. 6-DOF Pitch, Yaw, Roll angular inputs (Keyboard + Mouse)
      const pitchKey = (keys['ArrowUp'] ? 1 : 0) - (keys['ArrowDown'] ? 1 : 0);
      const yawKey = (keys['KeyQ'] ? 1 : 0) - (keys['KeyE'] ? 1 : 0) +
                     (keys['ArrowLeft'] ? 0.8 : 0) - (keys['ArrowRight'] ? 0.8 : 0);
      const rollKey = (keys['KeyA'] ? 1 : 0) - (keys['KeyD'] ? 1 : 0);

      const mousePitch = -this._mouseDeltaY * 0.0024 * this.flightSens;
      const mouseYaw = -this._mouseDeltaX * 0.0024 * this.flightSens;
      this._mouseDeltaX = 0;
      this._mouseDeltaY = 0;

      const angAccel = 2.6 * this.flightSens;
      this.angularVel.x += (pitchKey * angAccel * dt) + mousePitch * 4.2;
      this.angularVel.y += (yawKey * angAccel * dt) + mouseYaw * 4.2;
      this.angularVel.z += rollKey * (angAccel * 1.35) * dt;

      // Angular dampening (stronger when Flight Assist ON)
      const angDamp = this.flightAssist ? Math.exp(-6.8 * dt) : Math.exp(-1.2 * dt);
      if (pitchKey === 0 && Math.abs(mousePitch) < 0.0001) this.angularVel.x *= angDamp;
      if (yawKey === 0 && Math.abs(mouseYaw) < 0.0001) this.angularVel.y *= angDamp;
      if (rollKey === 0) this.angularVel.z *= angDamp;

      this.angularVel.x = Math.max(-2.6, Math.min(2.6, this.angularVel.x));
      this.angularVel.y = Math.max(-2.6, Math.min(2.6, this.angularVel.y));
      this.angularVel.z = Math.max(-3.6, Math.min(3.6, this.angularVel.z));

      // Apply local incremental quaternion rotations (zero gimbal lock!)
      const dqX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.angularVel.x * dt);
      const dqY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.angularVel.y * dt);
      const dqZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.angularVel.z * dt);
      this.shipQuat.multiply(dqY).multiply(dqX).multiply(dqZ).normalize();

      // 3. Thrust along local nose vector (-Z) + Flight Assist + Inertial Drift
      const noseForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.shipQuat).normalize();
      const throttleFrac = (st.throttle || 0) / 100;
      const baseMaxThrust = st.isStaged ? 95.0 : 120.0;
      const thrustMag = throttleFrac * baseMaxThrust * (this._isBoosting ? 1.85 : 1.0);

      this.shipVelocity.addScaledVector(noseForward, thrustMag * dt);

      // Gentle reverse air-brake when holding S at low throttle
      if (keys['KeyS'] && throttleFrac < 0.1) {
        this.shipVelocity.multiplyScalar(Math.exp(-3.5 * dt));
      }

      // Gravity in planetary atmospheres (0 in deep space), counteracted by aerodynamic wing lift
      const grav = this.gameState.currentGravity || 0;
      const isSpace = this.isDeepSpaceMode();
      if (!isSpace && grav > 1.0) {
        const speedHoriz = Math.hypot(this.shipVelocity.x, this.shipVelocity.z);
        const aeroLift = Math.min(grav, speedHoriz * 0.48 + thrustMag * 0.35);
        this.shipVelocity.y -= Math.max(0, grav - aeroLift) * dt;
      }

      // Flight Assist velocity vector alignment + Inertial Drift linear drag
      const speed = this.shipVelocity.length();
      if (this.flightAssist && speed > 1.0) {
        const assistAlign = (1.0 - this.flightInertia * 0.85) * Math.min(1.0, dt * 3.2);
        const desiredVel = noseForward.clone().multiplyScalar(speed);
        this.shipVelocity.lerp(desiredVel, assistAlign);
      }

      const linearDrag = THREE.MathUtils.lerp(1.45, 0.06, this.flightInertia);
      if (throttleFrac < 0.05 || !this.flightAssist) {
        this.shipVelocity.multiplyScalar(Math.exp(-linearDrag * dt));
      } else {
        // Terminal velocity cap so speed stays controllable
        const maxSpeed = this._isBoosting ? 240.0 : 145.0;
        if (this.shipVelocity.length() > maxSpeed) {
          this.shipVelocity.setLength(THREE.MathUtils.lerp(this.shipVelocity.length(), maxSpeed, dt * 4.0));
        }
      }

      this.shipPos.addScaledVector(this.shipVelocity, dt);

      // Floor / orbital bounds
      const minAlt = isSpace ? -450 : 2.0;
      if (this.shipPos.y < minAlt) {
        this.shipPos.y = minAlt;
        if (this.shipVelocity.y < 0) this.shipVelocity.y = 0;
      }

      // 4. Sync rocketStack vs Vanguard Starfighter visual craft
      const useVanguard = isSpace && this.vanguardGroup && this.vanguardGroup.children.length > 0;
      if (useVanguard) {
        this.vanguardGroup.visible = true;
        this.vanguardGroup.position.copy(this.shipPos);
        this.vanguardGroup.quaternion.copy(this.shipQuat);
        if (rocketStack) {
          rocketStack.visible = false;
          this._applyShipPosToRocket();
        }
      } else {
        if (this.vanguardGroup) this.vanguardGroup.visible = false;
        if (rocketStack) {
          rocketStack.visible = true;
          this._applyShipPosToRocket();
          rocketStack.quaternion.copy(this.shipQuat).multiply(this._rocketNoseAlignQuat);
        }
      }

      // Engine ion plumes & Raptor flame scaling
      const flameIntensity = throttleFrac * (this._isBoosting ? 1.65 : 1.0);
      this._vanguardThrusters.forEach((plume, idx) => {
        const osc = 0.88 + Math.sin(now * 0.04 + idx) * 0.14;
        plume.visible = flameIntensity > 0.04;
        plume.scale.set(0.8 + flameIntensity * 0.45, Math.max(0.15, flameIntensity * 1.45 * osc), 0.8 + flameIntensity * 0.45);
        if (plume.material) {
          plume.material.opacity = Math.min(0.95, 0.25 + flameIntensity * 0.65);
          if (plume.material.color && plume.material.color.setHex) {
            plume.material.color.setHex(this._isBoosting ? 0x67e8f9 : 0x0ea5e9);
          }
        }
      });

      if (refs.raptorFlame) {
        refs.raptorFlame.material.opacity = throttleFrac > 0.05 ? 0.92 : 0;
        const osc = 1 + Math.sin(now * 0.05) * 0.12;
        refs.raptorFlame.scale.set(osc, Math.max(0.1, flameIntensity * 1.35 * osc), osc);
      }

      // Sync gameState telemetry + player position
      const eul = new THREE.Euler().setFromQuaternion(this.shipQuat, 'YXZ');
      st.pitch = eul.x;
      st.yaw = eul.y;
      st.roll = eul.z;
      st.altitude = Math.max(0, this.shipPos.y);
      st.speed = this.shipVelocity.length();
      st.velY = this.shipVelocity.y;
      st.velHoriz = Math.hypot(this.shipVelocity.x, this.shipVelocity.z);

      if (this.ctx && this.ctx.player && this.ctx.player.pos) {
        this.ctx.player.pos.copy(this.shipPos);
        this.ctx.player.yaw = eul.y;
        this.ctx.player.pitch = eul.x;
      }

      // 5. Spring-Arm Star Wars Camera Framing + Dynamic Speed FOV + Shake
      const scaleMult = useVanguard ? 1.0 : 2.3;
      let localOffset;
      let localLookTarget;

      if (this.framing === 'cockpit') {
        localOffset = new THREE.Vector3(0, 1.9 * scaleMult, -2.2 * scaleMult);
        localLookTarget = new THREE.Vector3(0, 1.4 * scaleMult, -90);
      } else if (this.framing === 'cinematic') {
        localOffset = new THREE.Vector3(9.5 * scaleMult, 5.8 * scaleMult, 24.0 * scaleMult);
        localLookTarget = new THREE.Vector3(-2.5, 1.8 * scaleMult, -55);
      } else {
        // 'chase': Lower-third off-center hero framing so Motherships & planets dominate upper frame
        localOffset = new THREE.Vector3(0, 4.6 * scaleMult, 17.5 * scaleMult);
        localLookTarget = new THREE.Vector3(0, 2.6 * scaleMult, -52);
      }

      const desiredCamPos = localOffset.applyQuaternion(this.shipQuat).add(this.shipPos);
      // Slight velocity lag for visceral weight
      desiredCamPos.addScaledVector(this.shipVelocity, -0.045);

      const desiredLook = localLookTarget.applyQuaternion(this.shipQuat).add(this.shipPos);

      if (!this._camPosInitialized) {
        this._camPosSmoothed.copy(desiredCamPos);
        this._camLookSmoothed.copy(desiredLook);
        this._camPosInitialized = true;
      } else {
        const posLerp = this.framing === 'cockpit' ? 0.85 : (1.0 - Math.exp(-10.5 * dt));
        const lookLerp = this.framing === 'cockpit' ? 0.92 : (1.0 - Math.exp(-13.5 * dt));
        this._camPosSmoothed.lerp(desiredCamPos, posLerp);
        this._camLookSmoothed.lerp(desiredLook, lookLerp);
      }

      this.camera.position.copy(this._camPosSmoothed);

      if (this.camDynamics) {
        const boostShake = this._isBoosting ? 0.08 : 0.0;
        const totalShake = this._shakeAmount + boostShake;
        if (totalShake > 0.002) {
          this.camera.position.x += (Math.random() - 0.5) * totalShake;
          this.camera.position.y += (Math.random() - 0.5) * totalShake;
          this.camera.position.z += (Math.random() - 0.5) * totalShake;
        }
        this._shakeAmount *= Math.exp(-6.5 * dt);

        const targetFov = this.baseFov + Math.min(20, (st.speed / 135) * 14 + (this._isBoosting ? 6 : 0));
        this._currentFov = THREE.MathUtils.lerp(this._currentFov, targetFov, 1.0 - Math.exp(-5.0 * dt));
      } else {
        this._currentFov = this.baseFov;
      }

      if (Math.abs(this.camera.fov - this._currentFov) > 0.05) {
        this.camera.fov = this._currentFov;
        this.camera.updateProjectionMatrix();
      }

      // Align camera up vector smoothly to ship up in chase/cockpit so barrel rolls feel authentic
      const shipUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.shipQuat);
      this.camera.up.lerp(shipUp, 1.0 - Math.exp(-8.0 * dt)).normalize();
      this.camera.lookAt(this._camLookSmoothed);

      // 6. 3D Star-Dust Speed Streaks & Telemetry HUD
      this._updateSpeedStreaks(dt, st.speed, true);
      this._updateFlightHUD(st);
    }

    _updateFlightHUD(st) {
      if (typeof document === 'undefined') return;
      const throttleTxt = document.getElementById('hud-rocket-throttle-text');
      if (throttleTxt) throttleTxt.textContent = Math.round(st.throttle || 0) + '%';
      const throttleBar = document.getElementById('hud-rocket-throttle-bar');
      if (throttleBar) throttleBar.style.width = Math.round(st.throttle || 0) + '%';

      const speedEl = document.getElementById('hud-rocket-speed');
      if (speedEl) {
        const mach = ((st.speed || 0) / 32).toFixed(1);
        speedEl.textContent = (this._isBoosting ? 'BOOST // MACH ' : 'MACH ') + mach;
      }

      const altEl = document.getElementById('hud-rocket-altitude');
      if (altEl) altEl.textContent = ((st.altitude || 0) / 10).toFixed(1) + ' KM';

      const vecEl = document.getElementById('hud-rocket-vector');
      if (vecEl) {
        if (this.isDeepSpaceMode()) vecEl.textContent = this._isBoosting ? 'HYPER-THRUST VECTOR' : '6-DOF ORBITAL FLIGHT';
        else if (st.altitude > 350) vecEl.textContent = 'ORBITAL INJECTION';
        else if (st.velY > 4) vecEl.textContent = 'ASCENT TRAJECTORY';
        else if (st.velY < -4) vecEl.textContent = 'DESCENT TRAJECTORY';
        else vecEl.textContent = 'CRUISE VECTOR';
      }
    }
  }

  const flight = new FlightCameraController();
  AS.flight = flight;

  AS._registerHook('init', function (ctx) {
    flight.init(ctx);
  });
  AS._registerHook('tick', function (delta, now) {
    flight.update(delta, now);
  });
  AS._registerHook('onWarp', function (worldId) {
    flight.onWarp(worldId);
  });
})();
