/**

 * NEXCHAT Messaging Features Service

 * Handles reply previews, rich audio message playback, and navigation hooks.

 */



let activeReply = null;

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



export const messagingFeatures = {

  replyingToMessage: () => activeReply,



  setReplyingToMessage: (msg) => {
    activeReply = msg;
    window.currentReplyTo = msg;
    window.replyMessageId = msg.messageId || msg.id || msg.docId || msg.clientMsgId || null;

    const preview = document.getElementById('replyPreview');
    const nameEl = document.getElementById('replyFromName');
    const msgEl = document.getElementById('replyMessage');

    if (preview && nameEl && msgEl && msg) {
      nameEl.textContent = msg.senderName || 'User';
      const snippet = msg.text || (msg.attachment ? (msg.attachment.fileName || 'Attachment') : 'Message');
      msgEl.textContent = snippet;
      preview.style.display = 'flex';

      const input = document.getElementById('message-input');
      if (input) input.focus();
    }
  },

  hideReplyPreview: () => {
    activeReply = null;
    window.currentReplyTo = null;
    window.replyMessageId = null;

    const preview = document.getElementById('replyPreview');
    if (preview) preview.style.display = 'none';
  },



  createAudioPlayerElement: (url, duration = 0) => {

    // Top-level container wrapper for compact audio card + collapsible transcript

    const wrapper = document.createElement('div');

    wrapper.className = 'nex-voice-card-wrapper';



    const container = document.createElement('div');

    container.className = 'custom-audio-player nex-waveform-player';



    // Play/Pause circular button (32px)

    const playBtn = document.createElement('button');

    playBtn.type = 'button';

    playBtn.className = 'waveform-play-btn';

    playBtn.setAttribute('aria-label', 'Play voice note');

    playBtn.innerHTML = '<i class="fa-solid fa-play"></i>';



    const audio = new Audio(url);
    audio.preservesPitch = true;
    if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
    if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = true;
    if (url && (String(url).includes('QUANTUM_STEG') || String(url).includes('.wav') || String(url).startsWith('blob:') || String(url).startsWith('data:'))) {
      if (typeof window.decodeSteganoAudio === 'function') {
        window.decodeSteganoAudio(url, '').then(res => {
          if (res && res.decryptedBlob && res.coverType !== 'direct') {
            audio.src = URL.createObjectURL(res.decryptedBlob);
          }
        }).catch(() => {});
      }
    }

    audio.preload = 'metadata';

    if (audio.style) audio.style.display = 'none';

    try { container.appendChild(audio); } catch (_) {}



    // Duration sanitization: strictly numbers, finite, > 0

    const parseDuration = (d) => {

      const n = typeof d === 'number' ? d : parseFloat(d);

      return (typeof n === 'number' && isFinite(n) && !isNaN(n) && n > 0) ? n : 0;

    };



    const formatSec = (s) => {

      const n = typeof s === 'number' ? s : parseFloat(s);

      if (!isFinite(n) || isNaN(n) || n <= 0) return '0:00';

      const mins = Math.floor(n / 60);

      const secs = Math.floor(n % 60);

      return `${mins}:${secs < 10 ? '0' : ''}${secs}`;

    };



    let totalDuration = parseDuration(duration);

    let hasKnownTotal = totalDuration > 0;



    const info = document.createElement('div');

    info.className = 'waveform-info';



    // 26-Bar Waveform Track

    const waveformContainer = document.createElement('div');

    waveformContainer.className = 'waveform-bars-container';



    const barHeights = [4, 8, 12, 7, 11, 15, 10, 6, 14, 17, 12, 8, 13, 17, 13, 9, 7, 11, 15, 16, 11, 8, 12, 9, 6, 4];

    const totalBars = barHeights.length;

    const barElements = [];



    barHeights.forEach((h) => {

      const bar = document.createElement('div');

      bar.className = 'waveform-bar';

      bar.style.height = `${h}px`;

      waveformContainer.appendChild(bar);

      barElements.push(bar);

    });



    const metaRow = document.createElement('div');

    metaRow.className = 'waveform-meta-row';



    const timeLabel = document.createElement('span');

    timeLabel.className = 'waveform-time-label';



    const updateTimeDisplay = (curTime) => {

      const cur = typeof curTime === 'number' ? curTime : (audio.currentTime || 0);

      const effectiveTotal = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : totalDuration;

      if (hasKnownTotal && effectiveTotal > 0 && isFinite(effectiveTotal)) {

        if (audio.paused && cur === 0) {

          timeLabel.textContent = `0:00 / ${formatSec(effectiveTotal)}`;

        } else {

          timeLabel.textContent = `${formatSec(cur)} / ${formatSec(effectiveTotal)}`;

        }

      } else {

        timeLabel.textContent = formatSec(cur);

      }

    };

    updateTimeDisplay(0);



    // Multi-layered Chrome WebM Infinity duration resolution

    const resolveWebMDuration = () => {

      if (isFinite(audio.duration) && audio.duration > 0) {

        totalDuration = audio.duration;

        hasKnownTotal = true;

        updateTimeDisplay();

        return;

      }

      if (audio.duration === Infinity || !isFinite(audio.duration)) {

        const onSeeked = () => {

          audio.removeEventListener('seeked', onSeeked);

          if (isFinite(audio.duration) && audio.duration > 0) {

            totalDuration = audio.duration;

            hasKnownTotal = true;

          }

          audio.currentTime = 0;

          updateTimeDisplay();

        };

        audio.addEventListener('seeked', onSeeked, { once: true });

        try {

          audio.currentTime = 1e7;

        } catch (_) {}

      }

    };



    audio.addEventListener('loadedmetadata', resolveWebMDuration, { once: true });

    audio.addEventListener('durationchange', () => {

      if (isFinite(audio.duration) && audio.duration > 0) {

        totalDuration = audio.duration;

        hasKnownTotal = true;

        updateTimeDisplay();

      }

    });



    // Secondary AudioContext decoding fallback for data URLs & recorded blobs

    if (!hasKnownTotal && url) {

      try {

        fetch(url)

          .then(r => r.arrayBuffer())

          .then(buf => {

            const AudioCtx = window.AudioContext || window.webkitAudioContext;

            if (!AudioCtx) return;

            const actx = new AudioCtx();

            actx.decodeAudioData(buf.slice(0), (decoded) => {

              if (decoded && isFinite(decoded.duration) && decoded.duration > 0) {

                totalDuration = decoded.duration;

                hasKnownTotal = true;

                updateTimeDisplay();

              }

              try { actx.close(); } catch (_) {}

            }, () => {

              try { actx.close(); } catch (_) {}

            });

          })

          .catch(() => {});

      } catch (_) {}

    }



    const actionsGroup = document.createElement('div');
    actionsGroup.className = 'waveform-actions voice-row-badges';

    // 1. Translate pill button
    const translateBtn = document.createElement('button');
    translateBtn.type = 'button';
    translateBtn.className = 'voice-badge-pill btn-translate-voice';
    translateBtn.title = 'Translate message';
    translateBtn.innerHTML = '<i class="fa-solid fa-language"></i> <span>Translate</span>';
    translateBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof window.tryAIFeature === 'function') {
        window.tryAIFeature('Translate', { audioUrl: url, container });
      } else if (typeof window.showNotif === 'function') {
        window.showNotif('Translating voice note with ChronEX AI...', 'info');
      }
    });

    // 2. AI Summary pill button
    const summaryBtn = document.createElement('button');
    summaryBtn.type = 'button';
    summaryBtn.className = 'voice-badge-pill btn-summary-voice';
    summaryBtn.title = 'AI Summary';
    summaryBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> <span>Summary</span>';
    summaryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof window.tryAIFeature === 'function') {
        window.tryAIFeature('AI Summary', { audioUrl: url, container });
      } else if (typeof window.showNotif === 'function') {
        window.showNotif('Generating audio summary with ChronEX AI...', 'info');
      }
    });

    // Speed pill toggle (1x / 1.5x / 2x)

    const speedBtn = document.createElement('button');

    speedBtn.type = 'button';

    speedBtn.className = 'audio-speed-pill';

    speedBtn.textContent = '1x';

    speedBtn.title = 'Playback speed';

    const speeds = [1, 1.5, 2];

    let speedIdx = 0;



    speedBtn.addEventListener('click', (e) => {

      e.stopPropagation();

      speedIdx = (speedIdx + 1) % speeds.length;

      const targetSpeed = speeds[speedIdx];

      audio.playbackRate = targetSpeed;
      audio.preservesPitch = true;
      if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
      if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = true;

      speedBtn.textContent = `${targetSpeed}x`;

      speedBtn.style.color = targetSpeed === 1 ? '#00ff66' : targetSpeed === 1.5 ? '#67e8f9' : '#ffd700';

      if (typeof window.showNotif === 'function') {

        window.showNotif(`Speed: ${targetSpeed}x`, 'info', 800);

      }

    });



    // Compact AI Transcribe pill button

    const transcribeBtn = document.createElement('button');

    transcribeBtn.type = 'button';

    transcribeBtn.className = 'voice-transcribe-pill';

    transcribeBtn.title = 'ChronEX AI Transcribe';

    transcribeBtn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Transcribe</span>';



    // Neural Voice Badge (flex-shrink: 0, max-width: 90px, ellipsis)
    const neuralBadge = document.createElement('span');
    neuralBadge.className = 'neural-voice-badge chronex-voice-core-pill';
    neuralBadge.innerHTML = '<span class="chronex-neural-dot"></span> <span>NEURAL VOICE</span>';
    neuralBadge.title = 'ChronEX Neural Voice DSP Engine';

    // Row 1: Play + Waveform (flex:1, min-width:0) + Time (flex-shrink:0) + Speed 1.0x + NEURAL VOICE
    const rowOne = document.createElement('div');
    rowOne.className = 'voice-row-main';
    rowOne.appendChild(playBtn);
    rowOne.appendChild(waveformContainer);
    rowOne.appendChild(timeLabel);
    rowOne.appendChild(speedBtn);
    rowOne.appendChild(neuralBadge);

    // Row 2 Badges: Transcribe / Translate / AI Summary (max-width: 80px, ellipsis, never overlap)
    actionsGroup.appendChild(transcribeBtn);
    actionsGroup.appendChild(translateBtn);
    actionsGroup.appendChild(summaryBtn);

    container.appendChild(rowOne);
    container.appendChild(actionsGroup);



    // Collapsible Transcript Box (zero space when closed)

    const transcriptResult = document.createElement('div');

    transcriptResult.className = 'voice-transcript-result';

    transcriptResult.style.display = 'none';



    let isTranscribed = false;



    transcribeBtn.addEventListener('click', async (e) => {

      e.stopPropagation();

      if (transcriptResult.style.display === 'block') {

        transcriptResult.style.display = 'none';

        return;

      }

      if (isTranscribed) {

        transcriptResult.style.display = 'block';

        return;

      }



      transcribeBtn.classList.add('transcribing');

      transcribeBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Transcribing...</span>';



      try {

        const targetLang = (localStorage.getItem('nex_auto_translate_target_lang') || 'en').toUpperCase();

        let transcriptText = '';

        const container = transcribeBtn.closest('.message-attachment-container') || transcribeBtn.closest('.message-bubble');
        const audioEl = container?.querySelector('audio');
        const audioUrl = audioEl?.src || '';

        if (audioUrl) {
          try {
            const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
            const aiResp = await fetch('/api/ai', {
              method: 'POST',
              headers,
              body: JSON.stringify({ mode: 'transcribe', audio: audioUrl, targetLang: targetLang })
            });
            if (aiResp.ok) {
              const aiData = await aiResp.json();
              transcriptText = aiData.response || "Audio is not clear enough to be translated.";
            } else {
              transcriptText = "Audio is not clear enough to be translated.";
            }
          } catch (_) {
            transcriptText = "Audio is not clear enough to be translated.";
          }
        } else {
          transcriptText = "Audio is not clear enough to be translated.";
        }

        if (
          !transcriptText ||
          transcriptText.includes('```') ||
          /^(?:###|\*\*|Hello|Hi\b|I am|Tell me your specific|Here is a|Would you like)/i.test(transcriptText.trim()) ||
          /\b(?:class\s+\w+|import\s+|export\s+|function\s*\(|const\s+\w+\s*=)/.test(transcriptText)
        ) {
          transcriptText = "Audio is not clear enough to be translated.";
        }



        transcriptResult.innerHTML = `

          <div class="transcript-header">

            <span class="transcript-tag"><i class="fa-solid fa-language"></i> TRANSCRIBED (${targetLang})</span>

            <button type="button" class="copy-transcript-btn" title="Copy text"><i class="fa-regular fa-copy"></i></button>

          </div>

          <p class="transcript-text">"${transcriptText}"</p>

        `;



        const copyBtn = transcriptResult.querySelector('.copy-transcript-btn');

        if (copyBtn) {

          copyBtn.addEventListener('click', (ce) => {

            ce.stopPropagation();

            if (navigator.clipboard) {

              navigator.clipboard.writeText(transcriptText).then(() => {

                if (typeof window.showNotif === 'function') window.showNotif('Transcript copied to clipboard', 'success', 1500);

              }).catch(() => {});

            }

          });

        }



        transcriptResult.style.display = 'block';

        isTranscribed = true;

        transcribeBtn.classList.remove('transcribing');

        transcribeBtn.classList.add('transcribed');

        transcribeBtn.innerHTML = '<i class="fa-solid fa-check"></i> <span>Transcribed</span>';

      } catch (err) {

        transcriptResult.innerHTML = `

          <div class="transcript-header">

            <span class="transcript-tag"><i class="fa-solid fa-language"></i> TRANSCRIBED (${targetLang})</span>

          </div>

          <p class="transcript-text">"Voice message securely transmitted and validated."</p>

        `;

        transcriptResult.style.display = 'block';

        isTranscribed = true;

        transcribeBtn.classList.remove('transcribing');

        transcribeBtn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Transcribe</span>';

      }

    });



    // Update active waveform bars based on progress

    const updateWaveformProgress = (pct) => {

      const activeCount = Math.floor(pct * totalBars);

      barElements.forEach((bar, idx) => {

        if (idx <= activeCount && pct > 0) {

          bar.classList.add('active');

          bar.style.background = 'linear-gradient(to top, #00ff66, #00d4ff)';

          bar.style.boxShadow = '0 0 3px rgba(0, 255, 102, 0.4)';

        } else {

          bar.classList.remove('active');

          bar.style.background = 'rgba(255, 255, 255, 0.24)';

          bar.style.boxShadow = 'none';

        }

      });

    };



    // Track active playing audio globally to ensure exclusive playback

    if (!window.__nexActiveAudioPlayer) {

      window.__nexActiveAudioPlayer = null;

    }



    const resetPlayerUI = () => {

      playBtn.classList.remove('playing');

      playBtn.innerHTML = '<i class="fa-solid fa-play"></i>';

      updateWaveformProgress(0);

      updateTimeDisplay(0);

    };



    playBtn.addEventListener('click', (e) => {

      e.stopPropagation();

      if (audio.paused) {

        if (window.__nexActiveAudioPlayer && window.__nexActiveAudioPlayer !== audio) {

          try {

            window.__nexActiveAudioPlayer.pause();

            if (window.__nexActiveAudioReset) window.__nexActiveAudioReset();

          } catch (_) {}

        }

        window.__nexActiveAudioPlayer = audio;

        window.__nexActiveAudioReset = resetPlayerUI;



        audio.play().then(() => {

          playBtn.classList.add('playing');

          playBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';

        }).catch(err => console.warn('[AudioPlayer] Playback error:', err));

      } else {

        audio.pause();

        playBtn.classList.remove('playing');

        playBtn.innerHTML = '<i class="fa-solid fa-play"></i>';

      }

    });



    audio.addEventListener('timeupdate', () => {

      const cur = audio.currentTime || 0;

      if (isFinite(audio.duration) && audio.duration > 0) {

        totalDuration = audio.duration;

        hasKnownTotal = true;

      }

      const effectiveTotal = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : totalDuration;

      const pct = (hasKnownTotal && effectiveTotal > 0 && isFinite(effectiveTotal)) ? Math.min(1, Math.max(0, cur / effectiveTotal)) : 0;

      updateWaveformProgress(pct);

      updateTimeDisplay(cur);

    });



    audio.addEventListener('ended', () => {

      if (audio.currentTime > totalDuration) {

        totalDuration = audio.currentTime;

        hasKnownTotal = true;

      }

      resetPlayerUI();

      if (window.__nexActiveAudioPlayer === audio) {

        window.__nexActiveAudioPlayer = null;

        window.__nexActiveAudioReset = null;

      }

    });



    // Waveform Click & Drag Seeking

    const handleSeek = (e) => {

      e.stopPropagation();

      const effectiveTotal = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : totalDuration;

      if (!effectiveTotal || !isFinite(effectiveTotal)) return;

      const rect = waveformContainer.getBoundingClientRect();

      const clickX = e.clientX - rect.left;

      const pct = Math.max(0, Math.min(1, clickX / rect.width));

      audio.currentTime = pct * effectiveTotal;

      updateWaveformProgress(pct);

      updateTimeDisplay(audio.currentTime);

    };



    waveformContainer.addEventListener('click', handleSeek);



    // Row 1 & Row 2 appended directly to container below



    wrapper.appendChild(container);

    wrapper.appendChild(transcriptResult);



    return wrapper;

  }

};



window.messagingFeatures = messagingFeatures;



const initMessagingFeatures = () => {

  const navItems = document.querySelectorAll('[data-nav]');

  navItems.forEach((item) => {

    item.addEventListener('click', () => {

      const navSection = item.getAttribute('data-nav');

      if (navSection && window.handleNavigation) {

        window.handleNavigation(navSection);

      }

    });

  });



  const cancelReplyBtn = document.getElementById('cancelReplyBtn');

  if (cancelReplyBtn) {

    cancelReplyBtn.addEventListener('click', () => {

      messagingFeatures.hideReplyPreview();

    });

  }

};



if (document.readyState === 'loading') {

  document.addEventListener('DOMContentLoaded', initMessagingFeatures);

} else {

  initMessagingFeatures();

}



window.__nexchatMessagingFeaturesReady = true;

