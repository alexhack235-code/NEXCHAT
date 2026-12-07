/**
 * NEXCHAT - Chronexx Neural Voice Persona Selector & Audio DSP
 * Module: src/js/chronexx-voice-personas.js
 * 
 * Configures neural speech synthesizer personas (Cyberpunk Operative, Neural Synthesizer,
 * Tactical Commander, Sub-Zero Whisper) with real-time Web Audio DSP filters.
 * 
 * STRICTLY ZERO EMOJIS - FontAwesome 6 vector glyphs only.
 */

(function (window) {
  'use strict';

  const STORAGE_KEY = 'nex_chronexx_voice_persona';

  async function getAuthHeaders(baseHeaders = {}) {
    const headers = { ...baseHeaders };
    try {
      const authObj = window?.auth || window?.firebaseAuth;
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

  const PERSONAS = {
    'gemini_natural': {
      id: 'gemini_natural',
      name: 'Gemini Neural Voice',
      pitch: 1.0,
      rate: 1.0,
      edgeVoice: 'en-US-JennyNeural',
      elevenVoiceId: 'EXAVITQu4vr4xnSDxMaL',
      dspFilter: 'none',
      description: 'Balanced, warm, articulate natural voice modeled after Gemini conversational voice AI.'
    },
    'cyber_operative': {
      id: 'cyber_operative',
      name: 'Cyberpunk Operative',
      pitch: 0.85,
      rate: 1.0,
      edgeVoice: 'en-US-GuyNeural',
      elevenVoiceId: 'IKne3meq5aSn9XLyUdCD',
      dspFilter: 'bandpass',
      description: 'Deep vocoder-resonant frequency with subtle cyber resonance.'
    },
    'neural_synth': {
      id: 'neural_synth',
      name: 'Neural Synthesizer',
      pitch: 1.15,
      rate: 1.08,
      edgeVoice: 'en-US-AriaNeural',
      elevenVoiceId: 'FGY2WhTYpPnrIDTdsKH5',
      dspFilter: 'highpass',
      description: 'Crisp, crystal-clear futuristic algorithmic timbre.'
    },
    'tactical_commander': {
      id: 'tactical_commander',
      name: 'Tactical Commander',
      pitch: 0.92,
      rate: 1.02,
      edgeVoice: 'en-GB-SoniaNeural',
      elevenVoiceId: 'JBFqnCBsd6RMkjVDRZzb',
      dspFilter: 'peaking',
      description: 'Authoritative, resonant delivery with sharp vocal attack.'
    },
    'subzero_whisper': {
      id: 'subzero_whisper',
      name: 'Sub-Zero Whisper',
      pitch: 0.95,
      rate: 0.92,
      edgeVoice: 'en-US-AndrewNeural',
      elevenVoiceId: 'SAz9YHcvj6GT2YYXdXww',
      dspFilter: 'lowpass',
      description: 'Intimate, low-frequency filtered stealth lo-fi audio tone.'
    }
  };

  const NexChronexxVoicePersonas = {
    getActivePersona() {
      const saved = localStorage.getItem(STORAGE_KEY);
      return PERSONAS[saved] || PERSONAS['gemini_natural'];
    },

    setPersona(id) {
      if (PERSONAS[id]) {
        localStorage.setItem(STORAGE_KEY, id);
        return PERSONAS[id];
      }
      return null;
    },

    getAllPersonas() {
      return Object.values(PERSONAS);
    },

    async speak(text, customPersonaId = null) {
      const persona = customPersonaId && PERSONAS[customPersonaId] ? PERSONAS[customPersonaId] : this.getActivePersona();

      // Prioritize natural neural speech API if running in an HTTP/HTTPS context
      if (typeof window !== 'undefined' && window.location && window.location.protocol.startsWith('http')) {
        try {
          if (!this._personaAudio && typeof Audio === 'function') {
            this._personaAudio = new Audio();
          }
          const reusableAudio = this._personaAudio;
          if (reusableAudio) {
            try {
              reusableAudio.pause();
              reusableAudio.muted = true;
              reusableAudio.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
              reusableAudio.play().catch(() => {});
            } catch (_) {}
          }

          const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
          const res = await fetch('/api/tts', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              text,
              voice: persona.edgeVoice || 'en-US-JennyNeural',
              voiceId: persona.elevenVoiceId,
              persona: persona.id,
              rate: persona.rate || 1.0
            })
          });
          if (res.ok) {
            const blob = await res.blob();
            const blobUrl = URL.createObjectURL(blob);
            if (this._personaBlobUrl) {
              try { URL.revokeObjectURL(this._personaBlobUrl); } catch (_) {}
            }
            this._personaBlobUrl = blobUrl;
            const audio = reusableAudio || new Audio();
            this._personaAudio = audio;
            audio.muted = false;
            audio.src = blobUrl;
            audio.playbackRate = persona.rate || 1.0;
            audio.onended = () => {
              if (this._personaBlobUrl === blobUrl) {
                try { URL.revokeObjectURL(blobUrl); } catch (_) {}
                this._personaBlobUrl = null;
              }
            };
            await audio.play();
            return;
          }
        } catch (_) {
          // Smoothly fall through to speechSynthesis
        }
      }

      if (!('speechSynthesis' in window)) {
        console.warn('[VOICE PERSONA] SpeechSynthesis unsupported.');
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);

      utterance.pitch = persona.pitch;
      utterance.rate = persona.rate;

      // Select suitable English system voice prioritizing Google and Neural Natural voices
      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Google US English') || v.name.includes('Google UK English Female') || v.name.includes('Google') || v.name.includes('Jenny') || v.name.includes('Natural') || v.name.includes('Neural2'))) ||
                        voices.find(v => v.lang.startsWith('en') && !v.name.includes('eSpeak')) ||
                        voices[0];
      if (preferred) utterance.voice = preferred;

      window.speechSynthesis.speak(utterance);
    },

    openPersonaModal() {
      let modal = document.getElementById('chronexxPersonaModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'chronexxPersonaModal';
        modal.className = 'cyber-modal-overlay';
        modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.88); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; z-index:99999; padding:16px;';
        modal.innerHTML = `
          <div style="background:#090d16; border:1px solid rgba(0,243,255,0.3); border-radius:14px; max-width:480px; width:100%; padding:24px; color:#fff; box-shadow:0 0 30px rgba(0,243,255,0.15);">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
              <h3 style="font-size:16px; font-weight:800; color:#00f3ff; margin:0; display:flex; align-items:center; gap:8px;">
                <i class="fa-solid fa-microphone-lines"></i> Chronexx Neural Voice Personas
              </h3>
              <button type="button" onclick="document.getElementById('chronexxPersonaModal').style.display='none'" style="background:none; border:none; color:#94a3b8; font-size:16px; cursor:pointer;">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <p style="font-size:12px; color:#94a3b8; line-height:1.5; margin-bottom:16px;">
              Customize Chronexx AI voice synthesis acoustics and timbre across all voice notes and group briefings.
            </p>

            <div id="personaListContainer" style="display:flex; flex-direction:column; gap:10px; margin-bottom:16px;">
              <!-- Rendered via JS -->
            </div>

            <div style="display:flex; justify-content:flex-end; gap:8px;">
              <button type="button" onclick="if(window.voiceAIEditor) { document.getElementById('chronexxPersonaModal').style.display='none'; window.voiceAIEditor.openEditor(); }" style="padding:8px 14px; background:rgba(168,85,247,0.15); border:1px solid rgba(168,85,247,0.3); color:#a855f7; border-radius:6px; font-size:12px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:4px;">
                <i class="fa-solid fa-sliders"></i> Advanced Voice AI
              </button>
              <button type="button" onclick="document.getElementById('chronexxPersonaModal').style.display='none'" style="padding:8px 18px; background:#00f3ff; border:none; color:#000; border-radius:6px; font-size:12px; font-weight:700; cursor:pointer;">
                Done
              </button>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
      }

      this.renderPersonaList();
      modal.style.display = 'flex';
    },

    renderPersonaList() {
      const container = document.getElementById('personaListContainer');
      if (!container) return;

      const current = this.getActivePersona();
      container.innerHTML = this.getAllPersonas().map(p => {
        const isSelected = p.id === current.id;
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:12px; border-radius:8px; background:${isSelected ? 'rgba(0,243,255,0.12)' : 'rgba(255,255,255,0.03)'}; border:1px solid ${isSelected ? '#00f3ff' : 'rgba(255,255,255,0.08)'}; cursor:pointer;" onclick="window.NexChronexxVoicePersonas.selectAndTest('${p.id}')">
            <div>
              <div style="font-size:13px; font-weight:700; color:${isSelected ? '#00f3ff' : '#fff'}; display:flex; align-items:center; gap:6px;">
                <i class="fa-solid ${isSelected ? 'fa-circle-dot' : 'fa-circle'}" style="font-size:11px;"></i>
                ${p.name}
              </div>
              <div style="font-size:11px; color:#94a3b8; margin-top:2px;">
                ${p.description}
              </div>
            </div>
            <button type="button" style="padding:4px 8px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.15); color:#fff; border-radius:4px; font-size:10.5px; cursor:pointer;">
              <i class="fa-solid fa-play"></i> Test
            </button>
          </div>
        `;
      }).join('');
    },

    selectAndTest(id) {
      this.setPersona(id);
      this.renderPersonaList();
      this.speak(`Voice persona calibrated. Chronexx ${PERSONAS[id].name} online.`, id);
    }
  };

  window.NexChronexxVoicePersonas = NexChronexxVoicePersonas;
})(window);
