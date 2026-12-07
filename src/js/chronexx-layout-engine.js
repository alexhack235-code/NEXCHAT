/**
 * CHRONEXX AI - Professional Markdown Layout & Neural Voice Note Engine
 * =====================================================================
 * 1. ChronexxLayoutEngine:
 *    - Structured GitHub-Flavored Markdown Parser
 *    - Responsive Cyber Data Tables (| Col 1 | Col 2 |)
 *    - Fenced Code Blocks with Language Badges, Run-in-Sandbox, and Copy
 *    - Hierarchical Headings with subtle gradient dividers
 *    - Executive Callout Cards (> [!NOTE], [!TIP], [!IMPORTANT], [!WARNING])
 *    - Ordered and Unordered Lists with custom cyber bullets
 *    - Key-Value Metadata Badges (**Key:** Value)
 *    - Safe for live token streaming
 *
 * 2. ChronexxVoiceEngine:
 *    - Procedural Neural Speech Synthesis (Voice Note Player)
 *    - Soundwave Frequency Bars Visualizer
 *    - Play, Pause, Resume & Speed Controls (1.0x, 1.25x, 1.5x, 2.0x)
 *    - Natural speech filter (strips code blocks & URLs before speaking)
 *
 * STRICTLY ZERO EMOJIS: Vector icons and clean cyberpunk styling only.
 */

