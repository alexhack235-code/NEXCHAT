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
  if (!AS.init) {
    AS.init = function (ctx) {
      AS._ctx = ctx || AS._ctx || {};
      AS._hooks.init.forEach(function (fn) {
        try { fn(AS._ctx); } catch (err) { console.error('[AstroShift] init hook error:', err); }
      });
    };
  }
  if (!AS.tick) {
    AS.tick = function (delta, now) {
      AS._hooks.tick.forEach(function (fn) {
        try { fn(delta, now); } catch (err) { console.error('[AstroShift] tick hook error:', err); }
      });
    };
  }
  if (!AS.onWarp) {
    AS.onWarp = function (worldId, worldDef) {
      AS._hooks.onWarp.forEach(function (fn) {
        try { fn(worldId, worldDef); } catch (err) { console.error('[AstroShift] onWarp hook error:', err); }
      });
    };
  }

  // Shared GLSL noise helpers (original procedural hash/value-noise, WebGL1-safe)
  const GLSL_NOISE = [
    'float hash31(vec3 p) {',
    '  p = fract(p * vec3(443.897, 441.423, 437.195));',
    '  p += dot(p, p.yzx + 19.19);',
    '  return fract((p.x + p.y) * p.z);',
    '}',
    'float vnoise3(vec3 p) {',
    '  vec3 i = floor(p);',
    '  vec3 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));',
    '  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));',
    '  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));',
    '  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));',
    '  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));',
    '  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));',
    '  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));',
    '  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));',
    '  float nx00 = mix(n000, n100, f.x);',
    '  float nx10 = mix(n010, n110, f.x);',
    '  float nx01 = mix(n001, n101, f.x);',
    '  float nx11 = mix(n011, n111, f.x);',
    '  float nxy0 = mix(nx00, nx10, f.y);',
    '  float nxy1 = mix(nx01, nx11, f.y);',
    '  return mix(nxy0, nxy1, f.z);',
    '}',
    'float fbm3(vec3 p) {',
    '  float sum = 0.0;',
    '  float amp = 0.5;',
    '  for (int i = 0; i < 4; i++) {',
    '    sum += amp * vnoise3(p);',
    '    p = p * 2.04 + vec3(1.7, 9.2, 4.3);',
    '    amp *= 0.5;',
    '  }',
    '  return sum;',
    '}'
  ].join('\n');

  const FULLSCREEN_QUAD_VERT = [
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = uv;',
    '  gl_Position = vec4(position.xy, 0.0, 1.0);',
    '}'
  ].join('\n');

  class ShaderManager {
    constructor() {
      this.ctx = null;
      this.THREE = null;
      this.renderer = null;
      this.scene = null;
      this.camera = null;

      this.envMap = null;
      this.envMapEnabled = true;
      this.atmosphereEnabled = true;
      this.bloomEnabled = true;
      this.exposure = 1.0;
      this.bloomThreshold = 0.86;
      this.bloomStrength = 0.34;
      this.starDensity = 'std';

      this._time = 0;
      this._animatedMaterials = [];
      this._atmosphereMeshes = [];
      this._starfieldSystems = [];
      this._shockwaves = [];
      this._pmremRT = null;

      // Dual-pass bloom composer resources
      this._composerReady = false;
      this._composerSupported = true;
      this._sceneRT = null;
      this._bloomRTA = null;
      this._bloomRTB = null;
      this._quadScene = null;
      this._quadCam = null;
      this._quadMesh = null;
      this._brightPassMat = null;
      this._blurMat = null;
      this._compositeMat = null;
      this._rtWidth = 0;
      this._rtHeight = 0;
    }

    init(ctx) {
      this.ctx = ctx || {};
      const THREE = this.ctx.THREE || window.THREE;
      if (!THREE) return;
      this.THREE = THREE;
      this.renderer = this.ctx.renderer || null;
      this.scene = this.ctx.scene || null;
      this.camera = this.ctx.camera || null;

      if (this.renderer && this.scene) {
        this.generateSpaceEnvMap(this.renderer);
        this.setEnvMapEnabled(this.envMapEnabled);
        this._initBloomComposer();
      }
    }

    _trackMaterial(mat) {
      if (mat && this._animatedMaterials.indexOf(mat) === -1) {
        this._animatedMaterials.push(mat);
      }
      return mat;
    }

    generateSpaceEnvMap(renderer) {
      const THREE = this.THREE || window.THREE;
      if (!THREE || !renderer) return null;

      try {
        // Build rich equirectangular environment texture (avoids SwiftShader WebGL1 PMREM fromScene NaN/black bug)
        const width = 512;
        const height = 256;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');

        // Base deep-space + atmospheric horizon gradient
        const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
        bgGrad.addColorStop(0.0, '#102448');   // Zenith deep cobalt
        bgGrad.addColorStop(0.38, '#1e4e7a');  // Upper sky/nebula blue
        bgGrad.addColorStop(0.50, '#5a96c8');  // Horizon scatter band
        bgGrad.addColorStop(0.64, '#1b2b3d');  // Lower bounce fill
        bgGrad.addColorStop(1.0, '#0c1322');   // Nadir ground bounce
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        // Warm golden solar lobe (right-upper hemisphere)
        const sunX = width * 0.68;
        const sunY = height * 0.30;
        const sunGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, width * 0.28);
        sunGrad.addColorStop(0.0, 'rgba(255, 248, 220, 1.0)');
        sunGrad.addColorStop(0.18, 'rgba(255, 212, 130, 0.92)');
        sunGrad.addColorStop(0.45, 'rgba(245, 158, 66, 0.45)');
        sunGrad.addColorStop(1.0, 'rgba(245, 158, 66, 0.0)');
        ctx.fillStyle = sunGrad;
        ctx.fillRect(0, 0, width, height);

        // Cool cyan nebula / rim bounce lobe (opposite hemisphere)
        const cyanX = width * 0.22;
        const cyanY = height * 0.46;
        const cyanGrad = ctx.createRadialGradient(cyanX, cyanY, 6, cyanX, cyanY, width * 0.30);
        cyanGrad.addColorStop(0.0, 'rgba(125, 232, 255, 0.90)');
        cyanGrad.addColorStop(0.35, 'rgba(56, 189, 248, 0.50)');
        cyanGrad.addColorStop(1.0, 'rgba(14, 165, 233, 0.0)');
        ctx.fillStyle = cyanGrad;
        ctx.fillRect(0, 0, width, height);

        // Specular bounce highlight panels for crisp metallic/copper panel edge sheen
        ctx.fillStyle = 'rgba(255, 236, 195, 0.85)';
        ctx.fillRect(width * 0.60, height * 0.24, width * 0.16, height * 0.08);
        ctx.fillStyle = 'rgba(103, 232, 249, 0.72)';
        ctx.fillRect(width * 0.14, height * 0.50, width * 0.16, height * 0.08);

        const eqTex = new THREE.CanvasTexture(canvas);
        eqTex.mapping = THREE.EquirectangularReflectionMapping;
        if (THREE.sRGBEncoding) eqTex.encoding = THREE.sRGBEncoding;
        eqTex.needsUpdate = true;

        let nextEnv = eqTex;
        let nextRT = null;

        if (typeof THREE.PMREMGenerator === 'function') {
          const pmrem = new THREE.PMREMGenerator(renderer);
          if (typeof pmrem.compileEquirectangularShader === 'function') {
            pmrem.compileEquirectangularShader();
          }
          const prevTone = renderer.toneMapping;
          const prevEnc = renderer.outputEncoding;
          const rt = pmrem.fromEquirectangular(eqTex);
          renderer.toneMapping = prevTone;
          renderer.outputEncoding = prevEnc;
          pmrem.dispose();

          if (rt && rt.texture) {
            nextRT = rt;
            nextEnv = rt.texture;
            eqTex.dispose();
          }
        }

        if (this._pmremRT && this._pmremRT.dispose) this._pmremRT.dispose();
        if (this.envMap && this.envMap.dispose && (!this._pmremRT || this.envMap !== this._pmremRT.texture)) {
          this.envMap.dispose();
        }
        this._pmremRT = nextRT;
        this.envMap = nextEnv;

        return this.envMap;
      } catch (err) {
        console.warn('[AstroShift.shaders] EnvMap generation skipped:', err);
        return null;
      }
    }

    setEnvMapEnabled(enabled) {
      this.envMapEnabled = !!enabled;
      if (this.scene) {
        this.scene.environment = (this.envMapEnabled && this.envMap) ? this.envMap : null;
        this.applyEnvMapToObject(this.scene, this.envMapEnabled ? 0.65 : 0.0);
      }
    }

    applyEnvMapToObject(root, intensity) {
      if (!root) return;
      const useEnv = this.envMapEnabled && this.envMap;
      const envVal = (typeof intensity === 'number') ? intensity : (useEnv ? 0.65 : 0.0);
      root.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((mat) => {
          if (mat && (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) {
            if (!mat.userData) mat.userData = {};
            if (mat.userData.baseEnvIntensity === undefined) {
              mat.userData.baseEnvIntensity = mat.envMapIntensity !== undefined ? mat.envMapIntensity : 1.0;
            }
            mat.envMap = useEnv ? this.envMap : null;
            mat.envMapIntensity = useEnv ? envVal : 0.0;
            mat.needsUpdate = true;
          }
        });
      });
    }

    setAtmosphereEnabled(enabled) {
      this.atmosphereEnabled = !!enabled;
      this._atmosphereMeshes.forEach((entry) => {
        if (entry && entry.mesh) {
          entry.mesh.visible = this.atmosphereEnabled && (entry.baseVisible !== false);
        }
      });
      if (this.ctx && this.ctx.refs && this.ctx.refs.skyMesh) {
        const isEarth = !this.ctx.gameState || this.ctx.gameState.currentWorld === 'earth';
        this.ctx.refs.skyMesh.visible = this.atmosphereEnabled && isEarth;
      }
    }

    registerAtmosphereMesh(mesh, baseVisible) {
      if (!mesh) return;
      this._atmosphereMeshes.push({ mesh: mesh, baseVisible: baseVisible !== false });
      mesh.visible = this.atmosphereEnabled && (baseVisible !== false);
    }

    // 1. Planetary & Nebula Fresnel/Rayleigh Atmosphere Shader
    createAtmosphereMaterial(colorOrOpts, rimPowerArg, intensityArg) {
      const THREE = this.THREE || window.THREE;
      let opts = {};
      if (colorOrOpts && typeof colorOrOpts === 'object' && !(colorOrOpts.isColor)) {
        opts = colorOrOpts;
      } else {
        opts = {
          color: colorOrOpts,
          rimPower: rimPowerArg,
          intensity: intensityArg
        };
      }

      const color = new THREE.Color(opts.color !== undefined ? opts.color : 0x38bdf8);
      const glowColor = new THREE.Color(opts.glowColor !== undefined ? opts.glowColor : color);
      const rimPower = typeof opts.rimPower === 'number' ? opts.rimPower : 3.2;
      const intensity = typeof opts.intensity === 'number' ? opts.intensity : 1.45;
      const opacity = typeof opts.opacity === 'number' ? opts.opacity : 0.85;
      const sunDir = opts.sunDir ? opts.sunDir.clone().normalize() : new THREE.Vector3(0.6, 0.5, 0.6).normalize();
      const side = opts.side !== undefined ? opts.side : THREE.FrontSide;
      const isBackSide = (side === THREE.BackSide);

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: color },
          uGlowColor: { value: glowColor },
          uRimPower: { value: rimPower },
          uIntensity: { value: intensity },
          uOpacity: { value: opacity },
          uSunDir: { value: sunDir },
          uTime: { value: this._time },
          uBackSide: { value: isBackSide ? 1.0 : 0.0 },
          uEnabled: { value: this.atmosphereEnabled ? 1.0 : 0.0 }
        },
        vertexShader: [
          'varying vec3 vViewNormal;',
          'varying vec3 vViewPos;',
          'varying vec3 vWorldNormal;',
          'void main() {',
          '  vViewNormal = normalize(normalMatrix * normal);',
          '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
          '  vViewPos = -mvPos.xyz;',
          '  vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);',
          '  gl_Position = projectionMatrix * mvPos;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor;',
          'uniform vec3 uGlowColor;',
          'uniform float uRimPower;',
          'uniform float uIntensity;',
          'uniform float uOpacity;',
          'uniform vec3 uSunDir;',
          'uniform float uTime;',
          'uniform float uBackSide;',
          'uniform float uEnabled;',
          'varying vec3 vViewNormal;',
          'varying vec3 vViewPos;',
          'varying vec3 vWorldNormal;',
          'void main() {',
          '  if (uEnabled < 0.5) discard;',
          '  vec3 N = normalize(vViewNormal);',
          '  vec3 V = normalize(vViewPos);',
          '  float ndotv = dot(N, V);',
          '  float rim = uBackSide > 0.5 ? pow(clamp(0.68 - ndotv, 0.0001, 1.0), uRimPower) : pow(clamp(1.0 - abs(ndotv), 0.0001, 1.0), uRimPower);',
          '  float sunFacing = smoothstep(-0.45, 0.85, dot(normalize(vWorldNormal), normalize(uSunDir)));',
          '  float scatter = mix(0.28, 1.15, sunFacing);',
          '  float shimmer = 0.94 + 0.06 * sin(uTime * 1.4 + vWorldNormal.y * 6.0);',
          '  vec3 col = mix(uColor, uGlowColor, clamp(rim * 1.2, 0.0, 1.0)) * uIntensity * scatter * shimmer;',
          '  float alpha = clamp(rim * uOpacity * scatter, 0.0, 1.0);',
          '  gl_FragColor = vec4(col * alpha, alpha);',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: side
      });
      mat.userData = { shaderType: 'atmosphere' };
      return this._trackMaterial(mat);
    }

    // 2. Animated Hexagonal Energy Shield + Fresnel Rim + Impact Ripple Shader
    createHexShieldMaterial(opts) {
      const THREE = this.THREE || window.THREE;
      opts = opts || {};
      const color = new THREE.Color(opts.color !== undefined ? opts.color : 0x00d9ff);
      const edgeColor = new THREE.Color(opts.edgeColor !== undefined ? opts.edgeColor : 0x80f8ff);

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: this._time },
          uColor: { value: color },
          uEdgeColor: { value: edgeColor },
          uOpacity: { value: opts.opacity !== undefined ? opts.opacity : 0.78 },
          uCharge: { value: opts.charge !== undefined ? opts.charge : 1.0 },
          uImpactTime: { value: -10.0 },
          uImpactPos: { value: new THREE.Vector3(0, 0, 1) }
        },
        vertexShader: [
          'varying vec3 vNormal;',
          'varying vec3 vViewPos;',
          'varying vec3 vLocalPos;',
          'varying vec2 vUv;',
          'void main() {',
          '  vUv = uv;',
          '  vLocalPos = normalize(position);',
          '  vNormal = normalize(normalMatrix * normal);',
          '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
          '  vViewPos = -mvPos.xyz;',
          '  gl_Position = projectionMatrix * mvPos;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform float uTime;',
          'uniform vec3 uColor;',
          'uniform vec3 uEdgeColor;',
          'uniform float uOpacity;',
          'uniform float uCharge;',
          'uniform float uImpactTime;',
          'uniform vec3 uImpactPos;',
          'varying vec3 vNormal;',
          'varying vec3 vViewPos;',
          'varying vec3 vLocalPos;',
          'varying vec2 vUv;',
          'float hexDist(vec2 p) {',
          '  p = abs(p);',
          '  float c = dot(p, normalize(vec2(1.0, 1.7320508)));',
          '  return max(c, p.x);',
          '}',
          'float hexGrid(vec2 uv, float scale) {',
          '  vec2 r = vec2(1.0, 1.7320508);',
          '  vec2 h = r * 0.5;',
          '  vec2 p = uv * scale;',
          '  vec2 a = mod(p, r) - h;',
          '  vec2 b = mod(p - h, r) - h;',
          '  vec2 gv = dot(a, a) < dot(b, b) ? a : b;',
          '  float d = 0.5 - hexDist(gv);',
          '  return smoothstep(0.0, 0.065, d);',
          '}',
          'void main() {',
          '  vec3 N = normalize(vNormal);',
          '  vec3 V = normalize(vViewPos);',
          '  float fresnel = pow(clamp(1.0 - abs(dot(N, V)), 0.0001, 1.0), 2.3);',
          '  vec2 sphereUv = vec2(atan(vLocalPos.z, vLocalPos.x) / 6.283185 + 0.5, asin(clamp(vLocalPos.y, -1.0, 1.0)) / 3.141592 + 0.5);',
          '  float hex = 1.0 - hexGrid(vec2(sphereUv.x * 2.0, sphereUv.y), 14.0);',
          '  float scan = 0.5 + 0.5 * sin(vLocalPos.y * 12.0 - uTime * 3.6);',
          '  float rippleAge = uTime - uImpactTime;',
          '  float impactDist = distance(normalize(vLocalPos), normalize(uImpactPos));',
          '  float ripple = 0.0;',
          '  if (rippleAge >= 0.0 && rippleAge < 1.6) {',
          '    float waveR = rippleAge * 1.45;',
          '    ripple = exp(-abs(impactDist - waveR) * 14.0) * (1.0 - rippleAge / 1.6);',
          '  }',
          '  float energy = fresnel * 1.15 + hex * (0.28 + 0.25 * scan) + ripple * 1.8;',
          '  vec3 col = mix(uColor, uEdgeColor, clamp(fresnel + ripple, 0.0, 1.0));',
          '  float alpha = clamp(energy * uOpacity * clamp(uCharge, 0.15, 1.2), 0.04, 0.98);',
          '  gl_FragColor = vec4(col * (0.85 + energy * 0.9), alpha);',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      mat.userData = { shaderType: 'hexShield' };
      return this._trackMaterial(mat);
    }

    // 3. Dynamic Boiling Solar Corona & Flare Shader
    createSolarCoronaMaterial(coreColorOrOpts, coronaColorArg) {
      const THREE = this.THREE || window.THREE;
      let opts = {};
      if (coreColorOrOpts && typeof coreColorOrOpts === 'object' && !coreColorOrOpts.isColor) {
        opts = coreColorOrOpts;
      } else {
        opts = { coreColor: coreColorOrOpts, coronaColor: coronaColorArg };
      }

      const coreColor = new THREE.Color(opts.coreColor !== undefined ? opts.coreColor : 0xfff3c4);
      const coronaColor = new THREE.Color(opts.coronaColor !== undefined ? opts.coronaColor : 0xff7b00);
      const intensity = opts.intensity !== undefined ? opts.intensity : 1.75;

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: this._time },
          uCoreColor: { value: coreColor },
          uCoronaColor: { value: coronaColor },
          uIntensity: { value: intensity }
        },
        vertexShader: [
          'varying vec3 vNormal;',
          'varying vec3 vViewPos;',
          'varying vec3 vObjPos;',
          'void main() {',
          '  vObjPos = normalize(position);',
          '  vNormal = normalize(normalMatrix * normal);',
          '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
          '  vViewPos = -mvPos.xyz;',
          '  gl_Position = projectionMatrix * mvPos;',
          '}'
        ].join('\n'),
        fragmentShader: [
          GLSL_NOISE,
          'uniform float uTime;',
          'uniform vec3 uCoreColor;',
          'uniform vec3 uCoronaColor;',
          'uniform float uIntensity;',
          'varying vec3 vNormal;',
          'varying vec3 vViewPos;',
          'varying vec3 vObjPos;',
          'void main() {',
          '  vec3 N = normalize(vNormal);',
          '  vec3 V = normalize(vViewPos);',
          '  float ndotv = clamp(dot(N, V), 0.0, 1.0);',
          '  vec3 p = vObjPos * 4.2 + vec3(uTime * 0.18, -uTime * 0.12, uTime * 0.14);',
          '  float gran = fbm3(p);',
          '  float flare = fbm3(vObjPos * 7.5 - vec3(uTime * 0.35));',
          '  float cells = smoothstep(0.22, 0.88, gran * 0.72 + flare * 0.42);',
          '  float rim = pow(max(1.0 - ndotv, 0.0001), 1.85);',
          '  vec3 col = mix(uCoronaColor, uCoreColor, clamp(cells * 0.85 + ndotv * 0.35, 0.0, 1.0));',
          '  col += uCoronaColor * rim * (0.9 + flare * 0.9);',
          '  gl_FragColor = vec4(col * uIntensity, 1.0);',
          '}'
        ].join('\n'),
        toneMapped: true
      });
      mat.userData = { shaderType: 'solarCorona' };
      return this._trackMaterial(mat);
    }

    // 4. Relativistic Bipolar Neutron Pulsar Jet & Accretion Shader
    createNeutronJetMaterial(opts) {
      const THREE = this.THREE || window.THREE;
      opts = opts || {};
      const color = new THREE.Color(opts.color !== undefined ? opts.color : 0x00e5ff);
      const coreColor = new THREE.Color(opts.coreColor !== undefined ? opts.coreColor : 0xe0fbff);
      const intensity = opts.intensity !== undefined ? opts.intensity : 2.1;
      const speed = opts.speed !== undefined ? opts.speed : 3.2;

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: this._time },
          uColor: { value: color },
          uCoreColor: { value: coreColor },
          uIntensity: { value: intensity },
          uSpeed: { value: speed }
        },
        vertexShader: [
          'varying vec2 vUv;',
          'varying vec3 vNormal;',
          'varying vec3 vViewPos;',
          'void main() {',
          '  vUv = uv;',
          '  vNormal = normalize(normalMatrix * normal);',
          '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
          '  vViewPos = -mvPos.xyz;',
          '  gl_Position = projectionMatrix * mvPos;',
          '}'
        ].join('\n'),
        fragmentShader: [
          GLSL_NOISE,
          'uniform float uTime;',
          'uniform vec3 uColor;',
          'uniform vec3 uCoreColor;',
          'uniform float uIntensity;',
          'uniform float uSpeed;',
          'varying vec2 vUv;',
          'varying vec3 vNormal;',
          'varying vec3 vViewPos;',
          'void main() {',
          '  vec3 N = normalize(vNormal);',
          '  vec3 V = normalize(vViewPos);',
          '  float centerBeam = pow(clamp(abs(dot(N, V)), 0.0001, 1.0), 0.75);',
          '  float radialFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.18, vUv.y);',
          '  float helix = sin(vUv.x * 18.8495 - vUv.y * 14.0 + uTime * uSpeed * 2.5) * 0.5 + 0.5;',
          '  float plasma = fbm3(vec3(vUv.x * 8.0, vUv.y * 12.0 - uTime * uSpeed, uTime * 0.4));',
          '  float energy = (0.45 + 0.55 * plasma) * (0.6 + 0.4 * helix) * radialFade * centerBeam;',
          '  vec3 col = mix(uColor, uCoreColor, clamp(energy * 1.25, 0.0, 1.0));',
          '  float alpha = clamp(energy * 1.15, 0.0, 0.96);',
          '  gl_FragColor = vec4(col * uIntensity * alpha, alpha);',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      mat.userData = { shaderType: 'neutronJet' };
      return this._trackMaterial(mat);
    }

    // 5. Expanding Neutron Implosion Shockwave Ring Shader
    createShockwaveMaterial(opts) {
      const THREE = this.THREE || window.THREE;
      opts = opts || {};
      const color = new THREE.Color(opts.color !== undefined ? opts.color : 0x00f2ff);
      const coreColor = new THREE.Color(opts.coreColor !== undefined ? opts.coreColor : 0xffffff);
      const intensity = opts.intensity !== undefined ? opts.intensity : 2.3;

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: this._time },
          uProgress: { value: opts.progress !== undefined ? opts.progress : 0.0 },
          uColor: { value: color },
          uCoreColor: { value: coreColor },
          uIntensity: { value: intensity }
        },
        vertexShader: [
          'varying vec2 vUv;',
          'void main() {',
          '  vUv = uv;',
          '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
          '}'
        ].join('\n'),
        fragmentShader: [
          GLSL_NOISE,
          'uniform float uTime;',
          'uniform float uProgress;',
          'uniform vec3 uColor;',
          'uniform vec3 uCoreColor;',
          'uniform float uIntensity;',
          'varying vec2 vUv;',
          'void main() {',
          '  vec2 centered = vUv * 2.0 - 1.0;',
          '  float r = length(centered);',
          '  if (r > 1.0) discard;',
          '  float angle = atan(centered.y, centered.x);',
          '  float turb = fbm3(vec3(cos(angle) * 3.0, sin(angle) * 3.0, uTime * 2.2));',
          '  float ringPos = 0.74 + (turb - 0.5) * 0.09;',
          '  float outerRing = exp(-abs(r - ringPos) * 18.0);',
          '  float innerEcho = exp(-abs(r - (ringPos - 0.16)) * 22.0) * 0.55;',
          '  float fade = (1.0 - smoothstep(0.55, 1.0, uProgress));',
          '  float intensity = (outerRing + innerEcho) * fade;',
          '  vec3 col = mix(uColor, uCoreColor, clamp(outerRing * 1.1, 0.0, 1.0));',
          '  float alpha = clamp(intensity * 1.2, 0.0, 1.0);',
          '  gl_FragColor = vec4(col * uIntensity * alpha, alpha);',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      mat.userData = { shaderType: 'shockwave' };
      return this._trackMaterial(mat);
    }

    // Helper for quick visual shockwave pulse
    triggerShockwave(pos, maxRadius, colorHex) {
      const THREE = this.THREE || window.THREE;
      if (!THREE || !this.scene) return null;
      const geo = new THREE.PlaneGeometry(2, 2);
      const mat = this.createShockwaveMaterial({ color: colorHex || 0x00f2ff });
      const mesh = new THREE.Mesh(geo, mat);
      if (pos) mesh.position.copy(pos);
      mesh.rotation.x = -Math.PI / 2;
      this.scene.add(mesh);

      const entry = {
        mesh: mesh,
        mat: mat,
        age: 0,
        duration: 2.2,
        maxRadius: maxRadius || 480
      };
      this._shockwaves.push(entry);
      return entry;
    }

    // 6. Multi-Layer Twinkling Deep-Space Starfield + Colored Nebula Dust Clouds
    createStarfieldSystem(countOrPreset) {
      const THREE = this.THREE || window.THREE;
      const densityMap = { low: 800, std: 2500, ultra: 6000 };
      let maxStars = 6000;
      let activeCount = 2500;
      if (typeof countOrPreset === 'string' && densityMap[countOrPreset]) {
        activeCount = densityMap[countOrPreset];
        this.starDensity = countOrPreset;
      } else if (typeof countOrPreset === 'number' && countOrPreset > 0) {
        activeCount = Math.round(countOrPreset);
        maxStars = Math.max(maxStars, activeCount);
      }

      const group = new THREE.Group();
      group.name = 'AstroShiftStarfieldSystem';

      const starGeo = new THREE.BufferGeometry();
      const positions = new Float32Array(maxStars * 3);
      const colors = new Float32Array(maxStars * 3);
      const sizes = new Float32Array(maxStars);
      const phases = new Float32Array(maxStars);

      const palette = [
        new THREE.Color(0x9bb8ff), // O/B blue-white
        new THREE.Color(0xcad7ff), // A blue-white
        new THREE.Color(0xf8f7ff), // F white
        new THREE.Color(0xfff4ea), // G warm white
        new THREE.Color(0xffd2a1), // K amber
        new THREE.Color(0xffb56c)  // M giant gold
      ];

      for (let i = 0; i < maxStars; i++) {
        const theta = Math.random() * Math.PI * 2;
        const u = Math.random() * 2 - 1;
        const phi = Math.acos(u);
        const radius = 1400 + Math.random() * 4200;

        positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = radius * Math.cos(phi);
        positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

        const c = palette[Math.floor(Math.random() * palette.length)];
        const lum = 0.65 + Math.random() * 0.55;
        colors[i * 3] = c.r * lum;
        colors[i * 3 + 1] = c.g * lum;
        colors[i * 3 + 2] = c.b * lum;

        sizes[i] = 2.0 + Math.pow(Math.random(), 2.5) * 9.5;
        phases[i] = Math.random() * Math.PI * 2;
      }

      starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      starGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
      starGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      starGeo.setDrawRange(0, Math.min(activeCount, maxStars));

      const starMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: this._time },
          uOpacity: { value: 1.0 },
          uPixelRatio: { value: this.renderer ? this.renderer.getPixelRatio() : 1.0 }
        },
        vertexShader: [
          'attribute vec3 aColor;',
          'attribute float aSize;',
          'attribute float aPhase;',
          'uniform float uTime;',
          'uniform float uPixelRatio;',
          'varying vec3 vColor;',
          'varying float vTwinkle;',
          'void main() {',
          '  vColor = aColor;',
          '  vTwinkle = 0.65 + 0.35 * sin(uTime * 2.2 + aPhase);',
          '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
          '  gl_PointSize = clamp(aSize * uPixelRatio * (1800.0 / max(-mvPos.z, 200.0)), 1.2, 14.0);',
          '  gl_Position = projectionMatrix * mvPos;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform float uOpacity;',
          'varying vec3 vColor;',
          'varying float vTwinkle;',
          'void main() {',
          '  vec2 d = gl_PointCoord - vec2(0.5);',
          '  float dist = length(d) * 2.0;',
          '  if (dist > 1.0) discard;',
          '  float core = exp(-dist * dist * 5.2);',
          '  float alpha = core * vTwinkle * uOpacity;',
          '  gl_FragColor = vec4(vColor * (0.9 + core * 0.7), alpha);',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      this._trackMaterial(starMat);

      const starPoints = new THREE.Points(starGeo, starMat);
      starPoints.frustumCulled = false;
      group.add(starPoints);

      // Colored Nebula Dust Cloud Layer
      const maxNebula = 420;
      const nebGeo = new THREE.BufferGeometry();
      const nebPos = new Float32Array(maxNebula * 3);
      const nebCol = new Float32Array(maxNebula * 3);
      const nebSize = new Float32Array(maxNebula);
      const nebPalette = [
        new THREE.Color(0x0ea5e9),
        new THREE.Color(0x6366f1),
        new THREE.Color(0xec4899),
        new THREE.Color(0xf59e0b)
      ];

      for (let i = 0; i < maxNebula; i++) {
        const theta = Math.random() * Math.PI * 2;
        const band = (Math.random() - 0.5) * 0.65;
        const radius = 1900 + Math.random() * 2600;
        nebPos[i * 3] = radius * Math.cos(band) * Math.cos(theta);
        nebPos[i * 3 + 1] = radius * Math.sin(band);
        nebPos[i * 3 + 2] = radius * Math.cos(band) * Math.sin(theta);

        const nc = nebPalette[i % nebPalette.length];
        nebCol[i * 3] = nc.r;
        nebCol[i * 3 + 1] = nc.g;
        nebCol[i * 3 + 2] = nc.b;
        nebSize[i] = 180 + Math.random() * 260;
      }

      nebGeo.setAttribute('position', new THREE.BufferAttribute(nebPos, 3));
      nebGeo.setAttribute('aColor', new THREE.BufferAttribute(nebCol, 3));
      nebGeo.setAttribute('aSize', new THREE.BufferAttribute(nebSize, 1));
      nebGeo.setDrawRange(0, Math.min(maxNebula, Math.round(activeCount * 0.08)));

      const nebMat = new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0.14 },
          uPixelRatio: { value: this.renderer ? this.renderer.getPixelRatio() : 1.0 }
        },
        vertexShader: [
          'attribute vec3 aColor;',
          'attribute float aSize;',
          'uniform float uPixelRatio;',
          'varying vec3 vColor;',
          'void main() {',
          '  vColor = aColor;',
          '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
          '  gl_PointSize = clamp(aSize * uPixelRatio * (1200.0 / max(-mvPos.z, 300.0)), 12.0, 140.0);',
          '  gl_Position = projectionMatrix * mvPos;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform float uOpacity;',
          'varying vec3 vColor;',
          'void main() {',
          '  vec2 d = gl_PointCoord - vec2(0.5);',
          '  float dist = length(d) * 2.0;',
          '  if (dist > 1.0) discard;',
          '  float soft = pow(max(1.0 - dist, 0.0001), 2.2);',
          '  gl_FragColor = vec4(vColor * soft * uOpacity, soft * uOpacity);',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });

      const nebulaPoints = new THREE.Points(nebGeo, nebMat);
      nebulaPoints.frustumCulled = false;
      group.add(nebulaPoints);

      const sys = {
        group: group,
        points: starPoints,
        nebulaPoints: nebulaPoints,
        setOpacity: function (val) {
          starMat.uniforms.uOpacity.value = val;
          nebMat.uniforms.uOpacity.value = val * 0.14;
        },
        setDensity: function (presetOrCount) {
          const target = typeof presetOrCount === 'string'
            ? (densityMap[presetOrCount] || 2500)
            : (Number(presetOrCount) || 2500);
          starGeo.setDrawRange(0, Math.max(100, Math.min(maxStars, target)));
          nebGeo.setDrawRange(0, Math.max(40, Math.min(maxNebula, Math.round(target * 0.08))));
        }
      };

      this._starfieldSystems.push(sys);
      return sys;
    }

    setStarDensity(densityKey) {
      this.starDensity = densityKey || 'std';
      const densityMap = { low: 800, std: 2500, ultra: 6000 };
      const target = densityMap[this.starDensity] || 2500;

      this._starfieldSystems.forEach((sys) => {
        if (sys && typeof sys.setDensity === 'function') sys.setDensity(target);
      });

      // Also adjust dom.html legacy cosmicStarfield if present
      if (this.ctx && this.ctx.refs && this.ctx.refs.cosmicStarfield) {
        const sf = this.ctx.refs.cosmicStarfield;
        if (sf.geometry && sf.geometry.attributes && sf.geometry.attributes.position) {
          const maxLegacy = sf.geometry.attributes.position.count;
          const frac = this.starDensity === 'low' ? 0.32 : (this.starDensity === 'ultra' ? 1.0 : 0.72);
          sf.geometry.setDrawRange(0, Math.max(200, Math.floor(maxLegacy * frac)));
        }
        if (sf.material) {
          sf.material.size = this.starDensity === 'ultra' ? 2.8 : (this.starDensity === 'low' ? 1.8 : 2.2);
        }
      }
    }

    // ============================================================
    // DUAL-PASS BLOOM POST-FX COMPOSER (WebGLRenderTarget + ACESFilmic)
    // ============================================================
    _initBloomComposer() {
      const THREE = this.THREE || window.THREE;
      if (!THREE || !this.renderer) return;

      try {
        const gl = this.renderer.getContext();
        if (!gl) {
          this._composerSupported = false;
          return;
        }

        const size = new THREE.Vector2();
        this.renderer.getDrawingBufferSize(size);
        const w = Math.max(2, Math.floor(size.x));
        const h = Math.max(2, Math.floor(size.y));

        const rtParams = {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          format: THREE.RGBAFormat,
          type: THREE.UnsignedByteType,
          encoding: this.renderer.outputEncoding || THREE.sRGBEncoding,
          depthBuffer: true,
          stencilBuffer: false
        };
        const bloomParams = {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          format: THREE.RGBAFormat,
          type: THREE.UnsignedByteType,
          depthBuffer: false,
          stencilBuffer: false
        };

        this._sceneRT = new THREE.WebGLRenderTarget(w, h, rtParams);
        const bw = Math.max(2, Math.floor(w / 2));
        const bh = Math.max(2, Math.floor(h / 2));
        this._bloomRTA = new THREE.WebGLRenderTarget(bw, bh, bloomParams);
        this._bloomRTB = new THREE.WebGLRenderTarget(bw, bh, bloomParams);
        this._rtWidth = w;
        this._rtHeight = h;

        this._quadScene = new THREE.Scene();
        this._quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

        // Pass 1: Bright-pass extract
        this._brightPassMat = new THREE.ShaderMaterial({
          toneMapped: false,
          depthTest: false,
          depthWrite: false,
          uniforms: {
            tDiffuse: { value: null },
            uThreshold: { value: this.bloomThreshold },
            uKnee: { value: 0.12 }
          },
          vertexShader: FULLSCREEN_QUAD_VERT,
          fragmentShader: [
            'uniform sampler2D tDiffuse;',
            'uniform float uThreshold;',
            'uniform float uKnee;',
            'varying vec2 vUv;',
            'void main() {',
            '  vec4 tex = texture2D(tDiffuse, vUv);',
            '  float lum = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));',
            '  float soft = clamp((lum - (uThreshold - uKnee)) / (2.0 * uKnee + 0.0001), 0.0, 1.0);',
            '  float contrib = max(lum - uThreshold, 0.0) + soft * soft * uKnee;',
            '  float scale = contrib / max(lum, 0.0001);',
            '  gl_FragColor = vec4(tex.rgb * clamp(scale, 0.0, 2.0), 1.0);',
            '}'
          ].join('\n')
        });

        // Pass 2: Separable 9-tap Gaussian Blur
        this._blurMat = new THREE.ShaderMaterial({
          toneMapped: false,
          depthTest: false,
          depthWrite: false,
          uniforms: {
            tDiffuse: { value: null },
            uTexelSize: { value: new THREE.Vector2(1 / bw, 1 / bh) },
            uDirection: { value: new THREE.Vector2(1, 0) }
          },
          vertexShader: FULLSCREEN_QUAD_VERT,
          fragmentShader: [
            'uniform sampler2D tDiffuse;',
            'uniform vec2 uTexelSize;',
            'uniform vec2 uDirection;',
            'varying vec2 vUv;',
            'void main() {',
            '  vec2 stepUv = uTexelSize * uDirection * 1.45;',
            '  vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;',
            '  sum += texture2D(tDiffuse, vUv + stepUv * 1.384615).rgb * 0.316216;',
            '  sum += texture2D(tDiffuse, vUv - stepUv * 1.384615).rgb * 0.316216;',
            '  sum += texture2D(tDiffuse, vUv + stepUv * 3.230769).rgb * 0.070270;',
            '  sum += texture2D(tDiffuse, vUv - stepUv * 3.230769).rgb * 0.070270;',
            '  gl_FragColor = vec4(sum, 1.0);',
            '}'
          ].join('\n')
        });

        // Pass 3: Final Composite with soft highlight rolloff
        this._compositeMat = new THREE.ShaderMaterial({
          toneMapped: false,
          depthTest: false,
          depthWrite: false,
          uniforms: {
            tScene: { value: null },
            tBloom: { value: null },
            uBloomStrength: { value: this.bloomStrength },
            uExposure: { value: this.exposure }
          },
          vertexShader: FULLSCREEN_QUAD_VERT,
          fragmentShader: [
            'uniform sampler2D tScene;',
            'uniform sampler2D tBloom;',
            'uniform float uBloomStrength;',
            'uniform float uExposure;',
            'varying vec2 vUv;',
            'void main() {',
            '  vec3 baseCol = texture2D(tScene, vUv).rgb;',
            '  vec3 bloomCol = texture2D(tBloom, vUv).rgb;',
            '  vec3 col = baseCol + bloomCol * uBloomStrength * (1.0 - baseCol * 0.35);',
            '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
            '}'
          ].join('\n')
        });

        const quadGeo = new THREE.PlaneGeometry(2, 2);
        this._quadMesh = new THREE.Mesh(quadGeo, this._brightPassMat);
        this._quadMesh.frustumCulled = false;
        this._quadScene.add(this._quadMesh);

        this._composerReady = true;
      } catch (err) {
        console.warn('[AstroShift.shaders] Bloom composer fallback engaged:', err);
        this._composerSupported = false;
        this._composerReady = false;
      }
    }

    resize(width, height) {
      if (!this._composerReady || !this.renderer || !this.THREE) return;
      const size = new this.THREE.Vector2();
      this.renderer.getDrawingBufferSize(size);
      const w = Math.max(2, Math.floor(size.x || width || window.innerWidth));
      const h = Math.max(2, Math.floor(size.y || height || window.innerHeight));
      if (w === this._rtWidth && h === this._rtHeight) return;

      this._rtWidth = w;
      this._rtHeight = h;
      const bw = Math.max(2, Math.floor(w / 2));
      const bh = Math.max(2, Math.floor(h / 2));

      if (this._sceneRT) this._sceneRT.setSize(w, h);
      if (this._bloomRTA) this._bloomRTA.setSize(bw, bh);
      if (this._bloomRTB) this._bloomRTB.setSize(bw, bh);
      if (this._blurMat) this._blurMat.uniforms.uTexelSize.value.set(1 / bw, 1 / bh);
    }

    setBloomEnabled(enabled) {
      this.bloomEnabled = !!enabled;
      if (this.bloomEnabled && !this._composerReady && this._composerSupported) {
        this._initBloomComposer();
      }
    }

    setExposure(val) {
      const exp = Math.max(0.5, Math.min(2.5, Number(val) || 1.0));
      this.exposure = exp;
      if (this.renderer) {
        this.renderer.toneMappingExposure = exp;
      }
      if (this._compositeMat) {
        this._compositeMat.uniforms.uExposure.value = exp;
      }
    }

    render(scene, camera) {
      const targetScene = scene || this.scene;
      const targetCam = camera || this.camera;
      const renderer = this.renderer;
      if (!renderer || !targetScene || !targetCam) return;

      if (!this.bloomEnabled || !this._composerReady || !this._composerSupported) {
        renderer.toneMappingExposure = this.exposure;
        renderer.setRenderTarget(null);
        renderer.render(targetScene, targetCam);
        return;
      }

      // Ensure render target dimensions stay matched to drawing buffer (resolution scaling / resize)
      this.resize();

      const prevToneMapping = renderer.toneMapping;
      const prevToneMappingExposure = renderer.toneMappingExposure;
      const prevOutputEncoding = renderer.outputEncoding;
      const prevAutoClear = renderer.autoClear;

      try {
        // Render scene into _sceneRT with active toneMapping (ACESFilmic) + exposure + sRGB encoding
        renderer.toneMapping = prevToneMapping;
        renderer.toneMappingExposure = this.exposure;
        renderer.outputEncoding = prevOutputEncoding;
        renderer.autoClear = true;
        if (this._sceneRT && this._sceneRT.texture) {
          this._sceneRT.texture.encoding = prevOutputEncoding;
        }

        // Pass 1: Scene -> _sceneRT
        renderer.setRenderTarget(this._sceneRT);
        renderer.clear();
        renderer.render(targetScene, targetCam);

        // Pass 2: Bright-pass -> _bloomRTA
        this._brightPassMat.uniforms.tDiffuse.value = this._sceneRT.texture;
        this._brightPassMat.uniforms.uThreshold.value = this.bloomThreshold;
        this._quadMesh.material = this._brightPassMat;
        renderer.setRenderTarget(this._bloomRTA);
        renderer.clear();
        renderer.render(this._quadScene, this._quadCam);

        // Pass 3: Horizontal Gaussian Blur _bloomRTA -> _bloomRTB
        this._blurMat.uniforms.tDiffuse.value = this._bloomRTA.texture;
        this._blurMat.uniforms.uDirection.value.set(1.0, 0.0);
        this._quadMesh.material = this._blurMat;
        renderer.setRenderTarget(this._bloomRTB);
        renderer.clear();
        renderer.render(this._quadScene, this._quadCam);

        // Pass 4: Vertical Gaussian Blur _bloomRTB -> _bloomRTA
        this._blurMat.uniforms.tDiffuse.value = this._bloomRTB.texture;
        this._blurMat.uniforms.uDirection.value.set(0.0, 1.0);
        renderer.setRenderTarget(this._bloomRTA);
        renderer.clear();
        renderer.render(this._quadScene, this._quadCam);

        // Pass 5: Composite with soft highlight rolloff -> Screen
        this._compositeMat.uniforms.tScene.value = this._sceneRT.texture;
        this._compositeMat.uniforms.tBloom.value = this._bloomRTA.texture;
        this._compositeMat.uniforms.uBloomStrength.value = this.bloomStrength;
        this._compositeMat.uniforms.uExposure.value = this.exposure;
        this._quadMesh.material = this._compositeMat;
        renderer.setRenderTarget(null);
        renderer.clear();
        renderer.render(this._quadScene, this._quadCam);
      } catch (err) {
        console.warn('[AstroShift.shaders] Bloom pass error, falling back to direct render:', err);
        this._composerSupported = false;
        renderer.toneMapping = prevToneMapping;
        renderer.toneMappingExposure = prevToneMappingExposure;
        renderer.outputEncoding = prevOutputEncoding;
        renderer.autoClear = prevAutoClear;
        renderer.setRenderTarget(null);
        renderer.render(targetScene, targetCam);
        return;
      }

      renderer.toneMapping = prevToneMapping;
      renderer.toneMappingExposure = prevToneMappingExposure;
      renderer.outputEncoding = prevOutputEncoding;
      renderer.autoClear = prevAutoClear;
    }

    update(delta, now) {
      const dt = Math.min(delta || 0.016, 0.1);
      this._time += dt;

      for (let i = 0; i < this._animatedMaterials.length; i++) {
        const mat = this._animatedMaterials[i];
        if (mat && mat.uniforms && mat.uniforms.uTime) {
          mat.uniforms.uTime.value = this._time;
        }
      }

      for (let i = this._shockwaves.length - 1; i >= 0; i--) {
        const sw = this._shockwaves[i];
        sw.age += dt;
        const p = Math.min(1.0, sw.age / sw.duration);
        const radius = Math.max(1.0, p * sw.maxRadius);
        sw.mesh.scale.set(radius, radius, 1);
        if (sw.mat && sw.mat.uniforms && sw.mat.uniforms.uProgress) {
          sw.mat.uniforms.uProgress.value = p;
        }
        if (sw.age >= sw.duration) {
          if (sw.mesh.parent) sw.mesh.parent.remove(sw.mesh);
          if (sw.mesh.geometry) sw.mesh.geometry.dispose();
          if (sw.mat) {
            const matIdx = this._animatedMaterials.indexOf(sw.mat);
            if (matIdx !== -1) this._animatedMaterials.splice(matIdx, 1);
            sw.mat.dispose();
          }
          this._shockwaves.splice(i, 1);
        }
      }
    }
  }

  const shaders = new ShaderManager();
  AS.shaders = shaders;

  AS._registerHook('init', function (ctx) {
    shaders.init(ctx);
  });
  AS._registerHook('tick', function (delta, now) {
    shaders.update(delta, now);
  });
})();
