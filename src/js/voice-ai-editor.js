/**
 * =============================================================================
 * NEXCHAT - Voice AI Editor & Customizer (v1.0)
 * User-facing voice editing panel: real-time pitch/speed sliders, ElevenLabs
 * persona selection, voice effect presets, and live audition preview.
 * Integrates with chronexx-voice-personas.js and /api/tts ElevenLabs pipeline.
 * STRICTLY ZERO EMOJIS - FontAwesome 6 vector glyphs only.
 * =============================================================================
 */

(function () {
  'use strict';

  const STORAGE_KEY_PITCH = 'nex_voice_ai_pitch';
  const STORAGE_KEY_SPEED = 'nex_voice_ai_speed';
  const STORAGE_KEY_EFFECT = 'nex_voice_ai_effect';
  const STORAGE_KEY_PERSONA = 'nex_chronexx_voice_persona';

  async function getAuthHeaders(baseHeaders = {}) {
    const headers = { ...baseHeaders };
    try {
      const authObj = typeof window !== 'undefined' ? (window.auth || window.firebaseAuth) : null;
      if (authObj) {
        if (!authObj.currentUser && typeof authObj.authStateReady === 'function') {
          await Promise.race([
            authObj.authStateReady().catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 600))
          ]);
        }
        const token = await authObj.currentUser?.getIdToken?.();
        if (token) headers['Authorization'] = `Bearer ${token}`;
      }
    } catch (_) {}
    return headers;
  }

  const VOICE_EFFECTS = [
    { id: 'none', name: 'Natural', icon: 'fa-microphone', color: '#00f3ff', desc: 'Clean, unprocessed voice' },
    { id: 'deep', name: 'Deep Bass', icon: 'fa-wave-square', color: '#a855f7', desc: 'Lower pitch with bass boost' },
    { id: 'bright', name: 'Crystal', icon: 'fa-diamond', color: '#ffd700', desc: 'High clarity, bright overtones' },
    { id: 'radio', name: 'Radio', icon: 'fa-tower-broadcast', color: '#ff6b35', desc: 'Compressed FM broadcast tone' },
    { id: 'whisper', name: 'Whisper', icon: 'fa-wind', color: '#6ee7b7', desc: 'Soft, intimate ASMR style' },
    { id: 'robot', name: 'Robotic', icon: 'fa-robot', color: '#00ff66', desc: 'Cyber vocoder modulation' }
  ];

  const ELEVEN_PERSONAS = [
    { id: 'gemini_natural', name: 'Gemini Neural', voiceId: 'EXAVITQu4vr4xnSDxMaL', color: '#00f3ff' },
    { id: 'cyber_operative', name: 'Cyberpunk Operative', voiceId: 'IKne3meq5aSn9XLyUdCD', color: '#a855f7' },
    { id: 'neural_synth', name: 'Neural Synthesizer', voiceId: 'FGY2WhTYpPnrIDTdsKH5', color: '#ffd700' },
    { id: 'tactical_commander', name: 'Tactical Commander', voiceId: 'JBFqnCBsd6RMkjVDRZzb', color: '#ff6b35' },
    { id: 'subzero_whisper', name: 'Sub-Zero Whisper', voiceId: 'SAz9YHcvj6GT2YYXdXww', color: '#6ee7b7' }
  ];

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  class VoiceAIEditor {
    constructor() {
      this.pitch = parseFloat(localStorage.getItem(STORAGE_KEY_PITCH)) || 1.0;
      this.speed = parseFloat(localStorage.getItem(STORAGE_KEY_SPEED)) || 1.0;
      this.activeEffect = localStorage.getItem(STORAGE_KEY_EFFECT) || 'none';
      this.activePersonaId = localStorage.getItem(STORAGE_KEY_PERSONA) || 'gemini_natural';
      this.isPreviewPlaying = false;
      this._previewAudio = null;
      this.audioCtx = null;

      this.init();
    }

    init() {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.bindDOM());
      } else {
        this.bindDOM();
      }
    }

    bindDOM() {
      this.injectSettingsAction();
    }

    // Inject "Voice AI" action into the chat settings/hub area
    injectSettingsAction() {
      const hub = document.getElementById('attachmentPopupHub');
      if (hub && !document.getElementById('hubActionVoiceAIEditor')) {
        const item = document.createElement('div');
        item.className = 'attach-hub-item';
        item.id = 'hubActionVoiceAIEditor';
        item.innerHTML = `
          <div class="attach-hub-icon" style="background:rgba(0,243,255,0.15);"><i class="fa-solid fa-sliders" style="color:#00f3ff;"></i></div>
          <span>Voice AI</span>
        `;
        item.addEventListener('click', () => {
          hub.style.display = 'none';
          this.openEditor();
        });
        hub.appendChild(item);
      }

      // Also add voice edit button to NextGen Eight Suite if present
      const ngSuite = document.querySelector('.nextgen-voice-controls, .nextgen-audio-tools');
      if (ngSuite && !ngSuite.querySelector('.voice-ai-edit-trigger')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'voice-ai-edit-trigger';
        btn.style.cssText = 'background:rgba(0,243,255,0.1); border:1px solid rgba(0,243,255,0.3); color:#00f3ff; padding:4px 10px; border-radius:6px; font-size:11px; cursor:pointer; display:flex; align-items:center; gap:4px;';
        btn.innerHTML = '<i class="fa-solid fa-sliders"></i> Voice AI Editor';
        btn.addEventListener('click', () => this.openEditor());
        ngSuite.appendChild(btn);
      }
    }

    openEditor() {
      let modal = document.getElementById('voiceAIEditorModal');
      if (!modal) {
        modal = this.createModal();
        document.body.appendChild(modal);
      }

      this.refreshUI();
      modal.style.display = 'flex';
      requestAnimationFrame(() => modal.classList.add('visible'));
      if (typeof window.playCyberSfx === 'function') window.playCyberSfx('sonar');
    }

    closeEditor() {
      const modal = document.getElementById('voiceAIEditorModal');
      if (modal) {
        modal.classList.remove('visible');
        setTimeout(() => { modal.style.display = 'none'; }, 200);
      }
      this.stopPreview();
    }

    createModal() {
      const modal = document.createElement('div');
      modal.id = 'voiceAIEditorModal';
      modal.className = 'cyber-modal-overlay';
      modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.9); backdrop-filter:blur(12px); display:none; align-items:center; justify-content:center; z-index:99999; padding:12px; transition:opacity 0.2s;';

      modal.innerHTML = `
        <div class="voice-ai-editor-panel" style="background:#0a0e18; border:1px solid rgba(0,243,255,0.25); border-radius:16px; max-width:520px; width:100%; max-height:92vh; overflow-y:auto; padding:0; box-shadow:0 0 40px rgba(0,243,255,0.12);">
          <!-- Header -->
          <div style="padding:18px 20px 14px; border-bottom:1px solid rgba(255,255,255,0.06); display:flex; justify-content:space-between; align-items:center; position:sticky; top:0; background:#0a0e18; z-index:2; border-radius:16px 16px 0 0;">
            <div style="display:flex; align-items:center; gap:10px;">
              <div style="width:36px; height:36px; border-radius:10px; background:linear-gradient(135deg, rgba(0,243,255,0.2), rgba(168,85,247,0.2)); display:flex; align-items:center; justify-content:center;">
                <i class="fa-solid fa-wand-magic-sparkles" style="color:#00f3ff; font-size:16px;"></i>
              </div>
              <div>
                <h3 style="margin:0; font-size:16px; font-weight:800; color:#fff;">Voice AI Editor</h3>
                <span style="font-size:10px; color:#64748b; font-weight:600; letter-spacing:0.5px;">CUSTOMIZE YOUR VOICE EXPERIENCE</span>
              </div>
            </div>
            <button type="button" id="closeVoiceAIEditorBtn" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); width:32px; height:32px; border-radius:8px; color:#94a3b8; font-size:14px; cursor:pointer; display:flex; align-items:center; justify-content:center;">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <div style="padding:16px 20px 20px;">
            <!-- Persona Selection -->
            <div style="margin-bottom:20px;">
              <div style="display:flex; align-items:center; gap:6px; margin-bottom:10px;">
                <i class="fa-solid fa-microphone-lines" style="color:#00f3ff; font-size:12px;"></i>
                <span style="font-size:12px; font-weight:700; color:#94a3b8; text-transform:uppercase; letter-spacing:0.5px;">Neural Voice Persona</span>
              </div>
              <div id="voiceAIPersonaGrid" style="display:grid; grid-template-columns:1fr 1fr; gap:8px;"></div>
            </div>

            <!-- Pitch Slider -->
            <div style="margin-bottom:16px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <div style="display:flex; align-items:center; gap:6px;">
                  <i class="fa-solid fa-chart-line" style="color:#a855f7; font-size:11px;"></i>
                  <span style="font-size:11px; font-weight:700; color:#94a3b8; text-transform:uppercase;">Pitch</span>
                </div>
                <span id="voiceAIPitchValue" style="font-size:12px; font-weight:700; color:#a855f7; font-family:monospace;">1.00x</span>
              </div>
              <input type="range" id="voiceAIPitchSlider" min="0.5" max="2.0" step="0.05" value="${this.pitch}" style="width:100%; accent-color:#a855f7; height:4px;">
            </div>

            <!-- Speed Slider -->
            <div style="margin-bottom:20px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <div style="display:flex; align-items:center; gap:6px;">
                  <i class="fa-solid fa-gauge-high" style="color:#ffd700; font-size:11px;"></i>
                  <span style="font-size:11px; font-weight:700; color:#94a3b8; text-transform:uppercase;">Speed</span>
                </div>
                <span id="voiceAISpeedValue" style="font-size:12px; font-weight:700; color:#ffd700; font-family:monospace;">1.00x</span>
              </div>
              <input type="range" id="voiceAISpeedSlider" min="0.5" max="2.0" step="0.05" value="${this.speed}" style="width:100%; accent-color:#ffd700; height:4px;">
            </div>

            <!-- Voice Effects -->
            <div style="margin-bottom:20px;">
              <div style="display:flex; align-items:center; gap:6px; margin-bottom:10px;">
                <i class="fa-solid fa-waveform" style="color:#00ff66; font-size:12px;"></i>
                <span style="font-size:12px; font-weight:700; color:#94a3b8; text-transform:uppercase; letter-spacing:0.5px;">Voice Effect</span>
              </div>
              <div id="voiceAIEffectsGrid" style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px;"></div>
            </div>

            <!-- Preview Section -->
            <div style="background:rgba(0,243,255,0.04); border:1px solid rgba(0,243,255,0.15); border-radius:12px; padding:14px; margin-bottom:16px;">
              <div style="display:flex; align-items:center; gap:6px; margin-bottom:10px;">
                <i class="fa-solid fa-headphones" style="color:#00f3ff; font-size:12px;"></i>
                <span style="font-size:11px; font-weight:700; color:#00f3ff; text-transform:uppercase;">Live Audition</span>
              </div>
              <textarea id="voiceAIPreviewText" rows="2" maxlength="300" placeholder="Type custom text to preview, or use default..." style="width:100%; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.08); color:#fff; padding:8px 10px; border-radius:8px; font-size:12px; resize:none; font-family:inherit; box-sizing:border-box;"></textarea>
              <div style="display:flex; gap:8px; margin-top:10px;">
                <button type="button" id="voiceAIPreviewBtn" style="flex:1; padding:10px; background:linear-gradient(135deg, rgba(0,243,255,0.15), rgba(168,85,247,0.15)); border:1px solid rgba(0,243,255,0.3); color:#00f3ff; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px;">
                  <i class="fa-solid fa-play"></i> Preview Voice
                </button>
                <button type="button" id="voiceAIResetBtn" style="padding:10px 16px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); color:#94a3b8; border-radius:8px; font-size:12px; cursor:pointer; display:flex; align-items:center; gap:4px;">
                  <i class="fa-solid fa-rotate-left"></i> Reset
                </button>
              </div>
            </div>

            <!-- Save Button -->
            <button type="button" id="voiceAISaveBtn" style="width:100%; padding:12px; background:linear-gradient(135deg, #00f3ff, #a855f7); border:none; color:#000; border-radius:10px; font-size:13px; font-weight:800; cursor:pointer; letter-spacing:0.3px; display:flex; align-items:center; justify-content:center; gap:6px;">
              <i class="fa-solid fa-check"></i> Save Voice Settings
            </button>
          </div>
        </div>
      `;

      // Wire events
      modal.querySelector('#closeVoiceAIEditorBtn').addEventListener('click', () => this.closeEditor());
      modal.addEventListener('click', (e) => { if (e.target === modal) this.closeEditor(); });

      const pitchSlider = modal.querySelector('#voiceAIPitchSlider');
      const pitchLabel = modal.querySelector('#voiceAIPitchValue');
      pitchSlider.addEventListener('input', () => {
        this.pitch = parseFloat(pitchSlider.value);
        pitchLabel.textContent = `${this.pitch.toFixed(2)}x`;
      });

      const speedSlider = modal.querySelector('#voiceAISpeedSlider');
      const speedLabel = modal.querySelector('#voiceAISpeedValue');
      speedSlider.addEventListener('input', () => {
        this.speed = parseFloat(speedSlider.value);
        speedLabel.textContent = `${this.speed.toFixed(2)}x`;
      });

      modal.querySelector('#voiceAIPreviewBtn').addEventListener('click', () => this.previewVoice());
      modal.querySelector('#voiceAIResetBtn').addEventListener('click', () => this.resetDefaults());
      modal.querySelector('#voiceAISaveBtn').addEventListener('click', () => this.saveSettings());

      return modal;
    }

    refreshUI() {
      this.renderPersonaGrid();
      this.renderEffectsGrid();

      const pitchSlider = document.getElementById('voiceAIPitchSlider');
      const pitchLabel = document.getElementById('voiceAIPitchValue');
      const speedSlider = document.getElementById('voiceAISpeedSlider');
      const speedLabel = document.getElementById('voiceAISpeedValue');

      if (pitchSlider) { pitchSlider.value = this.pitch; pitchLabel.textContent = `${this.pitch.toFixed(2)}x`; }
      if (speedSlider) { speedSlider.value = this.speed; speedLabel.textContent = `${this.speed.toFixed(2)}x`; }
    }

    renderPersonaGrid() {
      const grid = document.getElementById('voiceAIPersonaGrid');
      if (!grid) return;

      grid.innerHTML = ELEVEN_PERSONAS.map(p => {
        const isActive = p.id === this.activePersonaId;
        return `
          <button type="button" class="voice-ai-persona-btn" data-persona-id="${escapeHtml(p.id)}" style="
            padding:12px 10px; border-radius:10px; border:1px solid ${isActive ? p.color : 'rgba(255,255,255,0.08)'};
            background:${isActive ? `rgba(${this._hexToRgb(p.color)}, 0.12)` : 'rgba(255,255,255,0.02)'};
            cursor:pointer; text-align:left; display:flex; align-items:center; gap:8px; transition:all 0.15s;
          ">
            <div style="width:28px; height:28px; border-radius:7px; background:rgba(${this._hexToRgb(p.color)}, 0.2); display:flex; align-items:center; justify-content:center; flex-shrink:0;">
              <i class="fa-solid fa-microphone" style="color:${p.color}; font-size:11px;"></i>
            </div>
            <div>
              <div style="font-size:11.5px; font-weight:700; color:${isActive ? p.color : '#fff'}; white-space:nowrap;">${escapeHtml(p.name)}</div>
              ${isActive ? '<div style="font-size:9px; color:#64748b; margin-top:1px;">ACTIVE</div>' : ''}
            </div>
          </button>
        `;
      }).join('');

      grid.querySelectorAll('.voice-ai-persona-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          this.activePersonaId = btn.dataset.personaId;
          this.renderPersonaGrid();
          if (typeof window.playCyberSfx === 'function') window.playCyberSfx('click');
        });
      });
    }

    renderEffectsGrid() {
      const grid = document.getElementById('voiceAIEffectsGrid');
      if (!grid) return;

      grid.innerHTML = VOICE_EFFECTS.map(fx => {
        const isActive = fx.id === this.activeEffect;
        return `
          <button type="button" class="voice-ai-fx-btn" data-fx-id="${escapeHtml(fx.id)}" style="
            padding:10px 8px; border-radius:10px; border:1px solid ${isActive ? fx.color : 'rgba(255,255,255,0.08)'};
            background:${isActive ? `rgba(${this._hexToRgb(fx.color)}, 0.1)` : 'rgba(255,255,255,0.02)'};
            cursor:pointer; text-align:center; transition:all 0.15s;
          ">
            <i class="fa-solid ${fx.icon}" style="color:${isActive ? fx.color : '#64748b'}; font-size:14px; display:block; margin-bottom:4px;"></i>
            <span style="font-size:10px; font-weight:700; color:${isActive ? '#fff' : '#94a3b8'}; display:block;">${escapeHtml(fx.name)}</span>
            <span style="font-size:8px; color:#475569; display:block; margin-top:2px;">${escapeHtml(fx.desc)}</span>
          </button>
        `;
      }).join('');

      grid.querySelectorAll('.voice-ai-fx-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          this.activeEffect = btn.dataset.fxId;
          this.renderEffectsGrid();
          if (typeof window.playCyberSfx === 'function') window.playCyberSfx('click');
        });
      });
    }

    async previewVoice() {
      const btn = document.getElementById('voiceAIPreviewBtn');
      const textArea = document.getElementById('voiceAIPreviewText');
      const previewText = (textArea?.value || '').trim() || 'Voice persona calibrated. All neural systems online and operational.';

      if (this.isPreviewPlaying) {
        this.stopPreview();
        if (btn) btn.innerHTML = '<i class="fa-solid fa-play"></i> Preview Voice';
        return;
      }

      if (btn) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Synthesizing...';
      this.isPreviewPlaying = true;

      try {
        // Try ElevenLabs /api/tts first
        const persona = ELEVEN_PERSONAS.find(p => p.id === this.activePersonaId) || ELEVEN_PERSONAS[0];
        if (window.location?.protocol?.startsWith('http')) {
          try {
            const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
            const res = await fetch('/api/tts', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                text: previewText,
                voiceId: persona.voiceId,
                persona: persona.id,
                rate: this.speed
              })
            });
            if (res.ok) {
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              if (!this._previewAudio) this._previewAudio = new Audio();
              this._previewAudio.src = url;
              this._previewAudio.playbackRate = this.speed;
              this._applyAudioEffect(this._previewAudio);
              this._previewAudio.onended = () => {
                this.isPreviewPlaying = false;
                if (btn) btn.innerHTML = '<i class="fa-solid fa-play"></i> Preview Voice';
                try { URL.revokeObjectURL(url); } catch (_) {}
              };
              await this._previewAudio.play();
              if (btn) btn.innerHTML = '<i class="fa-solid fa-stop"></i> Stop Preview';
              return;
            }
          } catch (_) { /* fall through to Web Speech */ }
        }

        // Fallback: Web Speech API with custom pitch/speed
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(previewText);
          utter.pitch = Math.max(0.5, Math.min(2.0, this.pitch));
          utter.rate = Math.max(0.5, Math.min(2.0, this.speed));

          const voices = window.speechSynthesis.getVoices();
          const preferred = voices.find(v => v.lang?.startsWith('en') && (v.name.includes('Google') || v.name.includes('Neural')))
            || voices.find(v => v.lang?.startsWith('en'))
            || voices[0];
          if (preferred) utter.voice = preferred;

          utter.onend = () => {
            this.isPreviewPlaying = false;
            if (btn) btn.innerHTML = '<i class="fa-solid fa-play"></i> Preview Voice';
          };
          utter.onerror = () => {
            this.isPreviewPlaying = false;
            if (btn) btn.innerHTML = '<i class="fa-solid fa-play"></i> Preview Voice';
          };

          window.__nexCurrentUtterance = utter;
          window.speechSynthesis.speak(utter);
          if (btn) btn.innerHTML = '<i class="fa-solid fa-stop"></i> Stop Preview';
        }
      } catch (err) {
        console.warn('[VOICE AI EDITOR] Preview failed:', err);
        this.isPreviewPlaying = false;
        if (btn) btn.innerHTML = '<i class="fa-solid fa-play"></i> Preview Voice';
      }
    }

    stopPreview() {
      this.isPreviewPlaying = false;
      if (this._previewAudio) {
        try { this._previewAudio.pause(); this._previewAudio.currentTime = 0; } catch (_) {}
      }
      if ('speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch (_) {}
      }
    }

    _applyAudioEffect(audio) {
      // For Web Audio DSP effects, we'd need an AudioContext pipeline.
      // For now, pitch adjustments are handled via playbackRate and the effect
      // name is stored so the voice synth engine can apply DSP filters.
      if (this.activeEffect === 'deep') {
        audio.playbackRate = Math.max(0.7, this.speed * 0.85);
      } else if (this.activeEffect === 'bright') {
        audio.playbackRate = Math.min(1.3, this.speed * 1.1);
      } else if (this.activeEffect === 'whisper') {
        audio.volume = 0.6;
      }
    }

    resetDefaults() {
      this.pitch = 1.0;
      this.speed = 1.0;
      this.activeEffect = 'none';
      this.activePersonaId = 'gemini_natural';
      this.refreshUI();
      if (typeof window.showNotif === 'function') window.showNotif('Voice settings reset to defaults', 'info', 1500);
      if (typeof window.playCyberSfx === 'function') window.playCyberSfx('click');
    }

    saveSettings() {
      localStorage.setItem(STORAGE_KEY_PITCH, String(this.pitch));
      localStorage.setItem(STORAGE_KEY_SPEED, String(this.speed));
      localStorage.setItem(STORAGE_KEY_EFFECT, this.activeEffect);
      localStorage.setItem(STORAGE_KEY_PERSONA, this.activePersonaId);

      // Sync with chronexx-voice-personas if available
      if (window.NexChronexxVoicePersonas && typeof window.NexChronexxVoicePersonas.setPersona === 'function') {
        window.NexChronexxVoicePersonas.setPersona(this.activePersonaId);
      }

      if (typeof window.showNotif === 'function') {
        const persona = ELEVEN_PERSONAS.find(p => p.id === this.activePersonaId) || ELEVEN_PERSONAS[0];
        window.showNotif(`Voice AI updated: ${persona.name} @ ${this.pitch.toFixed(1)}x pitch, ${this.speed.toFixed(1)}x speed`, 'success', 2500);
      }
      if (typeof window.playCyberSfx === 'function') window.playCyberSfx('affirm');

      this.closeEditor();
    }

    // Utility: hex color to rgb string
    _hexToRgb(hex) {
      const c = hex.replace('#', '');
      const r = parseInt(c.substring(0, 2), 16);
      const g = parseInt(c.substring(2, 4), 16);
      const b = parseInt(c.substring(4, 6), 16);
      return `${r},${g},${b}`;
    }

    // Public API: get current user voice settings
    getSettings() {
      return {
        pitch: this.pitch,
        speed: this.speed,
        effect: this.activeEffect,
        personaId: this.activePersonaId,
        persona: ELEVEN_PERSONAS.find(p => p.id === this.activePersonaId) || ELEVEN_PERSONAS[0]
      };
    }
  }

  window.VoiceAIEditor = VoiceAIEditor;
  window.voiceAIEditor = new VoiceAIEditor();
})();
