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

  const STORAGE_KEY = 'astroshift_settings';

  const DEFAULT_SETTINGS = {
    // Legacy settings (preserved)
    timeOfDay: 'day',
    dayNightAutoCycle: false,
    gyroEnabled: false,
    gyroSens: 1.0,
    gyroSteerRocket: true,
    gyroInvertX: false,
    gyroInvertY: false,
    controlScheme: 'joystick',
    touchLookSens: 1.0,
    dpadScale: 1.0,
    dpadOpacity: 0.85,
    touchFireMode: 'auto',
    forceMobileControls: false,
    fov: 65,
    autoPortraitFov: true,
    resolutionScale: 1.0,
    visorOverlay: true,
    masterVolume: 65,
    haptics: true,

    // New Realism & Shaders settings
    realismPreset: 'high', // 'ultra' | 'high' | 'perf'
    fxAtmosphere: true,
    fxBloom: true,
    fxEnvMap: true,
    shadowQuality: 'med', // 'off' | 'med' | 'high'
    starDensity: 'std', // 'low' | 'std' | 'ultra'
    exposure: 1.15,

    // New Camera & Flight settings
    camFraming: 'chase', // 'chase' | 'cockpit' | 'cinematic'
    flightAssist: true,
    flightInertia: 0.35,
    flightSens: 1.0,
    camDynamics: true
  };

  const REALISM_PRESETS = {
    ultra: {
      realismPreset: 'ultra',
      fxAtmosphere: true,
      fxBloom: true,
      fxEnvMap: true,
      shadowQuality: 'high',
      starDensity: 'ultra',
      exposure: 1.22,
      resolutionScale: 1.25,
      camDynamics: true
    },
    high: {
      realismPreset: 'high',
      fxAtmosphere: true,
      fxBloom: true,
      fxEnvMap: true,
      shadowQuality: 'med',
      starDensity: 'std',
      exposure: 1.15,
      resolutionScale: 1.0,
      camDynamics: true
    },
    perf: {
      realismPreset: 'perf',
      fxAtmosphere: false,
      fxBloom: false,
      fxEnvMap: false,
      shadowQuality: 'off',
      starDensity: 'low',
      exposure: 1.05,
      resolutionScale: 0.75,
      camDynamics: false
    }
  };

  class SettingsController {
    constructor() {
      this.ctx = null;
      this.gameState = null;
      this.state = Object.assign({}, DEFAULT_SETTINGS);
      this._uiBound = false;
    }

    init(ctx) {
      this.ctx = ctx || {};
      this.gameState = this.ctx.gameState || null;

      this.load();
      if (this.gameState) {
        this.gameState.settings = Object.assign({}, DEFAULT_SETTINGS, this.gameState.settings || {}, this.state);
        this.state = this.gameState.settings;
      }

      this.bindUI();
      this.applyToRuntime();
      this.syncUI();
    }

    load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            Object.assign(this.state, parsed);
          }
        }
      } catch (err) {
        console.warn('[AstroShift.settings] Could not load settings:', err);
      }
      if (this.gameState) {
        this.gameState.settings = Object.assign({}, DEFAULT_SETTINGS, this.gameState.settings || {}, this.state);
        this.state = this.gameState.settings;
      }
      return this.state;
    }

    save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (err) {
        console.warn('[AstroShift.settings] Could not save settings:', err);
      }
    }

    get(key) {
      return this.state[key];
    }

    set(key, val) {
      this.state[key] = val;
      if (this.gameState && this.gameState.settings && this.gameState.settings !== this.state) {
        this.gameState.settings[key] = val;
      }
      this.applyToRuntime();
      this.syncUI();
      this.save();
    }

    setRealismPreset(name) {
      const preset = REALISM_PRESETS[name];
      if (!preset) return;
      Object.assign(this.state, preset);
      if (this.gameState && this.gameState.settings && this.gameState.settings !== this.state) {
        Object.assign(this.gameState.settings, preset);
      }
      this.applyToRuntime();
      this.syncUI();
      this.save();
    }

    setShadowQuality(quality) {
      if (quality !== 'off' && quality !== 'med' && quality !== 'high') return;
      this.state.realismPreset = 'custom';
      this.set('shadowQuality', quality);
    }

    setStarDensity(density) {
      if (density !== 'low' && density !== 'std' && density !== 'ultra') return;
      this.state.realismPreset = 'custom';
      this.set('starDensity', density);
    }

    setCamFraming(mode) {
      if (mode !== 'chase' && mode !== 'cockpit' && mode !== 'cinematic') return;
      this.set('camFraming', mode);
    }

    resetDefaults(opts) {
      const keepScheme = opts && opts.preserveControlScheme && this.state.controlScheme
        ? this.state.controlScheme
        : DEFAULT_SETTINGS.controlScheme;
      const fresh = Object.assign({}, DEFAULT_SETTINGS, { controlScheme: keepScheme });
      Object.assign(this.state, fresh);
      if (this.gameState) {
        this.gameState.settings = Object.assign(this.gameState.settings || {}, fresh);
        this.state = this.gameState.settings;
      }
      this.applyToRuntime();
      this.syncUI();
      this.save();
      if (this.ctx && this.ctx.callbacks && typeof this.ctx.callbacks.setTimeOfDay === 'function') {
        this.ctx.callbacks.setTimeOfDay(this.state.timeOfDay || 'day');
      } else if (typeof window.setTimeOfDay === 'function') {
        window.setTimeOfDay(this.state.timeOfDay || 'day');
      }
    }

    applyToRuntime() {
      const s = this.state;
      const ctx = this.ctx || {};
      const renderer = ctx.renderer;
      const camera = ctx.camera;
      const refs = ctx.refs || {};
      const callbacks = ctx.callbacks || {};

      // 1. Renderer exposure & shadows
      const exposure = Math.max(0.7, Math.min(1.8, Number(s.exposure) || 1.15));
      s.exposure = exposure;

      if (renderer) {
        renderer.toneMappingExposure = exposure;
        const shadowsOn = (s.shadowQuality !== 'off');
        if (renderer.shadowMap) {
          renderer.shadowMap.enabled = shadowsOn;
          renderer.shadowMap.needsUpdate = true;
        }
        const sunLight = refs.sunLight;
        if (sunLight) {
          sunLight.castShadow = shadowsOn;
          const targetRes = s.shadowQuality === 'high' ? 2048 : (s.shadowQuality === 'med' ? 1024 : 512);
          if (sunLight.shadow && (sunLight.shadow.mapSize.width !== targetRes || sunLight.shadow.mapSize.height !== targetRes)) {
            sunLight.shadow.mapSize.width = targetRes;
            sunLight.shadow.mapSize.height = targetRes;
            if (sunLight.shadow.map) {
              sunLight.shadow.map.dispose();
              sunLight.shadow.map = null;
            }
          }
        }
      }

      // 2. Shaders & PMREM EnvMap
      if (AS.shaders) {
        AS.shaders.setAtmosphereEnabled(s.fxAtmosphere !== false);
        AS.shaders.setBloomEnabled(s.fxBloom !== false);
        AS.shaders.setEnvMapEnabled(s.fxEnvMap !== false);
        AS.shaders.setStarDensity(s.starDensity || 'std');
        AS.shaders.setExposure(exposure);
      }
      if (AS.assets && AS.shaders) {
        AS.assets.refreshEnvironment(s.fxEnvMap !== false ? AS.shaders.envMap : null);
      }

      // 3. Flight & Camera
      if (AS.flight) {
        AS.flight.applySettings(s);
        AS.flight.enforceCameraPlanes();
      }
      if (camera && (!this.gameState || !this.gameState.isAiming)) {
        camera.near = 0.35;
        camera.far = 12000;
        if (!this.gameState || this.gameState.flightMode !== 'starship') {
          camera.fov = Number(s.fov) || 65;
        }
        camera.updateProjectionMatrix();
      }

      // 4. Legacy Audio / Visor / Touch / Resize hooks
      if (typeof window.cyberAudio !== 'undefined' && window.cyberAudio) {
        window.cyberAudio.masterVolume = (s.masterVolume !== undefined ? s.masterVolume : 65) / 100;
      }

      if (typeof document !== 'undefined') {
        const visor = document.getElementById('helmet-visor');
        if (visor) visor.style.display = s.visorOverlay ? 'block' : 'none';
      }

      if (typeof callbacks.applyLegacySettings === 'function') {
        callbacks.applyLegacySettings();
      }
      if (typeof callbacks.handleResponsiveResize === 'function') {
        callbacks.handleResponsiveResize();
      } else if (typeof window.handleResponsiveResize === 'function') {
        window.handleResponsiveResize();
      }
      if (AS.shaders && typeof AS.shaders.resize === 'function') {
        AS.shaders.resize();
      }
    }

    syncUI() {
      const s = this.state;
      if (typeof document === 'undefined') return;

      const setCheck = (id, val) => { const el = document.getElementById(id); if (el) el.checked = !!val; };
      const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
      const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
      const setActive = (id, active) => { const el = document.getElementById(id); if (el) el.classList.toggle('active', !!active); };

      // Realism Presets
      ['ultra', 'high', 'perf'].forEach((p) => {
        setActive('preset-' + p, s.realismPreset === p);
      });

      // Realism & Shaders Tab
      setCheck('toggle-fx-atmosphere', s.fxAtmosphere);
      setCheck('toggle-fx-bloom', s.fxBloom);
      setCheck('toggle-fx-envmap', s.fxEnvMap);
      ['off', 'med', 'high'].forEach((q) => setActive('choice-shadow-' + q, s.shadowQuality === q));
      ['low', 'std', 'ultra'].forEach((d) => setActive('choice-stars-' + d, s.starDensity === d));
      setVal('range-exposure', s.exposure);
      setText('val-exposure', Number(s.exposure || 1.15).toFixed(2));

      // Camera & Flight Tab
      ['chase', 'cockpit', 'cinematic'].forEach((c) => setActive('choice-cam-' + c, s.camFraming === c));
      setCheck('toggle-flight-assist', s.flightAssist);
      setVal('range-flight-inertia', s.flightInertia);
      setText('val-flight-inertia', Number(s.flightInertia !== undefined ? s.flightInertia : 0.35).toFixed(2));
      setVal('range-flight-sens', s.flightSens);
      setText('val-flight-sens', Number(s.flightSens || 1.0).toFixed(1) + 'x');
      setCheck('toggle-cam-dynamics', s.camDynamics);

      // Legacy Controls Sync
      setCheck('toggle-gyro', s.gyroEnabled);
      setVal('range-gyro-sens', s.gyroSens);
      setText('val-gyro-sens', (Number(s.gyroSens) || 1.0).toFixed(1) + 'x');
      setCheck('toggle-gyro-starship', s.gyroSteerRocket);
      setCheck('toggle-gyro-inv-x', s.gyroInvertX);
      setCheck('toggle-gyro-inv-y', s.gyroInvertY);

      ['dpad', 'joystick', 'both'].forEach((sch) => setActive('choice-ctrl-' + sch, s.controlScheme === sch));
      setVal('range-touch-look', s.touchLookSens);
      setText('val-touch-look', (Number(s.touchLookSens) || 1.0).toFixed(1) + 'x');
      setVal('range-dpad-scale', s.dpadScale);
      setText('val-dpad-scale', Math.round((Number(s.dpadScale) || 1.0) * 100) + '%');
      setVal('range-dpad-opacity', s.dpadOpacity);
      setText('val-dpad-opacity', Math.round((Number(s.dpadOpacity) || 0.85) * 100) + '%');
      setActive('choice-fire-auto', s.touchFireMode === 'auto');
      setActive('choice-fire-tap', s.touchFireMode === 'tap');
      setCheck('toggle-force-mobile', s.forceMobileControls);

      setVal('range-fov', s.fov);
      setText('val-fov', Math.round(Number(s.fov) || 65) + '°');
      setCheck('toggle-portrait-fov', s.autoPortraitFov);
      [0.75, 1.0, 1.25].forEach((r) => setActive('choice-res-' + Math.round(r * 100), Math.abs((s.resolutionScale || 1.0) - r) < 0.05));
      setCheck('toggle-helmet-visor', s.visorOverlay);

      setVal('range-audio-vol', s.masterVolume);
      setText('val-audio-volume', Math.round(Number(s.masterVolume) || 0) + '%');
      setCheck('toggle-haptics', s.haptics);

      ['day', 'sunset', 'night'].forEach((t) => setActive('choice-tod-' + t, (s.timeOfDay || 'day') === t));
      setCheck('toggle-tod-cycle', s.dayNightAutoCycle);
    }

    readFromUI() {
      if (typeof document === 'undefined') return;
      const s = this.state;

      const has = (id) => !!document.getElementById(id);
      const getCheck = (id, fb) => { const el = document.getElementById(id); return el ? !!el.checked : fb; };
      const getNum = (id, fb) => { const el = document.getElementById(id); return el ? parseFloat(el.value) : fb; };

      if (has('toggle-fx-atmosphere')) s.fxAtmosphere = getCheck('toggle-fx-atmosphere', s.fxAtmosphere);
      if (has('toggle-fx-bloom')) s.fxBloom = getCheck('toggle-fx-bloom', s.fxBloom);
      if (has('toggle-fx-envmap')) s.fxEnvMap = getCheck('toggle-fx-envmap', s.fxEnvMap);
      if (has('range-exposure')) s.exposure = getNum('range-exposure', s.exposure);

      if (has('toggle-flight-assist')) s.flightAssist = getCheck('toggle-flight-assist', s.flightAssist);
      if (has('range-flight-inertia')) s.flightInertia = getNum('range-flight-inertia', s.flightInertia);
      if (has('range-flight-sens')) s.flightSens = getNum('range-flight-sens', s.flightSens);
      if (has('toggle-cam-dynamics')) s.camDynamics = getCheck('toggle-cam-dynamics', s.camDynamics);

      if (has('toggle-gyro')) s.gyroEnabled = getCheck('toggle-gyro', s.gyroEnabled);
      if (has('range-gyro-sens')) s.gyroSens = getNum('range-gyro-sens', s.gyroSens);
      if (has('toggle-gyro-starship')) s.gyroSteerRocket = getCheck('toggle-gyro-starship', s.gyroSteerRocket);
      if (has('toggle-gyro-inv-x')) s.gyroInvertX = getCheck('toggle-gyro-inv-x', s.gyroInvertX);
      if (has('toggle-gyro-inv-y')) s.gyroInvertY = getCheck('toggle-gyro-inv-y', s.gyroInvertY);

      if (has('range-touch-look')) s.touchLookSens = getNum('range-touch-look', s.touchLookSens);
      if (has('range-dpad-scale')) s.dpadScale = getNum('range-dpad-scale', s.dpadScale);
      if (has('range-dpad-opacity')) s.dpadOpacity = getNum('range-dpad-opacity', s.dpadOpacity);
      if (has('toggle-force-mobile')) s.forceMobileControls = getCheck('toggle-force-mobile', s.forceMobileControls);

      if (has('range-fov')) s.fov = Math.round(getNum('range-fov', s.fov));
      if (has('toggle-portrait-fov')) s.autoPortraitFov = getCheck('toggle-portrait-fov', s.autoPortraitFov);
      if (has('toggle-helmet-visor')) s.visorOverlay = getCheck('toggle-helmet-visor', s.visorOverlay);

      if (has('range-audio-vol')) s.masterVolume = Math.round(getNum('range-audio-vol', s.masterVolume));
      if (has('toggle-haptics')) s.haptics = getCheck('toggle-haptics', s.haptics);
      if (has('toggle-tod-cycle')) s.dayNightAutoCycle = getCheck('toggle-tod-cycle', s.dayNightAutoCycle);

      this.applyToRuntime();
      this.syncUI();
      this.save();
    }

    bindUI() {
      if (this._uiBound || typeof document === 'undefined') return;
      this._uiBound = true;

      const onClick = (id, fn) => {
        const el = document.getElementById(id);
        if (el && !el._astroBound) {
          el._astroBound = true;
          el.addEventListener('click', fn);
        }
      };
      const onInput = (id, ev, fn) => {
        const el = document.getElementById(id);
        if (el && !el._astroBound) {
          el._astroBound = true;
          el.addEventListener(ev, fn);
        }
      };

      onClick('preset-ultra', () => this.setRealismPreset('ultra'));
      onClick('preset-high', () => this.setRealismPreset('high'));
      onClick('preset-perf', () => this.setRealismPreset('perf'));

      onInput('toggle-fx-atmosphere', 'change', () => this.readFromUI());
      onInput('toggle-fx-bloom', 'change', () => this.readFromUI());
      onInput('toggle-fx-envmap', 'change', () => this.readFromUI());
      onInput('range-exposure', 'input', () => this.readFromUI());

      ['off', 'med', 'high'].forEach((q) => onClick('choice-shadow-' + q, () => this.setShadowQuality(q)));
      ['low', 'std', 'ultra'].forEach((d) => onClick('choice-stars-' + d, () => this.setStarDensity(d)));
      ['chase', 'cockpit', 'cinematic'].forEach((c) => onClick('choice-cam-' + c, () => this.setCamFraming(c)));

      onInput('toggle-flight-assist', 'change', () => this.readFromUI());
      onInput('range-flight-inertia', 'input', () => this.readFromUI());
      onInput('range-flight-sens', 'input', () => this.readFromUI());
      onInput('toggle-cam-dynamics', 'change', () => this.readFromUI());
    }
  }

  const settings = new SettingsController();
  AS.settings = settings;

  AS._registerHook('init', function (ctx) {
    settings.init(ctx);
  });
})();