(function () {
  'use strict';

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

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

  // ===================================================================
  // 1. CHRONEXX MARKDOWN & LAYOUT PARSER
  // ===================================================================

  class ChronexxLayoutEngine {
    formatMarkdown(rawText) {
      if (!rawText) return '';
      let text = String(rawText);

      // A. Extract and protect code blocks
      const codeBlocks = [];
      text = text.replace(/```([a-zA-Z0-9_+#.-]*)[ \t]*\r?\n?([\s\S]*?)(?:```|$)/g, (match, lang, code) => {
        const placeholder = `__CHRONEX_CODE_BLOCK_${codeBlocks.length}__`;
        codeBlocks.push({ lang: lang || 'code', code: code.trim() });
        return placeholder;
      });

      // Sanitize raw text to prevent Stored XSS before applying Markdown formatting
      text = escapeHtml(text);
      // Restore blockquote indicator &gt; at line start for callout parser
      text = text.replace(/^&gt;/gm, '>');

      // B. Parse Markdown Tables
      text = this.parseTables(text);

      // C. Parse Executive Callout Alerts
      text = this.parseCallouts(text);

      // D. Headers
      text = text.replace(/^#### (.*$)/gim, '<h4 class="chronex-h4 chronex-h">$1</h4>');
      text = text.replace(/^### (.*$)/gim, '<h3 class="chronex-h3 chronex-h">$1</h3>');
      text = text.replace(/^## (.*$)/gim, '<h2 class="chronex-h2 chronex-h">$1</h2>');
      text = text.replace(/^# (.*$)/gim, '<h1 class="chronex-h1 chronex-h">$1</h1>');

      // E. Horizontal Rule
      text = text.replace(/^(?:---|\*\*\*|___)\s*$/gim, '<hr class="chronex-hr">');

      // F. Lists
      text = this.parseLists(text);

      // G. Inline Code
      text = text.replace(/`([^`]+)`/g, '<code class="chronex-inline-code">$1</code>');

      // H. Bold and Italic
      text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
      text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');

      // I. Key-Value Tag Pair Highlights (**Key:** Value)
      text = text.replace(/<strong>([^:<]+):<\/strong>\s+([^<\n]+)/g, '<span class="chronex-kv-pill"><strong class="kv-key">$1:</strong> <span class="kv-val">$2</span></span>');

      // J. Paragraph Line Breaks (Preserving container structure)
      text = text.replace(/\n\n+/g, '</p><p class="chronex-p">');
      text = text.replace(/\n/g, '<br>');
      text = `<p class="chronex-p">${text}</p>`;

      // Clean empty paragraphs
      text = text.replace(/<p class="chronex-p">\s*<\/p>/g, '');
      text = text.replace(/<p class="chronex-p">\s*(<h[1-4]|<table|<div class="chronex-alert|<hr|<ul|<ol|<div class="chronex-table-wrapper)/g, '$1');
      text = text.replace(/(<\/h[1-4]>|<\/table>|<\/div>|<\/hr>|<\/ul>|<\/ol>)\s*<\/p>/g, '$1');

      // K. Re-inject Protected Code Blocks
      codeBlocks.forEach((item, idx) => {
        const safeCode = escapeHtml(item.code);
        const safeLang = escapeHtml(item.lang || 'code');
        let ext = 'txt';
        let displayTitle = 'Code snippet';
        let iconClass = 'fa-solid fa-code';
        const cleanLang = (item.lang || '').trim().toLowerCase().replace(/^\./, '');

        switch (cleanLang) {
          case 'css':
            ext = 'css'; displayTitle = 'Css code'; iconClass = 'fa-solid fa-code'; break;
          case 'tsx':
            ext = 'tsx'; displayTitle = 'Tsx code'; iconClass = 'fa-solid fa-code'; break;
          case 'jsx':
            ext = 'jsx'; displayTitle = 'Jsx code'; iconClass = 'fa-solid fa-code'; break;
          case 'ts':
          case 'typescript':
            ext = 'ts'; displayTitle = 'TypeScript code'; iconClass = 'fa-solid fa-code'; break;
          case 'js':
          case 'javascript':
            ext = 'js'; displayTitle = 'JavaScript code'; iconClass = 'fa-brands fa-js'; break;
          case 'py':
          case 'python':
            ext = 'py'; displayTitle = 'Python code'; iconClass = 'fa-brands fa-python'; break;
          case 'rs':
          case 'rust':
            ext = 'rs'; displayTitle = 'Rust code'; iconClass = 'fa-solid fa-gear'; break;
          case 'html':
            ext = 'html'; displayTitle = 'HTML code'; iconClass = 'fa-brands fa-html5'; break;
          case 'sql':
            ext = 'sql'; displayTitle = 'SQL query'; iconClass = 'fa-solid fa-database'; break;
          case 'json':
            ext = 'json'; displayTitle = 'JSON data'; iconClass = 'fa-solid fa-brackets-curly'; break;
          case 'sh':
          case 'bash':
          case 'shell':
            ext = 'sh'; displayTitle = 'Shell script'; iconClass = 'fa-solid fa-terminal'; break;
          case 'c':
            ext = 'c'; displayTitle = 'C code'; iconClass = 'fa-solid fa-code'; break;
          case 'cpp':
            ext = 'cpp'; displayTitle = 'C++ code'; iconClass = 'fa-solid fa-code'; break;
          case 'cs':
          case 'csharp':
          case 'c#':
            ext = 'cs'; displayTitle = 'C# code'; iconClass = 'fa-solid fa-code'; break;
          case 'java':
            ext = 'java'; displayTitle = 'Java code'; iconClass = 'fa-brands fa-java'; break;
          case 'go':
          case 'golang':
            ext = 'go'; displayTitle = 'Go code'; iconClass = 'fa-solid fa-code'; break;
          case 'txt':
          case 'text':
            ext = 'txt'; displayTitle = 'Text document'; iconClass = 'fa-regular fa-file-lines'; break;
          default:
            if (cleanLang) {
              ext = cleanLang.replace(/[^a-z0-9_-]/g, '') || 'txt';
              displayTitle = cleanLang.toUpperCase() + ' code';
            }
            break;
        }

        const cardHtml = `
          <div class="whatsapp-code-card chronex-code-card" data-lang="${safeLang}">
            <div class="whatsapp-code-header">
              <div class="code-header-info">
                <i class="${iconClass} code-lang-icon"></i>
                <span class="code-header-title">${displayTitle}</span>
                <span class="code-ext-pill">.${ext}</span>
              </div>
              <div class="code-header-actions">
                <button type="button" class="code-action-btn code-copy-action" onclick="if(window.copyCodeSnippet) window.copyCodeSnippet(this); else navigator.clipboard.writeText(this.closest('.whatsapp-code-card').querySelector('code').innerText);" title="Copy code">
                  <i class="fa-regular fa-copy"></i>
                  <span>Copy code</span>
                </button>
                <button type="button" class="code-action-btn code-dl-action" onclick="if(window.downloadCodeSnippet) window.downloadCodeSnippet(this, '${ext}');" title="Download .${ext}">
                  <i class="fa-solid fa-download"></i>
                  <span>.${ext}</span>
                </button>
                <button type="button" class="code-action-btn run-sandbox-chip" onclick="if(window.CyberFeatures?.sandbox?.show) window.CyberFeatures.sandbox.show(this.closest('.whatsapp-code-card').querySelector('code').innerText);" title="Run in Sandbox">
                  <i class="fa-solid fa-play"></i>
                  <span>Run</span>
                </button>
              </div>
            </div>
            <pre class="whatsapp-code-body chronex-code-pre"><code class="language-${safeLang}">${safeCode}</code></pre>
          </div>
        `;
        text = text.replace(`__CHRONEX_CODE_BLOCK_${idx}__`, cardHtml);
      });

      return text;
    }

    parseTables(text) {
      // Matches consecutive lines starting and ending with '|'
      const tableRegex = /(?:^|\n)((?:\|[^\n]+\|\r?\n?){2,})/g;
      return text.replace(tableRegex, (match, tableBlock) => {
        const lines = tableBlock.trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        if (lines.length < 2) return match;
        // Verify line 1 is a valid markdown separator (| --- | --- |)
        if (!/^\|[\s\-:|]+\|$/.test(lines[1])) return match;

        const parseCols = (line) => line.split('|').map(c => c.trim()).filter((c, i, a) => i > 0 && i < a.length - 1);
        const headerCols = parseCols(lines[0]);
        const rows = lines.slice(2).map(parseCols);

        let tableHtml = '<div class="chronex-table-wrapper"><table class="chronex-table"><thead><tr>';
        headerCols.forEach(h => {
          tableHtml += `<th>${escapeHtml(h)}</th>`;
        });
        tableHtml += '</tr></thead><tbody>';

        rows.forEach(r => {
          tableHtml += '<tr>';
          r.forEach(cell => {
            tableHtml += `<td>${escapeHtml(cell)}</td>`;
          });
          tableHtml += '</tr>';
        });

        tableHtml += '</tbody></table></div>';
        return '\n' + tableHtml + '\n';
      });
    }

    parseCallouts(text) {
      // Handles > [!NOTE], [!TIP], [!IMPORTANT], [!WARNING], or general > Quote
      const calloutRegex = /(?:^|\n)> ?(?:\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\])? ?([\s\S]*?)(?=\n\n|\n(?!>)|$)/gim;

      return text.replace(calloutRegex, (match, type, content) => {
        const cleanContent = content ? content.replace(/^>\s?/gm, '').trim() : '';
        const alertType = (type || 'NOTE').toUpperCase();

        let icon = 'fa-circle-info';
        let color = '#00f2ff';
        let label = 'NOTE';

        if (alertType === 'TIP') {
          icon = 'fa-lightbulb';
          color = '#ffd700';
          label = 'PRO TIP';
        } else if (alertType === 'IMPORTANT') {
          icon = 'fa-circle-exclamation';
          color = '#00ff66';
          label = 'CRITICAL ARCHITECTURE';
        } else if (alertType === 'WARNING') {
          icon = 'fa-triangle-exclamation';
          color = '#ff9900';
          label = 'SECURITY WARNING';
        }

        return `
          <div class="chronex-alert chronex-alert-${alertType.toLowerCase()}" style="border-left: 3px solid ${color}; background: rgba(15, 23, 42, 0.65); padding: 12px 14px; border-radius: 8px; margin: 12px 0;">
            <div style="display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 800; color: ${color}; text-transform: uppercase; margin-bottom: 5px;">
              <i class="fa-solid ${icon}"></i> <span>${label}</span>
            </div>
            <div style="font-size: 13px; color: #cbd5e1; line-height: 1.5;">${escapeHtml(cleanContent)}</div>
          </div>
        `;
      });
    }

    parseLists(text) {
      // Unordered list items: wrap contiguous items in <ul>
      text = text.replace(/((?:^[ \t]*[-*]\s+.+(?:\n|$))+)/gm, (match) => {
        const items = match.trim().split(/\n/).map(i => {
          const itemText = i.replace(/^[ \t]*[-*]\s+/, '').trim();
          return `<li class="chronex-li"><i class="fa-solid fa-angle-right chronex-bullet-icon"></i> <span>${itemText}</span></li>`;
        }).join('');
        return `<ul class="chronex-ul">${items}</ul>`;
      });

      // Ordered list items: wrap contiguous items in <ol>
      text = text.replace(/((?:^[ \t]*\d+\.\s+.+(?:\n|$))+)/gm, (match) => {
        let counter = 1;
        const items = match.trim().split(/\n/).map(i => {
          const itemText = i.replace(/^[ \t]*\d+\.\s+/, '').trim();
          return `<li class="chronex-oli"><span class="chronex-num-badge">${counter++}</span> <span>${itemText}</span></li>`;
        }).join('');
        return `<ol class="chronex-ol">${items}</ol>`;
      });

      return text;
    }
  }


  // ===================================================================
  // 2. CHRONEXX NEURAL VOICE NOTE SYNTHESIS ENGINE
  // ===================================================================

  class ChronexxVoiceEngine {
    constructor() {
      this.synth = window.speechSynthesis || null;
      this.activeUtterance = null;
      this.activePlayerEl = null;
      this.timerInterval = null;
      this.elapsedSec = 0;
      this.playbackRate = 1.0;
      this.pitch = 1.0;
      this.audioElement = null;
      this.audioCache = new Map();
    }

    cleanTextForSpeech(rawText) {
      if (!rawText) return '';
      let clean = String(rawText);
      // Remove code blocks
      clean = clean.replace(/```[\s\S]*?```/g, ' [Code segment omitted] ');
      // Remove inline code
      clean = clean.replace(/`([^`]+)`/g, '$1');
      // Remove markdown links [text](url)
      clean = clean.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
      // Remove markdown headers and bullets
      clean = clean.replace(/^[#\-*>]+\s*/gm, '');
      // Remove markdown tables
      clean = clean.replace(/\|.+?\|/g, ' ');
      // Remove bold and italic
      clean = clean.replace(/[*_]{1,3}/g, '');
      // Normalize whitespace
      clean = clean.replace(/\s+/g, ' ').trim();
      return clean;
    }

    estimateDurationSeconds(text) {
      const words = text ? text.split(/\s+/).length : 0;
      // Normal speaking rate ~ 2.5 words per second
      return Math.max(3, Math.round(words / 2.5));
    }

    formatTime(seconds) {
      const m = Math.floor(seconds / 60);
      const s = Math.floor(seconds % 60);
      return `${m}:${s < 10 ? '0' : ''}${s}`;
    }

    renderVoicePlayerBar(rawText) {
      const speechText = this.cleanTextForSpeech(rawText);
      if (!speechText || speechText.length < 5) return '';

      const durationSec = this.estimateDurationSeconds(speechText);
      const durationFormatted = this.formatTime(durationSec);

      return `
        <div class="chronex-voice-player-bar" data-speech="${escapeHtml(speechText)}" data-duration="${durationSec}">
          <button type="button" class="chronex-voice-play-btn" title="Listen to ChronEX AI Voice Note">
            <i class="fa-solid fa-play"></i>
          </button>
          <div class="chronex-voice-track">
            <div class="chronex-voice-waveform">
              <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
              <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
              <span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span>
            </div>
            <div class="chronex-voice-meta-row">
              <span class="voice-time-display">0:00 / ${durationFormatted}</span>
              <button type="button" class="voice-speed-chip" title="Playback Speed">1.0x</button>
            </div>
          </div>
          <div class="chronex-voice-core-pill">
            <span class="chronex-neural-dot"></span> NEURAL VOICE
          </div>
        </div>
      `;
    }

    async togglePlay(playerBarEl) {
      const isCurrentPlayer = this.activePlayerEl === playerBarEl;

      // 1. Toggle pause/resume if already active on this player bar
      if (isCurrentPlayer) {
        if (this.audioElement) {
          if (this.audioElement.paused) {
            try { await this.audioElement.play(); } catch (_) {}
            this.setPlayerPlayingState(playerBarEl, true);
            const totalDuration = parseInt(playerBarEl.getAttribute('data-duration') || '10', 10);
            this.startTimer(playerBarEl, totalDuration);
          } else {
            this.audioElement.pause();
            this.setPlayerPlayingState(playerBarEl, false);
            clearInterval(this.timerInterval);
          }
          return;
        }

        if (this.synth && this.synth.speaking) {
          if (this.synth.paused) {
            this.synth.resume();
            this.setPlayerPlayingState(playerBarEl, true);
            const totalDuration = parseInt(playerBarEl.getAttribute('data-duration') || '10', 10);
            this.startTimer(playerBarEl, totalDuration);
          } else {
            this.synth.pause();
            this.setPlayerPlayingState(playerBarEl, false);
            clearInterval(this.timerInterval);
          }
          return;
        }
      }

      // 2. Stop any active playback on other players
      this.stop();

      const speechText = playerBarEl.getAttribute('data-speech');
      const totalDuration = parseInt(playerBarEl.getAttribute('data-duration') || '10', 10);
      if (!speechText) return;

      this.activePlayerEl = playerBarEl;
      this.elapsedSec = 0;

      // 3. Check memory cache for pre-synthesized neural audio blob
      let cachedBlobUrl = this.audioCache.get(speechText);
      if (cachedBlobUrl) {
        this.playAudioBlob(playerBarEl, cachedBlobUrl, totalDuration);
        return;
      }

      // 4. Try fetching natural neural speech via /api/tts if in HTTP/HTTPS environment
      if (typeof window !== 'undefined' && window.location && window.location.protocol.startsWith('http')) {
        this.setPlayerPlayingState(playerBarEl, true);
        // Unlock a reusable HTMLAudioElement synchronously within the click gesture so mobile autoplay permits delayed fetch playback
        if (!this._sharedAudio && typeof Audio === 'function') {
          this._sharedAudio = new Audio();
        }
        if (this._sharedAudio) {
          try {
            this._sharedAudio.pause();
            this._sharedAudio.muted = true;
            this._sharedAudio.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
            this._sharedAudio.play().catch(() => {});
          } catch (_) {}
        }

        try {
          const persona = (window.NexChronexxVoicePersonas && window.NexChronexxVoicePersonas.getActivePersona)
            ? window.NexChronexxVoicePersonas.getActivePersona()
            : null;
          const voice = (persona && persona.edgeVoice) ? persona.edgeVoice : 'en-US-JennyNeural';
          const voiceId = (persona && persona.elevenVoiceId) ? persona.elevenVoiceId : undefined;
          const personaId = persona?.id;

          const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
          const res = await fetch('/api/tts', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              text: speechText,
              voice,
              voiceId,
              persona: personaId,
              rate: this.playbackRate
            })
          });

          if (res.ok) {
            const blob = await res.blob();
            const blobUrl = URL.createObjectURL(blob);
            this.audioCache.set(speechText, blobUrl);

            // Verify player is still active target before starting playback
            if (this.activePlayerEl === playerBarEl) {
              this.playAudioBlob(playerBarEl, blobUrl, totalDuration);
              return;
            }
          }
        } catch (fetchErr) {
          console.warn('[ChronexxVoice] /api/tts unavailable, falling back to Web Speech API:', fetchErr);
        }
      }

      // 5. Fallback cleanly to browser speechSynthesis if /api/tts is unavailable or offline
      this.playWithSpeechSynthesis(playerBarEl, speechText, totalDuration);
    }

    playAudioBlob(playerBarEl, blobUrl, totalDuration) {
      if (this.audioElement) {
        try { this.audioElement.pause(); } catch (_) {}
      }

      const audio = this._sharedAudio || new Audio();
      this._sharedAudio = audio;
      audio.muted = false;
      audio.src = blobUrl;
      this.audioElement = audio;
      audio.playbackRate = this.playbackRate;

      audio.onplay = () => {
        this.setPlayerPlayingState(playerBarEl, true);
        this.startTimer(playerBarEl, totalDuration);
      };

      audio.ontimeupdate = () => {
        if (audio.duration && !isNaN(audio.duration) && audio.duration > 0) {
          this.elapsedSec = Math.floor(audio.currentTime);
          const finalDuration = Math.ceil(audio.duration);
          const timerEl = playerBarEl.querySelector('.voice-time-display');
          if (timerEl) {
            timerEl.textContent = `${this.formatTime(this.elapsedSec)} / ${this.formatTime(finalDuration)}`;
          }
        }
      };

      audio.onended = () => {
        this.stop();
      };

      audio.onerror = () => {
        console.warn('[ChronexxVoice] Audio playback failed, trying speechSynthesis');
        const speechText = playerBarEl.getAttribute('data-speech');
        this.playWithSpeechSynthesis(playerBarEl, speechText, totalDuration);
      };

      audio.play().catch(err => {
        console.warn('[ChronexxVoice] Audio play error:', err);
        const speechText = playerBarEl.getAttribute('data-speech');
        this.playWithSpeechSynthesis(playerBarEl, speechText, totalDuration);
      });
    }

    playWithSpeechSynthesis(playerBarEl, speechText, totalDuration) {
      if (!this.synth) {
        if (window.showNotif) window.showNotif('Speech synthesis not supported on this device', 'error');
        this.setPlayerPlayingState(playerBarEl, false);
        return;
      }

      const utterance = new SpeechSynthesisUtterance(speechText);
      utterance.rate = this.playbackRate;
      utterance.pitch = this.pitch;

      // Select high quality voice prioritizing Google and Natural Neural voices
      const voices = this.synth.getVoices();
      const preferredVoice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Google US English') || v.name.includes('Google UK English Female') || v.name.includes('Google') || v.name.includes('Jenny') || v.name.includes('Natural') || v.name.includes('Neural2'))) ||
                             voices.find(v => (v.name.includes('Natural') || v.name.includes('Google') || v.name.includes('Samantha') || v.name.includes('Neural')) && v.lang.startsWith('en')) ||
                             voices.find(v => v.lang.startsWith('en') && !v.name.includes('eSpeak')) ||
                             voices[0];
      if (preferredVoice) utterance.voice = preferredVoice;

      utterance.onstart = () => {
        this.setPlayerPlayingState(playerBarEl, true);
        this.startTimer(playerBarEl, totalDuration);
      };

      utterance.onend = () => {
        this.stop();
      };

      utterance.onerror = () => {
        this.stop();
      };

      this.activeUtterance = utterance;
      this.synth.speak(utterance);
    }

    startTimer(playerBarEl, totalDuration) {
      clearInterval(this.timerInterval);
      const timerEl = playerBarEl.querySelector('.voice-time-display');

      this.timerInterval = setInterval(() => {
        this.elapsedSec += 1;
        if (timerEl) {
          timerEl.textContent = `${this.formatTime(this.elapsedSec)} / ${this.formatTime(totalDuration)}`;
        }
        if (this.elapsedSec >= totalDuration) {
          clearInterval(this.timerInterval);
        }
      }, 1000);
    }

    setPlayerPlayingState(playerBarEl, isPlaying) {
      if (!playerBarEl) return;
      const playBtn = playerBarEl.querySelector('.chronex-voice-play-btn');
      const waveform = playerBarEl.querySelector('.chronex-voice-waveform');

      if (playBtn) {
        playBtn.innerHTML = isPlaying ? '<i class="fa-solid fa-pause"></i>' : '<i class="fa-solid fa-play"></i>';
      }
      if (waveform) {
        waveform.classList.toggle('animating', isPlaying);
      }
    }

    cycleSpeed(playerBarEl) {
      const speeds = [1.0, 1.25, 1.5, 2.0];
      const speedBtn = playerBarEl.querySelector('.voice-speed-chip');
      const curIdx = speeds.indexOf(this.playbackRate);
      const nextIdx = (curIdx + 1) % speeds.length;
      this.playbackRate = speeds[nextIdx];

      if (speedBtn) {
        speedBtn.textContent = `${this.playbackRate.toFixed(1)}x`;
      }

      if (this.audioElement && !this.audioElement.paused) {
        this.audioElement.playbackRate = this.playbackRate;
      } else if (this.synth && this.synth.speaking) {
        const speechText = playerBarEl.getAttribute('data-speech');
        this.stop();
        this.togglePlay(playerBarEl);
      }
    }

    stop() {
      clearInterval(this.timerInterval);
      if (this.audioElement) {
        try {
          this.audioElement.pause();
          this.audioElement.currentTime = 0;
        } catch (_) {}
        this.audioElement = null;
      }
      if (this.synth) {
        try { this.synth.cancel(); } catch (_) {}
      }
      if (this.activePlayerEl) {
        this.setPlayerPlayingState(this.activePlayerEl, false);
        const timerEl = this.activePlayerEl.querySelector('.voice-time-display');
        const totalDuration = parseInt(this.activePlayerEl.getAttribute('data-duration') || '10', 10);
        if (timerEl) {
          timerEl.textContent = `0:00 / ${this.formatTime(totalDuration)}`;
        }
        this.activePlayerEl = null;
      }
      this.activeUtterance = null;
      this.elapsedSec = 0;
    }
  }

  // Global Singletons
  window.ChronexxLayoutEngine = new ChronexxLayoutEngine();
  window.ChronexxVoiceEngine = new ChronexxVoiceEngine();

  // Global event delegation for Chronexx voice buttons
  document.addEventListener('click', (e) => {
    const playBtn = e.target.closest('.chronex-voice-play-btn');
    if (playBtn) {
      e.stopPropagation();
      const playerBar = playBtn.closest('.chronex-voice-player-bar');
      if (playerBar && window.ChronexxVoiceEngine) {
        window.ChronexxVoiceEngine.togglePlay(playerBar);
      }
      return;
    }

    const speedBtn = e.target.closest('.voice-speed-chip');
    if (speedBtn) {
      e.stopPropagation();
      const playerBar = speedBtn.closest('.chronex-voice-player-bar');
      if (playerBar && window.ChronexxVoiceEngine) {
        window.ChronexxVoiceEngine.cycleSpeed(playerBar);
      }
    }
  });

})();
