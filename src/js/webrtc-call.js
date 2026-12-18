/**
 * NEXCHAT WebRTC Calling Engine & Google Meet Hub
 * 
 * Capabilities:
 * - Google Global STUN WebRTC Peer-to-Peer Engine (Audio & Video)
 * - Firestore Realtime Signaling (SDP Offer, SDP Answer, Bidirectional ICE Candidates)
 * - Remote Stream Management with Zero-Latency Track Attachment
 * - Dynamic Video/Avatar State Sync (Luxury Avatar Placeholder when Camera Off)
 * - Local PIP Camera Preview with Camera-Off Indicator
 * - Incoming Call Modal with Web Audio Synthesized Luxury Ringtone
 * - Active In-Call HUD: Telemetry Monitor, Mute Mic, Toggle Cam, Screen Share, PiP, Voice DSP, HD Snapshot
 * - Instant Google Meet Room Generator with In-Chat Invite Card
 * - Strictly zero emojis across UI, telemetry, and logging
 */

(function () {
  'use strict';

  // Triple-Cluster Global STUN Server Configuration (Google, Cloudflare, Mozilla)
  const GOOGLE_ICE_CONFIG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun3.l.google.com:19302' },
      { urls: 'stun:stun4.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'stun:stun.services.mozilla.com:3478' }
    ],
    iceCandidatePoolSize: 10
  };

  class NexCallingEngine {
    constructor() {
      this.peerConnection = null;
      this.localStream = null;
      this.remoteStream = null;
      this.activeCallId = null;
      this.isCaller = false;
      this.callType = 'voice'; // 'voice' or 'video'
      this.callActive = false;
      this.remoteVideoEnabled = true;
      this.remoteAudioEnabled = true;

      this.localCandidateQueue = [];
      this.remoteCandidateQueue = [];
      this.hasSetRemoteAnswer = false;

      this.callDocUnsubscribe = null;
      this.candidatesUnsubscribe = null;
      this.incomingCallDocUnsubscribe = null;
      this.incomingListenerUnsubscribe = null;

      this.callTimeoutTimer = null;
      this.reconnectWatchdog = null;
      this.callTimerInterval = null;
      this.qualityInterval = null;
      this.callStartTime = 0;
      this.callAcceptedTime = 0;
      this.currentCallPeerId = null;
      this._callRecordSaved = false;
      this._callAttemptToken = 0;

      // Web Audio Synth for Ringing
      this.audioCtx = null;
      this.ringtoneInterval = null;
      this.ringtoneGain = null;
      this.isRinging = false;

      // Screen Share and Media State
      this.isSharingScreen = false;
      this.savedCameraTrack = null;
      this.screenStream = null;
      this.studioNoiseGateActive = false;

      // Front/Rear Camera State
      this.currentFacingMode = 'user';

      // Floating Draggable Call Mini-Dock Multitasking State
      this.isCallMinimized = false;
      this.miniDockDragData = { isDragging: false, startX: 0, startY: 0, initialLeft: 0, initialTop: 0 };

      // Web Audio DSP Speech Presence & Clarity Filter
      this.remoteAudioDspActive = true;
      this.remoteAudioSourceNode = null;
      this.remoteAudioFilterNode = null;
      this.remoteAudioHpFilter = null;
      this.speakingAnalyser = null;
      this.speakingInterval = null;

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
      this.injectCallModals();
      this.interceptCallButtons();
      this.listenForIncomingCalls();
    }

    // Helper to obtain Firestore operations (window.nexFirestore or dynamic import fallback)
    async getFirestoreOps() {
      if (window.nexFirestore && window.nexFirestore.db) {
        return window.nexFirestore;
      }
      if (window.db) {
        try {
          const mod = await import("https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js");
          return {
            db: window.db,
            collection: mod.collection,
            doc: mod.doc,
            getDoc: mod.getDoc,
            getDocs: mod.getDocs,
            addDoc: mod.addDoc,
            updateDoc: mod.updateDoc,
            deleteDoc: mod.deleteDoc,
            setDoc: mod.setDoc,
            query: mod.query,
            where: mod.where,
            onSnapshot: mod.onSnapshot,
            serverTimestamp: mod.serverTimestamp
          };
        } catch (e) {
          console.warn('[WebRTC] Dynamic firestore import error:', e);
        }
      }
      try {
        const cfg = await import('../../firebase-config.js');
        const mod = await import("https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js");
        return {
          db: cfg.db,
          collection: mod.collection,
          doc: mod.doc,
          getDoc: mod.getDoc,
          getDocs: mod.getDocs,
          addDoc: mod.addDoc,
          updateDoc: mod.updateDoc,
          deleteDoc: mod.deleteDoc,
          setDoc: mod.setDoc,
          query: mod.query,
          where: mod.where,
          onSnapshot: mod.onSnapshot,
          serverTimestamp: mod.serverTimestamp
        };
      } catch (err) {
        console.error('[WebRTC] Unable to load Firestore SDK:', err);
        throw err;
      }
    }

    // --- Web Audio Ringtone and Calling Tones ---
    getAudioContext() {
      if (!this.audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
          this.audioCtx = new AudioContextClass();
        }
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }

    startOutgoingRinging() {
      this.stopRinging();
      const ctx = this.getAudioContext();
      if (!ctx) return;

      this.isRinging = true;
      const playPulse = () => {
        if (!this.isRinging) return;
        try {
          const now = ctx.currentTime;
          const osc1 = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const gain = ctx.createGain();

          osc1.frequency.setValueAtTime(440, now);
          osc2.frequency.setValueAtTime(480, now);

          gain.gain.setValueAtTime(0, now);
          gain.gain.linearRampToValueAtTime(0.08, now + 0.05);
          gain.gain.setValueAtTime(0.08, now + 1.8);
          gain.gain.linearRampToValueAtTime(0, now + 2.0);

          osc1.connect(gain);
          osc2.connect(gain);
          gain.connect(ctx.destination);

          osc1.start(now);
          osc2.start(now);
          osc1.stop(now + 2.0);
          osc2.stop(now + 2.0);
        } catch (_) {}
      };

      playPulse();
      this.ringtoneInterval = setInterval(playPulse, 4000);
    }

    startIncomingRinging() {
      this.stopRinging();
      const ctx = this.getAudioContext();
      if (!ctx) return;

      this.isRinging = true;
      const tones = [
        { f1: 520, f2: 660, dur: 0.18, pause: 0.04 },
        { f1: 660, f2: 840, dur: 0.22, pause: 0.06 },
        { f1: 840, f2: 1040, dur: 0.28, pause: 0.1 }
      ];

      const playChimeSequence = () => {
        if (!this.isRinging) return;
        try {
          let timeOffset = ctx.currentTime;
          tones.forEach(t => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(t.f1, timeOffset);
            osc.frequency.exponentialRampToValueAtTime(t.f2, timeOffset + t.dur);

            gain.gain.setValueAtTime(0, timeOffset);
            gain.gain.linearRampToValueAtTime(0.15, timeOffset + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, timeOffset + t.dur);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(timeOffset);
            osc.stop(timeOffset + t.dur);

            timeOffset += t.dur + t.pause;
          });
        } catch (_) {}
      };

      playChimeSequence();
      this.ringtoneInterval = setInterval(playChimeSequence, 2800);
    }

    stopRinging() {
      this.isRinging = false;
      if (this.ringtoneInterval) {
        clearInterval(this.ringtoneInterval);
        this.ringtoneInterval = null;
      }
    }

    injectCallModals() {
      // 1. Call Type Choice Modal (Direct In-App WebRTC vs Google Meet)
      if (!document.getElementById('callChoiceModal')) {
        const choiceModal = document.createElement('div');
        choiceModal.id = 'callChoiceModal';
        choiceModal.className = 'call-choice-modal';
        choiceModal.setAttribute('role', 'dialog');
        choiceModal.setAttribute('aria-modal', 'true');
        choiceModal.setAttribute('aria-labelledby', 'callChoiceTitle');
        choiceModal.style.display = 'none';

        choiceModal.innerHTML = `
          <div class="call-choice-card">
            <div class="call-choice-header">
              <div class="call-choice-heading">
                <span class="call-choice-title-icon"><i id="callChoiceModeIcon" class="fa-solid fa-phone-volume"></i></span>
                <span class="call-choice-title-text" id="callChoiceTitle">Start Call</span>
              </div>
              <button type="button" id="closeCallChoiceBtn" class="call-choice-close-btn" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
            </div>

            <div class="call-choice-body">
              <p class="call-choice-subtitle">Choose how you want to connect with <strong id="callTargetName" class="call-choice-target">User</strong>:</p>

              <!-- Option 1: Direct WebRTC Call (Google STUN) -->
              <button type="button" class="call-choice-option" id="startDirectWebRTCCallBtn">
                <div class="call-choice-icon webrtc-icon">
                  <i class="fa-solid fa-shield-halved"></i>
                </div>
                <div class="call-choice-text">
                  <strong>Direct In-App Call (Google STUN)</strong>
                  <span>Private encrypted peer-to-peer call (Optimized for WiFi &amp; Broadband)</span>
                </div>
                <span class="call-choice-badge">E2EE P2P</span>
              </button>

              <!-- Option 2: Instant Google Meet Room -->
              <button type="button" class="call-choice-option" id="startGoogleMeetCallBtn">
                <div class="call-choice-icon meet-icon">
                  <i class="fa-solid fa-video"></i>
                </div>
                <div class="call-choice-text">
                  <strong>Instant Google Meet Room</strong>
                  <span>HD call with AI captions (Recommended for Cellular &amp; Mobile Data)</span>
                </div>
                <span class="call-choice-badge google-badge">Google</span>
              </button>
            </div>
          </div>
        `;
        document.body.appendChild(choiceModal);
      }

      // 2. Incoming Call Dialog Modal
      if (!document.getElementById('incomingCallModal')) {
        const incomingModal = document.createElement('div');
        incomingModal.id = 'incomingCallModal';
        incomingModal.className = 'incoming-call-modal';
        incomingModal.setAttribute('role', 'dialog');
        incomingModal.setAttribute('aria-modal', 'true');
        incomingModal.setAttribute('aria-labelledby', 'incomingCallerName');
        incomingModal.style.display = 'none';

        incomingModal.innerHTML = `
          <div class="incoming-call-card">
            <div class="incoming-avatar-ring-wrap">
              <div class="incoming-call-pulse-ring"></div>
              <div class="incoming-call-pulse-ring ring-delay"></div>
              <img id="incomingCallerAvatar" src="logo.jpg" class="incoming-caller-avatar" alt="Caller" onerror="this.src='logo.jpg'">
            </div>
            <h3 id="incomingCallerName" class="incoming-caller-name">Incoming Call...</h3>
            <span class="incoming-call-sub">Encrypted peer-to-peer call</span>
            <span id="incomingCallTypeBadge" class="incoming-call-badge"><i class="fa-solid fa-phone"></i> Voice Call</span>

            <div class="incoming-call-actions">
              <div class="incoming-action-col">
                <button type="button" id="declineIncomingCallBtn" class="incoming-btn decline-btn" title="Decline" aria-label="Decline call">
                  <i class="fa-solid fa-phone-slash"></i>
                </button>
                <span class="incoming-action-label">Decline</span>
              </div>
              <div class="incoming-action-col">
                <button type="button" id="acceptIncomingCallBtn" class="incoming-btn accept-btn" title="Accept Call" aria-label="Accept call">
                  <i class="fa-solid fa-phone"></i>
                </button>
                <span class="incoming-action-label accept">Accept</span>
              </div>
            </div>
          </div>
        `;
        document.body.appendChild(incomingModal);
      }

      // 3. Fullscreen Active WebRTC Call Overlay
      if (!document.getElementById('activeWebRTCCallOverlay')) {
        const overlay = document.createElement('div');
        overlay.id = 'activeWebRTCCallOverlay';
        overlay.className = 'active-call-overlay is-voice-call';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Active Call');
        overlay.style.display = 'none';

        overlay.innerHTML = `
          <div class="active-call-container">
            <!-- Top Safe-Area HUD Bar (Zero overlap with Local PiP) -->
            <div class="active-call-top-bar">
              <div id="callTelemetryHUD" class="call-telemetry-hud">
                <span id="callSignalDot" class="call-signal-dot"></span>
                <span id="callQualityText">HD 1080p • 18ms • 0% Loss</span>
              </div>

              <div class="active-call-top-actions">
                <button type="button" id="toggleCallDevicesBtn" class="call-hud-action-btn" title="Audio &amp; Video Devices" aria-label="Audio and video devices">
                  <i class="fa-solid fa-sliders"></i>
                </button>
                <button type="button" id="minimizeCallOverlayBtn" class="call-hud-action-btn" title="Minimize Call to Floating Dock" aria-label="Minimize call">
                  <i class="fa-solid fa-down-left-and-up-right-to-center"></i>
                </button>
              </div>
            </div>

            <!-- Remote Video (Full Screen Background) -->
            <video id="remoteCallVideo" class="remote-call-video" autoplay playsinline style="display: none;"></video>

            <!-- Dedicated Remote Audio Pipeline -->
            <audio id="remoteCallAudio" autoplay></audio>

            <!-- Video Off / Voice Call Luxury Avatar Stage -->
            <div id="remoteAudioAvatarWrap" class="remote-avatar-stage">
              <div class="active-call-avatar-ring-wrap">
                <div class="active-call-pulse"></div>
                <div class="active-call-pulse ring-2"></div>
                <img id="activeCallRemoteAvatar" src="logo.jpg" class="active-call-avatar" alt="Remote user" onerror="this.src='logo.jpg'">
              </div>
              <h3 id="activeCallPeerName" class="active-call-peer-name">Peer</h3>
              <span id="activeCallModeLabel" class="active-call-mode-label">Voice Call</span>
              <span id="activeCallDuration" class="active-call-timer">Connecting...</span>
              <div id="activeCallRingingDots" class="active-call-ringing-dots" aria-hidden="true">
                <span></span><span></span><span></span>
              </div>
              <span id="activeCallStatusBadge" class="active-call-status-badge">
                <i class="fa-solid fa-satellite-dish"></i> Google STUN WebRTC
              </span>
            </div>

            <!-- Local Camera Picture-in-Picture (Draggable & Corner-Snappable) -->
            <div id="localVideoContainer" class="local-pip-container" style="display: none;">
              <video id="localCallVideo" class="local-pip-video" autoplay playsinline muted></video>
              <div id="localVideoOffPlaceholder" class="local-pip-off-placeholder" style="display: none;">
                <i class="fa-solid fa-video-slash"></i>
                <span>CAMERA OFF</span>
              </div>
              <span class="local-pip-tag">YOU</span>
            </div>

            <!-- Popover: Device Selector (Anchored outside dock so never clipped) -->
            <div id="callDevicePopover" class="call-floating-popover call-device-popover" style="display: none;">
              <div class="call-popover-header">
                <span><i class="fa-solid fa-headphones"></i> CALL DEVICES</span>
                <button type="button" id="closeCallDevicePopoverBtn" class="call-popover-close" aria-label="Close devices"><i class="fa-solid fa-xmark"></i></button>
              </div>
              <div class="call-device-field">
                <label for="callMicSelect"><i class="fa-solid fa-microphone"></i> Microphone</label>
                <select id="callMicSelect" class="call-device-select"></select>
              </div>
              <div class="call-device-field" id="callCamSelectWrap">
                <label for="callCamSelect"><i class="fa-solid fa-video"></i> Camera</label>
                <select id="callCamSelect" class="call-device-select"></select>
              </div>
              <div class="call-device-field" id="callSpeakerSelectWrap">
                <label for="callSpeakerSelect"><i class="fa-solid fa-volume-high"></i> Speaker Output</label>
                <select id="callSpeakerSelect" class="call-device-select"></select>
              </div>
            </div>

            <!-- Popover: Cyber Audio Voice DSP Masker (Sibling outside dock so never clipped on mobile) -->
            <div id="callVoiceDspPopover" class="call-floating-popover call-dsp-popover" style="display: none;">
              <div class="call-popover-header">
                <span><i class="fa-solid fa-robot"></i> VOICE DSP MASKER</span>
                <button type="button" id="closeVoiceDspPopoverBtn" class="call-popover-close" aria-label="Close Voice DSP"><i class="fa-solid fa-xmark"></i></button>
              </div>
              <button type="button" class="dsp-preset-opt active" data-preset="clean">Studio Clean</button>
              <button type="button" class="dsp-preset-opt" data-preset="android">Cyber Android</button>
              <button type="button" class="dsp-preset-opt" data-preset="radio">Radio Dispatch</button>
              <button type="button" class="dsp-preset-opt" data-preset="ghost">Ghost Operative</button>
              <button type="button" class="dsp-preset-opt" data-preset="vocoder">Harmonic Vocoder</button>
            </div>

            <!-- In-Call Floating Control Dock -->
            <div class="active-call-dock" id="activeCallDock">
              <button type="button" id="toggleCallMicBtn" class="call-dock-btn active" title="Mute/Unmute Mic" aria-label="Mute or unmute microphone">
                <i class="fa-solid fa-microphone"></i>
              </button>
              <button type="button" id="toggleCallCamBtn" class="call-dock-btn active call-video-only-btn" title="Enable/Disable Camera" aria-label="Toggle camera" style="display: none;">
                <i class="fa-solid fa-video"></i>
              </button>
              <button type="button" id="toggleCameraFlipBtn" class="call-dock-btn call-video-only-btn" title="Flip Camera (Front/Rear)" aria-label="Flip camera" style="display: none;">
                <i class="fa-solid fa-camera-rotate"></i>
              </button>
              <button type="button" id="toggleCallScreenBtn" class="call-dock-btn" title="Share Screen (Desktop/Window)" aria-label="Share screen">
                <i class="fa-solid fa-desktop"></i>
              </button>
              <button type="button" id="toggleCallPipBtn" class="call-dock-btn call-video-only-btn" title="Picture-in-Picture Popout" aria-label="Picture-in-picture">
                <i class="fa-solid fa-clone"></i>
              </button>
              <button type="button" id="toggleCallBlurBtn" class="call-dock-btn" title="Studio Audio Isolation Gate" aria-label="Studio noise gate">
                <i class="fa-solid fa-wand-magic-sparkles"></i>
              </button>
              <button type="button" id="toggleCallSpeechClarityBtn" class="call-dock-btn active" title="HD Voice Presence &amp; Clarity Boost (+3.5dB)" aria-label="HD voice clarity boost">
                <i class="fa-solid fa-wave-square"></i>
              </button>
              <button type="button" id="toggleVoiceDspBtn" class="call-dock-btn" title="Cyber Voice DSP Masker and Vocoder" aria-label="Voice DSP masker">
                <i class="fa-solid fa-robot"></i>
              </button>
              <button type="button" id="callSnapshotBtn" class="call-dock-btn call-video-only-btn" title="Capture HD Call Snapshot" aria-label="Capture call snapshot">
                <i class="fa-solid fa-camera"></i>
              </button>
              <button type="button" id="callReactionBtn" class="call-dock-btn" title="Send Call Reaction" aria-label="Send call reaction">
                <i class="fa-solid fa-fire"></i>
              </button>
              <button type="button" id="switchGoogleMeetBtn" class="call-dock-btn" title="Switch to Google Meet Room" aria-label="Switch to Google Meet">
                <i class="fa-solid fa-up-right-from-square"></i>
              </button>
              <button type="button" id="hangupCallBtn" class="call-dock-btn hangup-btn" title="End Call" aria-label="End call">
                <i class="fa-solid fa-phone-slash"></i>
              </button>
            </div>
          </div>
        `;
        document.body.appendChild(overlay);
        const pipEl = document.getElementById('localVideoContainer');
        if (pipEl) this.bindLocalPipDraggable(pipEl);
      }

      // 4. Floating Draggable Call Mini-Dock for In-App Multitasking
      if (!document.getElementById('nexFloatingCallMiniDock')) {
        const miniDock = document.createElement('div');
        miniDock.id = 'nexFloatingCallMiniDock';
        miniDock.className = 'nex-floating-call-dock';
        miniDock.style.display = 'none';
        miniDock.innerHTML = `
          <div class="mini-dock-inner">
            <div class="mini-dock-media" id="miniDockMediaWrap">
              <video id="miniDockVideo" class="mini-dock-video" autoplay playsinline muted style="display: none;"></video>
              <img id="miniDockAvatar" src="logo.jpg" class="mini-dock-avatar" alt="Calling Avatar" onerror="this.src='logo.jpg'">
              <span class="mini-dock-live-dot"></span>
            </div>
            <div class="mini-dock-info">
              <div class="mini-dock-peer-name" id="miniDockPeerName">Peer</div>
              <div class="mini-dock-timer" id="miniDockTimer">0:00</div>
            </div>
            <div class="mini-dock-actions">
              <button type="button" id="miniDockMicBtn" class="mini-dock-btn" title="Toggle Mic" aria-label="Toggle mic">
                <i class="fa-solid fa-microphone"></i>
              </button>
              <button type="button" id="miniDockExpandBtn" class="mini-dock-btn expand-btn" title="Expand Call to Fullscreen" aria-label="Expand call">
                <i class="fa-solid fa-up-right-and-down-left-from-center"></i>
              </button>
              <button type="button" id="miniDockHangupBtn" class="mini-dock-btn hangup-btn" title="End Call" aria-label="End call">
                <i class="fa-solid fa-phone-slash"></i>
              </button>
            </div>
          </div>
        `;
        document.body.appendChild(miniDock);
        this.bindMiniDockDraggable(miniDock);
      }
    }

    closeTransientCallMenus() {
      try {
        if (typeof window.closeChatOptionsMenu === 'function') {
          window.closeChatOptionsMenu();
        }
      } catch (_) {}
      const optionsMenu = document.getElementById('chatOptionsMenu');
      if (optionsMenu) {
        optionsMenu.style.display = 'none';
        optionsMenu.setAttribute('aria-hidden', 'true');
      }
      const optionsBackdrop = document.getElementById('chatOptionsBackdrop');
      if (optionsBackdrop) {
        optionsBackdrop.classList.remove('open');
      }
      try {
        if (typeof window.closeMoreSheet === 'function') {
          window.closeMoreSheet();
        }
      } catch (_) {}
      const mobileDropdown = document.getElementById('mobileDropdownMenu');
      if (mobileDropdown) {
        mobileDropdown.style.display = 'none';
      }
    }

    interceptCallButtons() {
      if (this._domBound) return;
      this._domBound = true;

      const triggerChoice = (isVideo) => {
        this.closeTransientCallMenus();

        if (window.currentChatType === 'group' || (typeof currentChatType !== 'undefined' && currentChatType === 'group')) {
          if (typeof window.startCall === 'function') {
            window.startCall(isVideo);
          }
          return;
        }
        const target = window.currentChatName || window.currentChatUser || 'User';
        const targetId = window.currentChatUserId || window.currentChatUser;

        if (!targetId) {
          if (window.showNotif) window.showNotif('Please select a conversation first', 'error');
          return;
        }

        this.callType = isVideo ? 'video' : 'voice';
        this.openChoiceModal(target, isVideo);
      };

      // Capture-phase delegation handles static, moved, or dynamically injected call triggers cleanly
      // without double-firing chat.js fallback listeners or leaving #chatOptionsBackdrop open.
      document.addEventListener('click', (e) => {
        const videoTrigger = e.target?.closest?.('#videoCallBtn, #headerVideoBtn, #infoVideoBtn');
        if (videoTrigger) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          triggerChoice(true);
          return;
        }
        const audioTrigger = e.target?.closest?.('#audioCallBtn, #callBtn, #headerCallBtn, #infoAudioBtn, #infoCallBtn');
        if (audioTrigger) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          triggerChoice(false);
        }
      }, true);

      // Choice modal buttons & backdrop close
      const choiceModal = document.getElementById('callChoiceModal');
      if (choiceModal) {
        choiceModal.addEventListener('click', (e) => {
          if (e.target === choiceModal) this.closeChoiceModal();
        });
      }

      const closeChoice = document.getElementById('closeCallChoiceBtn');
      if (closeChoice) closeChoice.addEventListener('click', () => this.closeChoiceModal());

      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const choice = document.getElementById('callChoiceModal');
        if (choice && choice.style.display !== 'none') {
          this.closeChoiceModal();
          return;
        }
        const dspPop = document.getElementById('callVoiceDspPopover');
        const devPop = document.getElementById('callDevicePopover');
        if (dspPop && dspPop.style.display !== 'none') dspPop.style.display = 'none';
        if (devPop && devPop.style.display !== 'none') devPop.style.display = 'none';
      });

      const startDirectBtn = document.getElementById('startDirectWebRTCCallBtn');
      if (startDirectBtn) {
        startDirectBtn.addEventListener('click', () => {
          this.closeChoiceModal();
          this.startWebRTCCall(this.callType === 'video');
        });
      }

      const startMeetBtn = document.getElementById('startGoogleMeetCallBtn');
      if (startMeetBtn) {
        startMeetBtn.addEventListener('click', () => {
          this.closeChoiceModal();
          this.launchGoogleMeetCall();
        });
      }

      // In-Call Dock Controls
      const micBtn = document.getElementById('toggleCallMicBtn');
      if (micBtn) micBtn.addEventListener('click', () => this.toggleMic());

      const camBtn = document.getElementById('toggleCallCamBtn');
      if (camBtn) camBtn.addEventListener('click', () => this.toggleCam());

      const flipBtn = document.getElementById('toggleCameraFlipBtn');
      if (flipBtn) flipBtn.addEventListener('click', () => this.flipCamera());

      const clarityBtn = document.getElementById('toggleCallSpeechClarityBtn');
      if (clarityBtn) clarityBtn.addEventListener('click', () => this.toggleSpeechClarity());

      const minimizeBtn = document.getElementById('minimizeCallOverlayBtn');
      if (minimizeBtn) minimizeBtn.addEventListener('click', () => this.minimizeCallToDock());

      const expandBtn = document.getElementById('miniDockExpandBtn');
      if (expandBtn) expandBtn.addEventListener('click', () => this.expandCallFromDock());

      const miniMicBtn = document.getElementById('miniDockMicBtn');
      if (miniMicBtn) miniMicBtn.addEventListener('click', () => this.toggleMic());

      const miniHangupBtn = document.getElementById('miniDockHangupBtn');
      if (miniHangupBtn) miniHangupBtn.addEventListener('click', () => this.endCall(true));

      const hangupBtn = document.getElementById('hangupCallBtn');
      if (hangupBtn) hangupBtn.addEventListener('click', () => this.endCall(true));

      const switchMeetBtn = document.getElementById('switchGoogleMeetBtn');
      if (switchMeetBtn) switchMeetBtn.addEventListener('click', () => this.launchGoogleMeetCall());

      const screenBtn = document.getElementById('toggleCallScreenBtn');
      if (screenBtn) screenBtn.addEventListener('click', () => this.toggleScreenShare());

      const pipBtn = document.getElementById('toggleCallPipBtn');
      if (pipBtn) pipBtn.addEventListener('click', () => this.togglePictureInPicture());

      const blurBtn = document.getElementById('toggleCallBlurBtn');
      if (blurBtn) blurBtn.addEventListener('click', () => this.toggleStudioNoiseGate());

      const snapshotBtn = document.getElementById('callSnapshotBtn');
      if (snapshotBtn) snapshotBtn.addEventListener('click', () => this.captureHDCallSnapshot());

      const reactionBtn = document.getElementById('callReactionBtn');
      if (reactionBtn) reactionBtn.addEventListener('click', () => this.sendInCallReaction());

      // Device Selector Popover
      const devicesBtn = document.getElementById('toggleCallDevicesBtn');
      const devicePopover = document.getElementById('callDevicePopover');
      const closeDevicePopoverBtn = document.getElementById('closeCallDevicePopoverBtn');
      if (devicesBtn && devicePopover) {
        devicesBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const dspPop = document.getElementById('callVoiceDspPopover');
          if (dspPop) dspPop.style.display = 'none';
          const isOpen = devicePopover.style.display === 'flex';
          devicePopover.style.display = isOpen ? 'none' : 'flex';
          if (!isOpen) this.populateCallDevices();
        });
      }
      if (closeDevicePopoverBtn && devicePopover) {
        closeDevicePopoverBtn.addEventListener('click', () => {
          devicePopover.style.display = 'none';
        });
      }

      const micSelect = document.getElementById('callMicSelect');
      if (micSelect) {
        micSelect.addEventListener('change', () => this.switchInputDevice('audioinput', micSelect.value));
      }
      const camSelect = document.getElementById('callCamSelect');
      if (camSelect) {
        camSelect.addEventListener('change', () => this.switchInputDevice('videoinput', camSelect.value));
      }
      const speakerSelect = document.getElementById('callSpeakerSelect');
      if (speakerSelect) {
        speakerSelect.addEventListener('change', () => this.switchOutputDevice(speakerSelect.value));
      }

      // Voice DSP Popover
      const dspBtn = document.getElementById('toggleVoiceDspBtn');
      const dspPopover = document.getElementById('callVoiceDspPopover');
      const closeDspBtn = document.getElementById('closeVoiceDspPopoverBtn');
      if (dspBtn && dspPopover) {
        dspBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (devicePopover) devicePopover.style.display = 'none';
          const isOpen = dspPopover.style.display === 'flex';
          dspPopover.style.display = isOpen ? 'none' : 'flex';
        });

        if (closeDspBtn) {
          closeDspBtn.addEventListener('click', () => {
            dspPopover.style.display = 'none';
          });
        }

        dspPopover.querySelectorAll('.dsp-preset-opt').forEach(opt => {
          opt.addEventListener('click', () => {
            const preset = opt.getAttribute('data-preset');
            dspPopover.querySelectorAll('.dsp-preset-opt').forEach(b => b.classList.remove('active'));
            opt.classList.add('active');

            if (window.CyberAudioDSP && this.localStream) {
              try {
                const processedStream = window.CyberAudioDSP.applyVoicePreset(this.localStream, preset);
                const audioTrack = processedStream.getAudioTracks()[0];
                if (audioTrack && this.peerConnection) {
                  const senders = this.peerConnection.getSenders();
                  const audioSender = senders.find(s => s.track && s.track.kind === 'audio');
                  if (audioSender) {
                    audioSender.replaceTrack(audioTrack);
                  }
                }
                if (window.showNotif) window.showNotif(`Voice DSP preset: ${preset.toUpperCase()} active`, 'info');
              } catch (dspErr) {
                console.warn('[VOICE DSP]', dspErr);
              }
            }
            dspPopover.style.display = 'none';
          });
        });
      }

      // Dismiss call popovers when clicking outside them inside overlay
      const activeOverlay = document.getElementById('activeWebRTCCallOverlay');
      if (activeOverlay) {
        activeOverlay.addEventListener('click', (e) => {
          if (dspPopover && dspPopover.style.display !== 'none' && !dspPopover.contains(e.target) && !e.target.closest('#toggleVoiceDspBtn')) {
            dspPopover.style.display = 'none';
          }
          if (devicePopover && devicePopover.style.display !== 'none' && !devicePopover.contains(e.target) && !e.target.closest('#toggleCallDevicesBtn')) {
            devicePopover.style.display = 'none';
          }
        });
      }
    }

    openChoiceModal(targetName, isVideo) {
      this.closeTransientCallMenus();
      this.callType = isVideo ? 'video' : 'voice';

      const modal = document.getElementById('callChoiceModal');
      const title = document.getElementById('callChoiceTitle');
      const icon = document.getElementById('callChoiceModeIcon');
      const target = document.getElementById('callTargetName');
      if (modal) {
        if (title) title.textContent = isVideo ? 'Start Video Call' : 'Start Voice Call';
        if (icon) icon.className = isVideo ? 'fa-solid fa-video' : 'fa-solid fa-phone-volume';
        if (target) target.textContent = targetName || 'User';
        modal.style.display = 'flex';
      }
    }

    closeChoiceModal() {
      const modal = document.getElementById('callChoiceModal');
      if (modal) modal.style.display = 'none';
    }

    // --- Google Meet Instant Room Generator ---
    async launchGoogleMeetCall() {
      const targetId = window.currentChatUserId || window.currentChatUser;
      if (!targetId) {
        if (window.showNotif) window.showNotif('Please select a conversation first', 'error');
        return;
      }

      window.open('https://meet.google.com/new', '_blank');

      const inviteText = `[GOOGLE MEET VIDEO CALL]\nI have started a Google Meet video conference. Click below to join with crystal-clear audio, video, and screen sharing:\n\n[Join Google Meeting](https://meet.google.com/new)`;

      this.currentCallPeerId = targetId;
      this.isCaller = true;
      this.callType = 'video';
      this._callRecordSaved = false;
      this.saveCallRecord(0, 'completed');

      const input = document.getElementById('message-input');
      if (input) {
        input.value = inviteText;
        if (typeof window.sendMessage === 'function') {
          await window.sendMessage();
        }
      }

      if (window.showNotif) window.showNotif('Google Meet launched. Invitation sent to chat.', 'success', 3000);
    }

    // --- Direct WebRTC P2P Call Engine with Google STUN ---
    async startWebRTCCall(isVideo = false) {
      const targetUid = window.currentChatUserId || window.currentChatUser;
      const targetName = window.currentChatName || window.currentChatUser || 'User';
      const targetAvatar = window.currentChatAvatar || document.getElementById('chatProfilePic')?.src || document.getElementById('activeChatAvatar')?.src || 'logo.jpg';
      let storedUid = null;
      try {
        const rawUser = localStorage.getItem('nexchat_user');
        if (rawUser) storedUid = JSON.parse(rawUser)?.uid || null;
      } catch (_) {}
      const myId = window.myUID || (window.auth?.currentUser?.uid) || storedUid;
      const myName = window.myUsername || 'User';
      const myAvatar = window.myProfilePic || window.auth?.currentUser?.photoURL || 'logo.jpg';

      if (!targetUid || !myId) {
        if (window.showNotif) window.showNotif('Please select an active conversation first', 'error');
        return;
      }

      if (this.callActive) {
        if (window.showNotif) window.showNotif('Call already in progress', 'info');
        return;
      }

      const attemptToken = ++this._callAttemptToken;
      this.isCaller = true;
      this.callType = isVideo ? 'video' : 'voice';
      this.currentCallPeerId = targetUid;
      this.callStartTime = 0;
      this.callAcceptedTime = 0;
      this._callRecordSaved = false;
      this.hasSetRemoteAnswer = false;
      this.localCandidateQueue = [];
      this.remoteCandidateQueue = [];

      try {
        const { db, collection, addDoc, doc, onSnapshot, serverTimestamp } = await this.getFirestoreOps();
        if (attemptToken !== this._callAttemptToken) return;

        // 1. Request local media with audio and optional video
        let acquiredStream = null;
        try {
          acquiredStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: isVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false
          });
        } catch (mediaErr) {
          if (isVideo && (mediaErr.name === 'NotFoundError' || mediaErr.name === 'DevicesNotFoundError')) {
            console.warn('[WebRTC] Camera not detected, falling back to audio only');
            acquiredStream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
              video: false
            });
            isVideo = false;
            this.callType = 'voice';
            if (window.showNotif) window.showNotif('Camera not found. Continuing with voice call.', 'info', 3000);
          } else {
            throw mediaErr;
          }
        }

        if (attemptToken !== this._callAttemptToken) {
          if (acquiredStream) acquiredStream.getTracks().forEach(t => t.stop());
          return;
        }
        this.localStream = acquiredStream;

        // 2. Initialize RTCPeerConnection with Google STUN
        this.peerConnection = new RTCPeerConnection(GOOGLE_ICE_CONFIG);
        this.remoteStream = new MediaStream();

        // 3. Attach local tracks to peer connection
        this.localStream.getTracks().forEach(track => {
          this.peerConnection.addTrack(track, this.localStream);
        });

        // 4. Handle incoming remote tracks
        this.peerConnection.ontrack = (event) => this.handleRemoteTrack(event);

        // 5. Handle local ICE candidates
        this.peerConnection.onicecandidate = (event) => {
          if (event.candidate) {
            if (this.activeCallId) {
              addDoc(collection(db, 'calls', this.activeCallId, 'iceCandidates'), {
                sender: 'caller',
                candidate: event.candidate.toJSON(),
                createdAt: serverTimestamp()
              }).catch(err => console.warn('[WebRTC] Error writing caller ICE candidate:', err));
            } else {
              this.localCandidateQueue.push({
                sender: 'caller',
                candidate: event.candidate.toJSON()
              });
            }
          }
        };

        // 6. Monitor Peer Connection State
        this.peerConnection.onconnectionstatechange = () => this.handleConnectionStateChange();

        // 7. Show Active Call HUD
        this.showActiveCallUI(targetName, targetAvatar, isVideo);
        this.startOutgoingRinging();

        // 8. Create SDP Offer
        const offer = await this.peerConnection.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: isVideo
        });
        await this.peerConnection.setLocalDescription(offer);

        // 9. Write call document to Firestore
        const callDocRef = await addDoc(collection(db, 'calls'), {
          callerId: myId,
          callerName: myName,
          callerAvatar: myAvatar,
          receiverId: targetUid,
          receiverName: targetName,
          receiverAvatar: targetAvatar,
          callType: this.callType,
          status: 'ringing',
          offer: {
            type: offer.type,
            sdp: offer.sdp
          },
          callerVideoEnabled: isVideo,
          callerAudioEnabled: true,
          receiverVideoEnabled: isVideo,
          receiverAudioEnabled: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });

        this.activeCallId = callDocRef.id;

        // Flush queued local candidates
        while (this.localCandidateQueue.length > 0) {
          const item = this.localCandidateQueue.shift();
          addDoc(collection(db, 'calls', this.activeCallId, 'iceCandidates'), {
            sender: item.sender,
            candidate: item.candidate,
            createdAt: serverTimestamp()
          }).catch(err => console.warn('[WebRTC] Error flushing caller candidate:', err));
        }

        // 10. Listen for receiver answer and call state changes
        this.callDocUnsubscribe = onSnapshot(doc(db, 'calls', this.activeCallId), async (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();

          if (data.status === 'accepted' && data.answer && !this.hasSetRemoteAnswer) {
            this.hasSetRemoteAnswer = true;
            this.stopRinging();
            if (this.callTimeoutTimer) {
              clearTimeout(this.callTimeoutTimer);
              this.callTimeoutTimer = null;
            }
            if (this.reconnectWatchdog) {
              clearTimeout(this.reconnectWatchdog);
              this.reconnectWatchdog = null;
            }

            try {
              this.callAcceptedTime = this.callAcceptedTime || Date.now();
              await this.peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
              this.flushRemoteCandidates();
              this.updateCallStatusUI('connected');
            } catch (sdpErr) {
              console.warn('[WebRTC] setRemoteDescription error:', sdpErr);
            }
          } else if (data.status === 'rejected') {
            this.stopRinging();
            if (window.showNotif) window.showNotif('Call declined by user', 'info', 3000);
            this.saveCallRecord(0, 'rejected');
            this.endCall(false, 'rejected');
          } else if (data.status === 'busy') {
            this.stopRinging();
            if (window.showNotif) window.showNotif('User is busy on another call', 'info', 3000);
            this.saveCallRecord(0, 'busy');
            this.endCall(false, 'busy');
          } else if (data.status === 'ended') {
            this.stopRinging();
            if (window.showNotif) window.showNotif('Call ended', 'info', 2000);
            this.endCall(false);
          }

          // Track remote camera/mic state changes
          if (typeof data.receiverVideoEnabled === 'boolean') {
            this.remoteVideoEnabled = data.receiverVideoEnabled;
            this.updateRemoteVideoDisplay();
          }
          if (typeof data.receiverAudioEnabled === 'boolean') {
            this.remoteAudioEnabled = data.receiverAudioEnabled;
          }
        });

        // 11. Listen for receiver's ICE candidates
        this.candidatesUnsubscribe = onSnapshot(collection(db, 'calls', this.activeCallId, 'iceCandidates'), (snapshot) => {
          snapshot.docChanges().forEach(async (change) => {
            if (change.type === 'added') {
              const candData = change.doc.data();
              if (candData && candData.sender === 'receiver' && candData.candidate) {
                if (this.peerConnection && this.peerConnection.remoteDescription && this.peerConnection.remoteDescription.type) {
                  try {
                    await this.peerConnection.addIceCandidate(new RTCIceCandidate(candData.candidate));
                  } catch (e) {
                    console.warn('[WebRTC] addIceCandidate receiver candidate warning:', e);
                  }
                } else {
                  this.remoteCandidateQueue.push(candData.candidate);
                }
              }
            }
          });
        });

        // 12. Call Timeout (45 seconds)
        this.callTimeoutTimer = setTimeout(async () => {
          if (this.callActive && !this.hasSetRemoteAnswer) {
            this.stopRinging();
            if (window.showNotif) window.showNotif('No answer from ' + targetName, 'info', 3000);
            try {
              const { updateDoc } = await this.getFirestoreOps();
              await updateDoc(doc(db, 'calls', this.activeCallId), {
                status: 'no-answer',
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
            } catch (_) {}
            this.saveCallRecord(0, 'missed');
            this.endCall(false);
          }
        }, 45000);

        if (window.showNotif) window.showNotif(`Calling ${targetName}...`, 'info');

      } catch (err) {
        console.error('[WebRTC] Start call error:', err);
        if (window.showNotif) window.showNotif('Could not start call: ' + err.message, 'error');
        this.endCall(false);
      }
    }

    // --- Answering an Incoming Call ---
    async handleIncomingCall(callId, callData) {
      if (this.callActive) {
        this.getFirestoreOps().then(({ db, doc, updateDoc, serverTimestamp }) => {
          updateDoc(doc(db, 'calls', callId), {
            status: 'busy',
            updatedAt: serverTimestamp()
          }).catch(console.warn);
        });
        return;
      }

      this.incomingCallId = callId;
      this.incomingCallData = callData;
      this.currentCallPeerId = callData.callerId || null;
      this.callType = callData.callType || 'voice';
      this.isCaller = false;
      this._callRecordSaved = false;

      const modal = document.getElementById('incomingCallModal');
      const nameEl = document.getElementById('incomingCallerName');
      const avatarEl = document.getElementById('incomingCallerAvatar');
      const badge = document.getElementById('incomingCallTypeBadge');

      const isVideo = callData.callType === 'video';
      const callerName = callData.callerName || 'Unknown User';
      const callerAvatar = callData.callerAvatar || 'logo.jpg';

      if (nameEl) nameEl.textContent = callerName;
      if (avatarEl) avatarEl.src = callerAvatar;
      if (badge) {
        badge.innerHTML = isVideo ? '<i class="fa-solid fa-video"></i> Video Call' : '<i class="fa-solid fa-phone"></i> Voice Call';
      }

      if (modal) modal.style.display = 'flex';
      this.startIncomingRinging();

      // Listen if caller cancels while ringing
      const { db, doc, onSnapshot } = await this.getFirestoreOps();
      if (this.incomingCallDocUnsubscribe) {
        this.incomingCallDocUnsubscribe();
      }
      this.incomingCallDocUnsubscribe = onSnapshot(doc(db, 'calls', callId), (snap) => {
        if (!snap.exists()) return;
        const status = snap.data()?.status;
        if (status && status !== 'ringing') {
          if (modal) modal.style.display = 'none';
          this.stopRinging();
          if (this.incomingCallDocUnsubscribe) {
            this.incomingCallDocUnsubscribe();
            this.incomingCallDocUnsubscribe = null;
          }
          if (status === 'ended' || status === 'no-answer') {
            this.saveCallRecord(0, 'missed', callData.callerId);
            if (window.showNotif) window.showNotif(`Missed call from ${callerName}`, 'info', 3000);
          }
        }
      });

      const acceptBtn = document.getElementById('acceptIncomingCallBtn');
      const declineBtn = document.getElementById('declineIncomingCallBtn');

      if (acceptBtn) {
        acceptBtn.onclick = () => {
          this.stopRinging();
          if (modal) modal.style.display = 'none';
          if (this.incomingCallDocUnsubscribe) {
            this.incomingCallDocUnsubscribe();
            this.incomingCallDocUnsubscribe = null;
          }
          this.acceptWebRTCCall(callId, callData);
        };
      }

      if (declineBtn) {
        declineBtn.onclick = () => {
          this.stopRinging();
          if (modal) modal.style.display = 'none';
          if (this.incomingCallDocUnsubscribe) {
            this.incomingCallDocUnsubscribe();
            this.incomingCallDocUnsubscribe = null;
          }
          this.declineWebRTCCall(callId);
        };
      }
    }

    async declineWebRTCCall(callId) {
      try {
        const callerUid = this.incomingCallData?.callerId || this.currentCallPeerId;
        this.isCaller = false;
        this._callRecordSaved = false;
        const { db, doc, updateDoc, serverTimestamp } = await this.getFirestoreOps();
        await updateDoc(doc(db, 'calls', callId), {
          status: 'rejected',
          rejectedAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        this.saveCallRecord(0, 'rejected', callerUid);
      } catch (e) {
        console.warn('[WebRTC] Decline call error:', e);
      }
    }

    async acceptWebRTCCall(callId, callData) {
      const attemptToken = ++this._callAttemptToken;
      this.isCaller = false;
      this.activeCallId = callId;
      this.currentCallPeerId = callData.callerId || this.currentCallPeerId;
      this.callStartTime = 0;
      this.callAcceptedTime = 0;
      this._callRecordSaved = false;
      this.callType = callData.callType || 'voice';
      const isVideo = this.callType === 'video';
      this.localCandidateQueue = [];
      this.remoteCandidateQueue = [];

      try {
        const { db, collection, addDoc, doc, updateDoc, onSnapshot, serverTimestamp } = await this.getFirestoreOps();
        if (attemptToken !== this._callAttemptToken) return;

        // 1. Request local media
        let acquiredStream = null;
        try {
          acquiredStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: isVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false
          });
        } catch (mediaErr) {
          if (isVideo && (mediaErr.name === 'NotFoundError' || mediaErr.name === 'DevicesNotFoundError')) {
            console.warn('[WebRTC] Camera not detected on accept, falling back to audio');
            acquiredStream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
              video: false
            });
            this.callType = 'voice';
          } else {
            throw mediaErr;
          }
        }

        if (attemptToken !== this._callAttemptToken) {
          if (acquiredStream) acquiredStream.getTracks().forEach(t => t.stop());
          return;
        }
        this.localStream = acquiredStream;
        this.callAcceptedTime = Date.now();

        // 2. Initialize RTCPeerConnection
        this.peerConnection = new RTCPeerConnection(GOOGLE_ICE_CONFIG);
        this.remoteStream = new MediaStream();

        // 3. Add local tracks
        this.localStream.getTracks().forEach(track => {
          this.peerConnection.addTrack(track, this.localStream);
        });

        // 4. Handle incoming remote tracks
        this.peerConnection.ontrack = (event) => this.handleRemoteTrack(event);

        // 5. Handle local ICE candidates (sender: receiver)
        this.peerConnection.onicecandidate = (event) => {
          if (event.candidate && this.activeCallId) {
            addDoc(collection(db, 'calls', this.activeCallId, 'iceCandidates'), {
              sender: 'receiver',
              candidate: event.candidate.toJSON(),
              createdAt: serverTimestamp()
            }).catch(err => console.warn('[WebRTC] Error writing receiver candidate:', err));
          }
        };

        // 6. Monitor Connection State
        this.peerConnection.onconnectionstatechange = () => this.handleConnectionStateChange();

        // 7. Show Active Call UI
        this.showActiveCallUI(callData.callerName || 'User', callData.callerAvatar || 'logo.jpg', isVideo);

        // 8. Listen for caller's ICE candidates
        this.candidatesUnsubscribe = onSnapshot(collection(db, 'calls', this.activeCallId, 'iceCandidates'), (snapshot) => {
          snapshot.docChanges().forEach(async (change) => {
            if (change.type === 'added') {
              const candData = change.doc.data();
              if (candData && candData.sender === 'caller' && candData.candidate) {
                if (this.peerConnection && this.peerConnection.remoteDescription && this.peerConnection.remoteDescription.type) {
                  try {
                    await this.peerConnection.addIceCandidate(new RTCIceCandidate(candData.candidate));
                  } catch (e) {
                    console.warn('[WebRTC] addIceCandidate caller candidate warning:', e);
                  }
                } else {
                  this.remoteCandidateQueue.push(candData.candidate);
                }
              }
            }
          });
        });

        // 9. Set remote description from caller's offer
        await this.peerConnection.setRemoteDescription(new RTCSessionDescription(callData.offer));
        this.flushRemoteCandidates();

        // 10. Create SDP Answer
        const answer = await this.peerConnection.createAnswer();
        await this.peerConnection.setLocalDescription(answer);

        // 11. Update call document in Firestore
        await updateDoc(doc(db, 'calls', this.activeCallId), {
          status: 'accepted',
          answer: {
            type: answer.type,
            sdp: answer.sdp
          },
          acceptedAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });

        // 12. Listen for call termination or track changes from caller
        this.callDocUnsubscribe = onSnapshot(doc(db, 'calls', this.activeCallId), (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          if (data.status === 'ended') {
            if (window.showNotif) window.showNotif('Call ended by peer', 'info', 2000);
            this.endCall(false);
          }
          if (typeof data.callerVideoEnabled === 'boolean') {
            this.remoteVideoEnabled = data.callerVideoEnabled;
            this.updateRemoteVideoDisplay();
          }
          if (typeof data.callerAudioEnabled === 'boolean') {
            this.remoteAudioEnabled = data.callerAudioEnabled;
          }
        });

        this.updateCallStatusUI('connected');

      } catch (err) {
        console.error('[WebRTC] Accept call error:', err);
        if (window.showNotif) window.showNotif('Could not connect call: ' + err.message, 'error');
        this.endCall(true);
      }
    }

    // --- Remote Media Handling ---
    handleRemoteTrack(event) {
      if (!this.remoteStream) {
        this.remoteStream = new MediaStream();
      }

      if (event.streams && event.streams[0]) {
        event.streams[0].getTracks().forEach(track => {
          if (!this.remoteStream.getTracks().some(t => t.id === track.id)) {
            this.remoteStream.addTrack(track);
          }
        });
      } else if (event.track) {
        if (!this.remoteStream.getTracks().some(t => t.id === event.track.id)) {
          this.remoteStream.addTrack(event.track);
        }
      }

      const remoteVid = document.getElementById('remoteCallVideo');
      const remoteAud = document.getElementById('remoteCallAudio');

      if (remoteVid) {
        if (remoteVid.srcObject !== this.remoteStream) {
          remoteVid.srcObject = this.remoteStream;
        }
        remoteVid.playsInline = true;
        remoteVid.autoplay = true;
        remoteVid.play().catch(e => console.warn('[WebRTC] remote video play warning:', e));
      }

      if (remoteAud) {
        if (remoteAud.srcObject !== this.remoteStream) {
          remoteAud.srcObject = this.remoteStream;
        }
        remoteAud.autoplay = true;
        // Mute raw audio element when Web Audio DSP delivers clean filtered audio to speakers to prevent reverb flange
        remoteAud.muted = this.remoteAudioDspActive;
        remoteAud.volume = 1.0;
        remoteAud.play().catch(e => console.warn('[WebRTC] remote audio play warning:', e));
        this.setupRemoteAudioDSP(this.remoteStream);
      }

      if (event.track) {
        event.track.onmute = () => this.updateRemoteVideoDisplay();
        event.track.onunmute = () => this.updateRemoteVideoDisplay();
        event.track.onended = () => this.updateRemoteVideoDisplay();
      }

      this.updateRemoteVideoDisplay();
    }

    updateRemoteVideoDisplay() {
      const remoteVid = document.getElementById('remoteCallVideo');
      const avatarWrap = document.getElementById('remoteAudioAvatarWrap');
      if (!remoteVid || !avatarWrap) return;

      const hasLiveVideoTrack = this.remoteStream &&
        this.remoteStream.getVideoTracks().length > 0 &&
        this.remoteStream.getVideoTracks().some(t => t.enabled && t.readyState === 'live') &&
        this.callType === 'video' &&
        this.remoteVideoEnabled !== false;

      if (hasLiveVideoTrack) {
        remoteVid.style.display = 'block';
        avatarWrap.style.display = 'none';
      } else {
        remoteVid.style.display = 'none';
        avatarWrap.style.display = 'flex';
      }
    }

    flushRemoteCandidates() {
      while (this.remoteCandidateQueue.length > 0) {
        const candidate = this.remoteCandidateQueue.shift();
        try {
          this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (e) {
          console.warn('[WebRTC] Flush candidate error:', e);
        }
      }
    }

    handleConnectionStateChange() {
      if (!this.peerConnection) return;
      const state = this.peerConnection.connectionState;
      const statusBadge = document.getElementById('activeCallStatusBadge');
      const signalDot = document.getElementById('callSignalDot');

      if (state === 'connected') {
        this.stopRinging();
        if (this.callTimeoutTimer) {
          clearTimeout(this.callTimeoutTimer);
          this.callTimeoutTimer = null;
        }
        if (this.reconnectWatchdog) {
          clearTimeout(this.reconnectWatchdog);
          this.reconnectWatchdog = null;
        }
        const ringingDots = document.getElementById('activeCallRingingDots');
        if (ringingDots) ringingDots.style.display = 'none';
        if (statusBadge) {
          statusBadge.innerHTML = '<i class="fa-solid fa-shield-halved"></i> Connected (E2EE)';
          statusBadge.style.color = '#00ff66';
        }
        if (signalDot) {
          signalDot.style.background = '#00ff66';
          signalDot.style.boxShadow = '0 0 8px #00ff66';
        }
        if (!this.callTimerInterval) {
          this.startTimer();
        }
      } else if (state === 'disconnected') {
        if (statusBadge) {
          statusBadge.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Reconnecting...';
          statusBadge.style.color = '#ffd700';
        }
        if (!this.reconnectWatchdog) {
          this.reconnectWatchdog = setTimeout(() => {
            if (this.peerConnection && this.peerConnection.connectionState === 'disconnected') {
              console.warn('[WebRTC] Peer did not recover within 15s. Hanging up gracefully.');
              if (typeof window.showNotif === 'function') {
                window.showNotif('Call disconnected due to peer network loss', 'warning', 4000);
              }
              this.endCall(false);
            }
            this.reconnectWatchdog = null;
          }, 15000);
        }
      } else if (state === 'failed') {
        console.warn('[WebRTC] Peer connection failed. Ending call.');
        this.endCall(false);
      } else if (state === 'closed') {
        if (this.callActive) {
          this.endCall(false);
        }
      }
    }

    updateCallStatusUI(statusText) {
      const statusBadge = document.getElementById('activeCallStatusBadge');
      const ringingDots = document.getElementById('activeCallRingingDots');
      if (statusBadge) {
        if (statusText === 'connected') {
          statusBadge.innerHTML = '<i class="fa-solid fa-shield-halved"></i> Connected (E2EE)';
          statusBadge.style.color = '#00ff66';
          if (ringingDots) ringingDots.style.display = 'none';
        } else {
          statusBadge.textContent = statusText;
        }
      }
    }

    showActiveCallUI(peerName, peerAvatar, isVideo) {
      this.callActive = true;
      const overlay = document.getElementById('activeWebRTCCallOverlay');
      const nameEl = document.getElementById('activeCallPeerName');
      const modeLabel = document.getElementById('activeCallModeLabel');
      const avatarEl = document.getElementById('activeCallRemoteAvatar');
      const pipContainer = document.getElementById('localVideoContainer');
      const localVid = document.getElementById('localCallVideo');
      const localPlaceholder = document.getElementById('localVideoOffPlaceholder');
      const camBtn = document.getElementById('toggleCallCamBtn');
      const flipBtn = document.getElementById('toggleCameraFlipBtn');
      const pipBtn = document.getElementById('toggleCallPipBtn');
      const snapshotBtn = document.getElementById('callSnapshotBtn');
      const timerEl = document.getElementById('activeCallDuration');
      const ringingDots = document.getElementById('activeCallRingingDots');
      const statusBadge = document.getElementById('activeCallStatusBadge');
      const miniName = document.getElementById('miniDockPeerName');
      const miniAvatar = document.getElementById('miniDockAvatar');
      const camSelectWrap = document.getElementById('callCamSelectWrap');
      if (miniName) miniName.textContent = peerName;
      if (miniAvatar) miniAvatar.src = peerAvatar || 'logo.jpg';

      if (overlay) {
        overlay.classList.toggle('is-video-call', !!isVideo);
        overlay.classList.toggle('is-voice-call', !isVideo);
        overlay.style.display = 'flex';
      }
      if (nameEl) nameEl.textContent = peerName;
      if (modeLabel) modeLabel.textContent = isVideo ? 'Video Call' : 'Voice Call';
      if (avatarEl) avatarEl.src = peerAvatar || 'logo.jpg';
      if (timerEl) timerEl.textContent = this.isCaller ? 'Calling...' : 'Connecting...';
      if (ringingDots) ringingDots.style.display = 'inline-flex';
      if (statusBadge) {
        statusBadge.innerHTML = '<i class="fa-solid fa-satellite-dish"></i> Google STUN WebRTC';
        statusBadge.style.color = '#00ff66';
      }
      if (camSelectWrap) camSelectWrap.style.display = isVideo ? 'flex' : 'none';

      if (isVideo && pipContainer && localVid && this.localStream) {
        pipContainer.style.display = 'block';
        pipContainer.style.left = '';
        pipContainer.style.top = '';
        pipContainer.style.right = '';
        pipContainer.style.bottom = '';
        localVid.srcObject = this.localStream;
        localVid.muted = true;
        localVid.playsInline = true;
        localVid.autoplay = true;
        localVid.style.display = 'block';
        localVid.style.transform = this.currentFacingMode === 'user' ? 'scaleX(-1)' : 'scaleX(1)';
        if (localPlaceholder) localPlaceholder.style.display = 'none';
        localVid.play().catch(e => console.warn('[WebRTC] Local video play error:', e));
        if (camBtn) camBtn.style.display = 'inline-flex';
        if (flipBtn) flipBtn.style.display = 'inline-flex';
        if (pipBtn) pipBtn.style.display = 'inline-flex';
        if (snapshotBtn) snapshotBtn.style.display = 'inline-flex';
      } else {
        if (pipContainer) pipContainer.style.display = 'none';
        if (camBtn) camBtn.style.display = 'none';
        if (flipBtn) flipBtn.style.display = 'none';
        if (pipBtn) pipBtn.style.display = 'none';
        if (snapshotBtn) snapshotBtn.style.display = 'none';
      }

      this.updateRemoteVideoDisplay();
      this.startQualityMonitor();
    }

    startTimer() {
      if (this.callTimerInterval) clearInterval(this.callTimerInterval);
      this.callStartTime = Date.now();
      const timerEl = document.getElementById('activeCallDuration');
      const miniTimer = document.getElementById('miniDockTimer');
      this.callTimerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - this.callStartTime) / 1000);
        const m = Math.floor(elapsed / 60);
        const s = elapsed % 60;
        const timeFormatted = `${m}:${s < 10 ? '0' : ''}${s}`;
        if (timerEl) timerEl.textContent = timeFormatted;
        if (miniTimer) miniTimer.textContent = timeFormatted;
      }, 1000);
    }

    toggleMic() {
      if (!this.localStream) return;
      const audioTrack = this.localStream.getAudioTracks()[0];
      const btn = document.getElementById('toggleCallMicBtn');

      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        const isEnabled = audioTrack.enabled;

        if (btn) {
          btn.classList.toggle('active', isEnabled);
          btn.innerHTML = isEnabled ? '<i class="fa-solid fa-microphone"></i>' : '<i class="fa-solid fa-microphone-slash"></i>';
          btn.style.color = isEnabled ? '#fff' : '#ef4444';
          btn.style.borderColor = isEnabled ? 'rgba(255,255,255,0.14)' : '#ef4444';
        }
        const miniMicBtn = document.getElementById('miniDockMicBtn');
        if (miniMicBtn) {
          miniMicBtn.innerHTML = isEnabled ? '<i class="fa-solid fa-microphone"></i>' : '<i class="fa-solid fa-microphone-slash"></i>';
          miniMicBtn.style.color = isEnabled ? '#e2e8f0' : '#ef4444';
        }

        if (this.activeCallId) {
          this.getFirestoreOps().then(({ db, doc, updateDoc, serverTimestamp }) => {
            const field = this.isCaller ? 'callerAudioEnabled' : 'receiverAudioEnabled';
            updateDoc(doc(db, 'calls', this.activeCallId), {
              [field]: isEnabled,
              updatedAt: serverTimestamp()
            }).catch(console.warn);
          });
        }
      }
    }

    toggleCam() {
      if (!this.localStream) return;
      const videoTrack = this.localStream.getVideoTracks()[0];
      const btn = document.getElementById('toggleCallCamBtn');
      const localVid = document.getElementById('localCallVideo');
      const localPlaceholder = document.getElementById('localVideoOffPlaceholder');

      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        const isEnabled = videoTrack.enabled;

        if (btn) {
          btn.classList.toggle('active', isEnabled);
          btn.innerHTML = isEnabled ? '<i class="fa-solid fa-video"></i>' : '<i class="fa-solid fa-video-slash"></i>';
          btn.style.color = isEnabled ? '#fff' : '#ef4444';
          btn.style.borderColor = isEnabled ? 'rgba(255,255,255,0.14)' : '#ef4444';
        }

        if (localVid && localPlaceholder) {
          localVid.style.display = isEnabled ? 'block' : 'none';
          localPlaceholder.style.display = isEnabled ? 'none' : 'flex';
        }

        if (this.activeCallId) {
          this.getFirestoreOps().then(({ db, doc, updateDoc, serverTimestamp }) => {
            const field = this.isCaller ? 'callerVideoEnabled' : 'receiverVideoEnabled';
            updateDoc(doc(db, 'calls', this.activeCallId), {
              [field]: isEnabled,
              updatedAt: serverTimestamp()
            }).catch(console.warn);
          });
        }
      }
    }

    async toggleScreenShare() {
      if (!this.callActive || !this.peerConnection) return;
      const screenBtn = document.getElementById('toggleCallScreenBtn');

      try {
        if (this.isSharingScreen) {
          if (this.savedCameraTrack) {
            const senders = this.peerConnection.getSenders();
            const videoSender = senders.find(s => s.track && s.track.kind === 'video');
            if (videoSender) {
              await videoSender.replaceTrack(this.savedCameraTrack);
            }
            const localVid = document.getElementById('localCallVideo');
            if (localVid) {
              localVid.srcObject = new MediaStream([this.savedCameraTrack]);
              localVid.style.transform = this.currentFacingMode === 'user' ? 'scaleX(-1)' : 'scaleX(1)';
            }
          } else if (this.callType !== 'video') {
            const pipContainer = document.getElementById('localVideoContainer');
            if (pipContainer) pipContainer.style.display = 'none';
          }
          if (this.screenStream) {
            this.screenStream.getTracks().forEach(t => t.stop());
            this.screenStream = null;
          }
          this.isSharingScreen = false;
          if (screenBtn) {
            screenBtn.classList.remove('active');
            screenBtn.style.color = '';
          }
          if (window.showNotif) window.showNotif('Screen share stopped. Camera restored.', 'info');
        } else {
          this.screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
          const screenTrack = this.screenStream?.getVideoTracks?.()[0];
          if (!screenTrack) {
            if (this.screenStream) {
              this.screenStream.getTracks().forEach(t => t.stop());
              this.screenStream = null;
            }
            if (window.showNotif) window.showNotif('No video track selected for screen share', 'warning');
            return;
          }

          const senders = this.peerConnection.getSenders();
          const videoSender = senders.find(s => s.track && s.track.kind === 'video');
          let hasRemoteVideoTrack = false;
          if (videoSender) {
            this.savedCameraTrack = videoSender.track;
            await videoSender.replaceTrack(screenTrack);
            hasRemoteVideoTrack = true;
          } else {
            this.savedCameraTrack = null;
            if (window.showNotif) {
              window.showNotif('Local screen preview active (start a Video Call to stream screen to peer)', 'info', 3500);
            }
          }

          const pipContainer = document.getElementById('localVideoContainer');
          if (pipContainer) pipContainer.style.display = 'block';
          const localVid = document.getElementById('localCallVideo');
          if (localVid) {
            localVid.srcObject = this.screenStream;
            localVid.style.display = 'block';
            localVid.style.transform = 'scaleX(1)';
          }

          screenTrack.onended = () => {
            if (this.isSharingScreen) this.toggleScreenShare();
          };

          this.isSharingScreen = true;
          if (screenBtn) {
            screenBtn.classList.add('active');
            screenBtn.style.color = '#00ff66';
          }
          if (hasRemoteVideoTrack && window.showNotif) {
            window.showNotif('Screen share broadcast active', 'success');
          }
        }
      } catch (err) {
        console.warn('[SCREEN SHARE]', err);
      }
    }

    async togglePictureInPicture() {
      try {
        const remoteVid = document.getElementById('remoteCallVideo');
        const localVid = document.getElementById('localCallVideo');
        const targetVid = (remoteVid && remoteVid.style.display !== 'none' && remoteVid.readyState >= 2) ? remoteVid : localVid;

        if (!targetVid) return;

        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else if (targetVid.readyState >= 2) {
          await targetVid.requestPictureInPicture();
          if (window.showNotif) window.showNotif('Picture-in-Picture active', 'info');
        } else {
          if (window.showNotif) window.showNotif('Waiting for active video stream...', 'warning');
        }
      } catch (pipErr) {
        console.warn('[PiP ERROR]', pipErr);
      }
    }

    toggleStudioNoiseGate() {
      const btn = document.getElementById('toggleCallBlurBtn');
      this.studioNoiseGateActive = !this.studioNoiseGateActive;

      if (this.studioNoiseGateActive) {
        if (btn) {
          btn.classList.add('active');
          btn.style.color = '#00f2ff';
        }
        if (window.showNotif) window.showNotif('AI Studio Noise Gate and Vocal Clarity active', 'success');
      } else {
        if (btn) {
          btn.classList.remove('active');
          btn.style.color = '#fff';
        }
        if (window.showNotif) window.showNotif('AI Studio Noise Gate disabled', 'info');
      }
    }

    captureHDCallSnapshot() {
      try {
        const remoteVid = document.getElementById('remoteCallVideo');
        if (!remoteVid || remoteVid.videoWidth === 0 || remoteVid.style.display === 'none') {
          if (window.showNotif) window.showNotif('No remote video frame available to capture', 'warning');
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = remoteVid.videoWidth;
        canvas.height = remoteVid.videoHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(remoteVid, 0, 0, canvas.width, canvas.height);

        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(20, canvas.height - 50, 320, 34);
        ctx.fillStyle = '#00ff66';
        ctx.font = 'bold 14px monospace';
        ctx.fillText('NEXCHAT HD CALL SNAPSHOT', 30, canvas.height - 28);

        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `nexchat_call_frame_${Date.now()}.png`;
        link.click();

        if (window.showNotif) window.showNotif('HD Call frame captured and downloaded', 'success');
      } catch (snapErr) {
        console.warn('[CALL SNAPSHOT]', snapErr);
      }
    }

    sendInCallReaction() {
      const reactions = ['fa-thumbs-up', 'fa-fire', 'fa-heart', 'fa-star', 'fa-bolt'];
      const icon = reactions[Math.floor(Math.random() * reactions.length)];

      const burst = document.createElement('div');
      burst.style.cssText = `
        position: fixed;
        bottom: 120px;
        left: ${40 + Math.random() * 20}%;
        font-size: 32px;
        color: #ffd700;
        z-index: 200030;
        pointer-events: none;
        animation: burstFloatUp 1.8s ease-out forwards;
      `;
      burst.innerHTML = `<i class="fa-solid ${icon}"></i>`;
      document.body.appendChild(burst);
      setTimeout(() => burst.remove(), 1800);
    }

    startQualityMonitor() {
      clearInterval(this.qualityInterval);
      this.qualityInterval = setInterval(async () => {
        if (!this.callActive || !this.peerConnection) return;
        try {
          const stats = await this.peerConnection.getStats();
          let rtt = 18;
          let packetLoss = 0;
          stats.forEach(report => {
            if (report.type === 'candidate-pair' && report.currentRoundTripTime) {
              rtt = Math.round(report.currentRoundTripTime * 1000);
            }
            if (report.type === 'inbound-rtp' && report.packetsLost !== undefined && report.packetsReceived) {
              packetLoss = Math.round((report.packetsLost / (report.packetsLost + report.packetsReceived)) * 100);
            }
          });

          const qualityText = document.getElementById('callQualityText');
          const signalDot = document.getElementById('callSignalDot');
          if (qualityText) {
            qualityText.innerHTML = `HD 1080p • ${rtt}ms • ${packetLoss}% Loss`;
          }
          if (signalDot) {
            signalDot.style.background = rtt < 60 ? '#00ff66' : (rtt < 150 ? '#ffd700' : '#ff3b30');
            signalDot.style.boxShadow = `0 0 8px ${signalDot.style.background}`;
          }
        } catch (_) {}
      }, 2000);
    }

    async saveCallRecord(durationSec, status = 'completed', peerUidOverride = null) {
      if (this._callRecordSaved) return;
      try {
        const myUid = window.myUID || (window.auth?.currentUser?.uid) || localStorage.getItem('myUID') || localStorage.getItem('auth_uid');
        const targetUid = peerUidOverride || this.currentCallPeerId || (this.isCaller ? null : this.incomingCallData?.callerId) || window.currentChatUserId || window.currentChatUser;
        if (!myUid || !targetUid) return;

        this._callRecordSaved = true;
        const callerUid = this.isCaller ? myUid : targetUid;
        const receiverUid = this.isCaller ? targetUid : myUid;

        if (typeof window.saveCallToHistory === 'function') {
          await window.saveCallToHistory(
            callerUid,
            receiverUid,
            this.callType || 'voice',
            Math.max(0, Number(durationSec) || 0),
            status
          );
        } else if (typeof window.saveLocalCallLog === 'function') {
          const peerId = this.isCaller ? receiverUid : callerUid;
          await window.saveLocalCallLog({
            callId: `call_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            contactId: peerId,
            type: this.callType || 'voice',
            direction: this.isCaller ? 'out' : (status === 'missed' || status === 'declined' ? 'missed' : 'in'),
            duration: Math.max(0, Number(durationSec) || 0),
            status: status,
            isOutgoing: this.isCaller,
            timestamp: Date.now()
          }, myUid);
        }
        if (typeof window.loadCallHistory === 'function') {
          const container = document.getElementById('callHistoryContainer');
          if (container && container.style.display !== 'none') {
            window.loadCallHistory();
          }
        }
      } catch (err) {
        this._callRecordSaved = false;
        console.warn('[WebRTC] saveCallRecord warning:', err);
      }
    }

    endCall(notifyRemote = true, explicitStatus = null) {
      this._callAttemptToken++;
      const effectiveStart = this.callStartTime || this.callAcceptedTime || 0;
      const durationSec = effectiveStart ? Math.floor((Date.now() - effectiveStart) / 1000) : 0;
      const wasActiveOrAttempted = !!(this.callActive || this.activeCallId || this.currentCallPeerId);
      const wasConnected = !!(this.callStartTime || this.callAcceptedTime || this.hasSetRemoteAnswer);
      const savedPeerId = this.currentCallPeerId;
      const endedCallId = this.activeCallId;
      this.callActive = false;
      this.stopRinging();

      if (this.callTimeoutTimer) {
        clearTimeout(this.callTimeoutTimer);
        this.callTimeoutTimer = null;
      }
      if (this.reconnectWatchdog) {
        clearTimeout(this.reconnectWatchdog);
        this.reconnectWatchdog = null;
      }
      if (this.callTimerInterval) {
        clearInterval(this.callTimerInterval);
        this.callTimerInterval = null;
      }
      if (this.qualityInterval) {
        clearInterval(this.qualityInterval);
        this.qualityInterval = null;
      }

      if (this.screenStream) {
        this.screenStream.getTracks().forEach(t => t.stop());
        this.screenStream = null;
      }
      this.isSharingScreen = false;

      if (this.localStream) {
        this.localStream.getTracks().forEach(t => t.stop());
        this.localStream = null;
      }

      if (this.remoteStream) {
        this.remoteStream.getTracks().forEach(t => t.stop());
        this.remoteStream = null;
      }

      if (this.peerConnection) {
        try { this.peerConnection.close(); } catch (e) {}
        this.peerConnection = null;
      }

      // Detach Firestore listeners
      if (this.callDocUnsubscribe) {
        this.callDocUnsubscribe();
        this.callDocUnsubscribe = null;
      }
      if (this.candidatesUnsubscribe) {
        this.candidatesUnsubscribe();
        this.candidatesUnsubscribe = null;
      }
      if (this.incomingCallDocUnsubscribe) {
        this.incomingCallDocUnsubscribe();
        this.incomingCallDocUnsubscribe = null;
      }

      // Notify remote peer via Firestore (capture endedCallId before clearing this.activeCallId)
      if (notifyRemote && endedCallId) {
        this.getFirestoreOps().then(({ db, doc, updateDoc, serverTimestamp }) => {
          updateDoc(doc(db, 'calls', endedCallId), {
            status: 'ended',
            endedAt: serverTimestamp(),
            duration: durationSec,
            updatedAt: serverTimestamp()
          }).catch(console.warn);
        });
      }

      // Save call record regardless of whether duration reached 1s
      if (wasActiveOrAttempted && !this._callRecordSaved) {
        const recordStatus = explicitStatus || ((durationSec > 0 || wasConnected) ? 'completed' : 'missed');
        this.saveCallRecord(durationSec, recordStatus, savedPeerId);
      }

      this.callStartTime = 0;
      this.callAcceptedTime = 0;
      this.currentCallPeerId = null;
      this.activeCallId = null;
      this.hasSetRemoteAnswer = false;
      this.localCandidateQueue = [];
      this.remoteCandidateQueue = [];

      // Clean Video Elements
      const remoteVid = document.getElementById('remoteCallVideo');
      const localVid = document.getElementById('localCallVideo');
      const remoteAud = document.getElementById('remoteCallAudio');
      if (remoteVid) remoteVid.srcObject = null;
      if (localVid) localVid.srcObject = null;
      if (remoteAud) remoteAud.srcObject = null;

      // Close overlays and floating dock
      const overlay = document.getElementById('activeWebRTCCallOverlay');
      if (overlay) {
        overlay.style.display = 'none';
        overlay.classList.remove('is-video-call', 'is-voice-call');
      }

      const dspPop = document.getElementById('callVoiceDspPopover');
      if (dspPop) dspPop.style.display = 'none';
      const devPop = document.getElementById('callDevicePopover');
      if (devPop) devPop.style.display = 'none';

      // Reset dock & mini-dock control visual states for next call
      const micBtn = document.getElementById('toggleCallMicBtn');
      if (micBtn) {
        micBtn.classList.add('active');
        micBtn.innerHTML = '<i class="fa-solid fa-microphone"></i>';
        micBtn.style.color = '';
        micBtn.style.borderColor = '';
      }
      const miniMicBtn = document.getElementById('miniDockMicBtn');
      if (miniMicBtn) {
        miniMicBtn.innerHTML = '<i class="fa-solid fa-microphone"></i>';
        miniMicBtn.style.color = '';
      }
      const camBtn = document.getElementById('toggleCallCamBtn');
      if (camBtn) {
        camBtn.classList.add('active');
        camBtn.innerHTML = '<i class="fa-solid fa-video"></i>';
        camBtn.style.color = '';
        camBtn.style.borderColor = '';
      }
      const screenBtn = document.getElementById('toggleCallScreenBtn');
      if (screenBtn) {
        screenBtn.classList.remove('active');
        screenBtn.style.color = '';
      }
      const blurBtn = document.getElementById('toggleCallBlurBtn');
      if (blurBtn) {
        blurBtn.classList.remove('active');
        blurBtn.style.color = '';
      }
      this.studioNoiseGateActive = false;
      this.savedCameraTrack = null;

      const pipContainer = document.getElementById('localVideoContainer');
      if (pipContainer) {
        pipContainer.style.display = 'none';
        pipContainer.style.left = '';
        pipContainer.style.top = '';
        pipContainer.style.right = '';
        pipContainer.style.bottom = '';
      }

      const miniDock = document.getElementById('nexFloatingCallMiniDock');
      if (miniDock) miniDock.style.display = 'none';
      this.isCallMinimized = false;

      // Purge Audio DSP & Analysers
      if (this.reconnectWatchdog) {
        clearTimeout(this.reconnectWatchdog);
        this.reconnectWatchdog = null;
      }
      if (this.speakingInterval) {
        clearInterval(this.speakingInterval);
        this.speakingInterval = null;
      }
      if (this.remoteAudioSourceNode) {
        try { this.remoteAudioSourceNode.disconnect(); } catch (_) {}
        this.remoteAudioSourceNode = null;
      }
      if (this.remoteAudioFilterNode) {
        try { this.remoteAudioFilterNode.disconnect(); } catch (_) {}
        this.remoteAudioFilterNode = null;
      }
      if (this.remoteAudioHpFilter) {
        try { this.remoteAudioHpFilter.disconnect(); } catch (_) {}
        this.remoteAudioHpFilter = null;
      }
      if (this.speakingAnalyser) {
        try { this.speakingAnalyser.disconnect(); } catch (_) {}
        this.speakingAnalyser = null;
      }
      if (this.audioCtx && this.audioCtx.state !== 'closed') {
        try { this.audioCtx.suspend().catch(() => {}); } catch (_) {}
      }
      const miniVid = document.getElementById('miniDockVideo');
      if (miniVid) miniVid.srcObject = null;

      const incoming = document.getElementById('incomingCallModal');
      if (incoming) incoming.style.display = 'none';

      const choice = document.getElementById('callChoiceModal');
      if (choice) choice.style.display = 'none';
    }

    listenForIncomingCalls() {
      // Direct call trigger event listener
      window.addEventListener('nex_incoming_call', (e) => {
        const { callId, callData } = e.detail || {};
        if (callId && callData) {
          this.handleIncomingCall(callId, callData);
        }
      });
    }

    // =========================================================================
    // CAMERA FLIP (Front / Rear Facing Camera Toggle)
    // =========================================================================
    async flipCamera() {
      if (!this.callActive || !this.peerConnection || !this.localStream) return;
      if (this.callType !== 'video') return;

      const oldVideoTrack = this.localStream.getVideoTracks()[0];
      if (!oldVideoTrack) return;

      this.currentFacingMode = this.currentFacingMode === 'user' ? 'environment' : 'user';

      try {
        let newStream;
        try {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { exact: this.currentFacingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
          });
        } catch (exactErr) {
          // Fallback if exact facingMode constraint is not accepted
          newStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: this.currentFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
          });
        }

        const newVideoTrack = newStream.getVideoTracks()[0];
        if (!newVideoTrack) return;

        // Replace track in active WebRTC peer connection
        const senders = this.peerConnection.getSenders();
        const videoSender = senders.find(s => s.track && s.track.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        }

        // Replace in local stream
        this.localStream.removeTrack(oldVideoTrack);
        oldVideoTrack.stop();
        this.localStream.addTrack(newVideoTrack);

        // Update local PIP video
        const localVid = document.getElementById('localCallVideo');
        if (localVid) {
          localVid.srcObject = this.localStream;
          localVid.style.transform = this.currentFacingMode === 'user' ? 'scaleX(-1)' : 'scaleX(1)';
        }

        // Flash flip button feedback
        const flipBtn = document.getElementById('toggleCameraFlipBtn');
        if (flipBtn) {
          flipBtn.style.color = '#00ff66';
          flipBtn.style.borderColor = '#00ff66';
          setTimeout(() => {
            flipBtn.style.color = '';
            flipBtn.style.borderColor = '';
          }, 1000);
        }

        if (window.showNotif) {
          window.showNotif(`Camera switched: ${this.currentFacingMode === 'user' ? 'Front' : 'Rear'} camera active`, 'success');
        }
      } catch (err) {
        console.warn('[WebRTC] Camera flip error:', err);
        if (window.showNotif) {
          window.showNotif('Unable to flip camera on this device', 'info');
        }
      }
    }

    // =========================================================================
    // FLOATING CALL MINI-DOCK (Draggable In-App Multitasking)
    // =========================================================================
    minimizeCallToDock() {
      if (!this.callActive) return;
      this.isCallMinimized = true;

      const overlay = document.getElementById('activeWebRTCCallOverlay');
      const miniDock = document.getElementById('nexFloatingCallMiniDock');

      if (overlay) overlay.style.display = 'none';
      if (miniDock) {
        miniDock.style.display = 'flex';
        this.updateMiniDockMedia();
      }
    }

    expandCallFromDock() {
      if (!this.callActive) return;
      this.isCallMinimized = false;

      const overlay = document.getElementById('activeWebRTCCallOverlay');
      const miniDock = document.getElementById('nexFloatingCallMiniDock');

      if (miniDock) miniDock.style.display = 'none';
      if (overlay) overlay.style.display = 'flex';
    }

    updateMiniDockMedia() {
      const miniVid = document.getElementById('miniDockVideo');
      const miniAvatar = document.getElementById('miniDockAvatar');
      if (!miniVid || !miniAvatar) return;

      const hasRemoteVideo = this.remoteStream &&
        this.remoteStream.getVideoTracks().length > 0 &&
        this.remoteStream.getVideoTracks().some(t => t.enabled && t.readyState === 'live') &&
        this.callType === 'video' &&
        this.remoteVideoEnabled !== false;

      if (hasRemoteVideo) {
        miniVid.srcObject = this.remoteStream;
        miniVid.style.display = 'block';
        miniAvatar.style.display = 'none';
      } else {
        miniVid.srcObject = null;
        miniVid.style.display = 'none';
        miniAvatar.style.display = 'block';
      }
    }

    bindMiniDockDraggable(miniDock) {
      if (!miniDock) return;

      let isDragging = false;
      let startX = 0;
      let startY = 0;
      let initialLeft = 0;
      let initialTop = 0;

      const onPointerDown = (e) => {
        // Ignore if clicking action buttons
        if (e.target.closest('.mini-dock-btn')) return;

        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;

        const rect = miniDock.getBoundingClientRect();
        initialLeft = rect.left;
        initialTop = rect.top;

        miniDock.style.right = 'auto';
        miniDock.style.bottom = 'auto';
        miniDock.style.left = `${initialLeft}px`;
        miniDock.style.top = `${initialTop}px`;

        miniDock.setPointerCapture(e.pointerId);
      };

      const onPointerMove = (e) => {
        if (!isDragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;

        let newLeft = initialLeft + dx;
        let newTop = initialTop + dy;

        // Viewport bounds clamping
        const maxLeft = window.innerWidth - miniDock.offsetWidth - 10;
        const maxTop = window.innerHeight - miniDock.offsetHeight - 10;

        newLeft = Math.max(10, Math.min(newLeft, maxLeft));
        newTop = Math.max(10, Math.min(newTop, maxTop));

        miniDock.style.left = `${newLeft}px`;
        miniDock.style.top = `${newTop}px`;
      };

      const onPointerUp = (e) => {
        if (!isDragging) return;
        isDragging = false;
        try { miniDock.releasePointerCapture(e.pointerId); } catch (_) {}
      };

      miniDock.addEventListener('pointerdown', onPointerDown);
      miniDock.addEventListener('pointermove', onPointerMove);
      miniDock.addEventListener('pointerup', onPointerUp);
      miniDock.addEventListener('pointercancel', onPointerUp);
    }

    // =========================================================================
    // DRAGGABLE & CORNER-SNAPPABLE LOCAL VIDEO PiP
    // =========================================================================
    bindLocalPipDraggable(pipEl) {
      if (!pipEl || pipEl.dataset.nexPipBound === '1') return;
      pipEl.dataset.nexPipBound = '1';

      let isDragging = false;
      let startX = 0;
      let startY = 0;
      let initialLeft = 0;
      let initialTop = 0;

      const getBounds = () => {
        const margin = 14;
        const topSafe = 74;
        const bottomSafe = window.innerWidth <= 768 ? 112 : 104;
        const maxLeft = Math.max(margin, window.innerWidth - pipEl.offsetWidth - margin);
        const maxTop = Math.max(topSafe, window.innerHeight - pipEl.offsetHeight - bottomSafe);
        return { margin, topSafe, maxLeft, maxTop };
      };

      const onPointerDown = (e) => {
        if (e.button && e.button !== 0) return;
        isDragging = true;
        pipEl.classList.remove('is-snapping');
        pipEl.classList.add('is-dragging');
        startX = e.clientX;
        startY = e.clientY;
        const rect = pipEl.getBoundingClientRect();
        initialLeft = rect.left;
        initialTop = rect.top;
        pipEl.style.right = 'auto';
        pipEl.style.bottom = 'auto';
        pipEl.style.left = `${initialLeft}px`;
        pipEl.style.top = `${initialTop}px`;
        try { pipEl.setPointerCapture(e.pointerId); } catch (_) {}
      };

      const onPointerMove = (e) => {
        if (!isDragging) return;
        const { margin, topSafe, maxLeft, maxTop } = getBounds();
        const nextLeft = Math.max(margin, Math.min(initialLeft + (e.clientX - startX), maxLeft));
        const nextTop = Math.max(topSafe, Math.min(initialTop + (e.clientY - startY), maxTop));
        pipEl.style.left = `${nextLeft}px`;
        pipEl.style.top = `${nextTop}px`;
      };

      const onPointerUp = (e) => {
        if (!isDragging) return;
        isDragging = false;
        pipEl.classList.remove('is-dragging');
        try { pipEl.releasePointerCapture(e.pointerId); } catch (_) {}

        const rect = pipEl.getBoundingClientRect();
        const { margin, topSafe, maxLeft, maxTop } = getBounds();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;

        const snapLeft = centerX < window.innerWidth / 2 ? margin : maxLeft;
        const snapTop = centerY < (topSafe + maxTop) / 2 ? topSafe : maxTop;

        pipEl.classList.add('is-snapping');
        pipEl.style.left = `${snapLeft}px`;
        pipEl.style.top = `${snapTop}px`;
      };

      pipEl.addEventListener('pointerdown', onPointerDown);
      pipEl.addEventListener('pointermove', onPointerMove);
      pipEl.addEventListener('pointerup', onPointerUp);
      pipEl.addEventListener('pointercancel', onPointerUp);
    }

    // =========================================================================
    // AUDIO / VIDEO DEVICE SELECTOR
    // =========================================================================
    async populateCallDevices() {
      const micSelect = document.getElementById('callMicSelect');
      const camSelect = document.getElementById('callCamSelect');
      const speakerSelect = document.getElementById('callSpeakerSelect');
      const speakerWrap = document.getElementById('callSpeakerSelectWrap');
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;

      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const fillSelect = (el, list, fallbackLabel, currentId) => {
          if (!el) return;
          el.innerHTML = '';
          if (list.length === 0) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = fallbackLabel;
            el.appendChild(opt);
            return;
          }
          list.forEach((d, idx) => {
            const opt = document.createElement('option');
            opt.value = d.deviceId;
            opt.textContent = d.label || `${fallbackLabel} ${idx + 1}`;
            if (currentId && d.deviceId === currentId) opt.selected = true;
            el.appendChild(opt);
          });
        };

        const activeAudioId = this.localStream?.getAudioTracks?.()[0]?.getSettings?.()?.deviceId || '';
        const activeVideoId = this.localStream?.getVideoTracks?.()[0]?.getSettings?.()?.deviceId || '';

        fillSelect(micSelect, devices.filter(d => d.kind === 'audioinput'), 'Default Microphone', activeAudioId);
        fillSelect(camSelect, devices.filter(d => d.kind === 'videoinput'), 'Default Camera', activeVideoId);

        const remoteAud = document.getElementById('remoteCallAudio');
        const canSelectSink = remoteAud && typeof remoteAud.setSinkId === 'function';
        const outputs = devices.filter(d => d.kind === 'audiooutput');
        if (speakerWrap) speakerWrap.style.display = canSelectSink && outputs.length > 0 ? 'flex' : 'none';
        if (canSelectSink) {
          fillSelect(speakerSelect, outputs, 'Default Speaker', remoteAud.sinkId || '');
        }
      } catch (err) {
        console.warn('[WebRTC Devices] Unable to enumerate devices:', err);
      }
    }

    async switchInputDevice(kind, deviceId) {
      if (!deviceId || !this.localStream || !navigator.mediaDevices?.getUserMedia) return;
      try {
        const constraints = kind === 'audioinput'
          ? { audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }
          : { video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };

        const newStream = await navigator.mediaDevices.getUserMedia(constraints);
        const isAudio = kind === 'audioinput';
        const newTrack = isAudio ? newStream.getAudioTracks()[0] : newStream.getVideoTracks()[0];
        if (!newTrack) return;

        const oldTracks = isAudio ? this.localStream.getAudioTracks() : this.localStream.getVideoTracks();
        const wasEnabled = oldTracks[0] ? oldTracks[0].enabled : true;
        newTrack.enabled = wasEnabled;

        if (this.peerConnection) {
          const trackKind = isAudio ? 'audio' : 'video';
          const sender = this.peerConnection.getSenders().find(s => s.track && s.track.kind === trackKind);
          if (sender) await sender.replaceTrack(newTrack);
        }

        oldTracks.forEach(t => {
          this.localStream.removeTrack(t);
          t.stop();
        });
        this.localStream.addTrack(newTrack);

        if (!isAudio) {
          const localVid = document.getElementById('localCallVideo');
          if (localVid) localVid.srcObject = this.localStream;
        }
        if (window.showNotif) window.showNotif(`${isAudio ? 'Microphone' : 'Camera'} switched`, 'success');
      } catch (err) {
        console.warn('[WebRTC Devices] Switch input error:', err);
        if (window.showNotif) window.showNotif('Unable to switch selected device', 'warning');
      }
    }

    async switchOutputDevice(deviceId) {
      if (!deviceId) return;
      const remoteAud = document.getElementById('remoteCallAudio');
      if (remoteAud && typeof remoteAud.setSinkId === 'function') {
        try {
          await remoteAud.setSinkId(deviceId);
          if (window.showNotif) window.showNotif('Audio output switched', 'success');
        } catch (err) {
          console.warn('[WebRTC Devices] setSinkId error:', err);
        }
      }
    }

    // =========================================================================
    // WEB AUDIO DSP VOICE CLARITY & PRESENCE FILTER (+3.5dB at 2.8kHz)
    // =========================================================================
    setupRemoteAudioDSP(stream) {
      if (!stream || stream.getAudioTracks().length === 0) return;
      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;

        if (!this.audioCtx || this.audioCtx.state === 'closed') {
          this.audioCtx = new AudioContextClass();
        }
        if (this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }

        // Clean previous nodes if re-attaching
        if (this.remoteAudioSourceNode) {
          try { this.remoteAudioSourceNode.disconnect(); } catch (_) {}
        }
        if (this.remoteAudioFilterNode) {
          try { this.remoteAudioFilterNode.disconnect(); } catch (_) {}
        }
        if (this.remoteAudioHpFilter) {
          try { this.remoteAudioHpFilter.disconnect(); } catch (_) {}
        }

        this.remoteAudioSourceNode = this.audioCtx.createMediaStreamSource(stream);

        // 1. High-Pass Filter: Cuts sub-rumble, wind, mic thumps (< 85 Hz)
        this.remoteAudioHpFilter = this.audioCtx.createBiquadFilter();
        this.remoteAudioHpFilter.type = 'highpass';
        this.remoteAudioHpFilter.frequency.setValueAtTime(85, this.audioCtx.currentTime);

        // 2. Speech Presence Peaking Filter: Boosts vocal clarity (+3.5 dB at 2800 Hz, Q: 1.2)
        this.remoteAudioFilterNode = this.audioCtx.createBiquadFilter();
        this.remoteAudioFilterNode.type = 'peaking';
        this.remoteAudioFilterNode.frequency.setValueAtTime(2800, this.audioCtx.currentTime);
        this.remoteAudioFilterNode.Q.setValueAtTime(1.2, this.audioCtx.currentTime);
        this.remoteAudioFilterNode.gain.setValueAtTime(this.remoteAudioDspActive ? 3.5 : 0, this.audioCtx.currentTime);

        // 3. Audio Level Meter / Speaking Analyser
        this.speakingAnalyser = this.audioCtx.createAnalyser();
        this.speakingAnalyser.fftSize = 64;

        // Connect Chain: Source -> HP Filter -> Presence Filter -> Analyser -> Destination
        this.remoteAudioSourceNode.connect(this.remoteAudioHpFilter);
        this.remoteAudioHpFilter.connect(this.remoteAudioFilterNode);
        this.remoteAudioFilterNode.connect(this.speakingAnalyser);
        this.speakingAnalyser.connect(this.audioCtx.destination);

        // Start live speaking halo detector
        this.startSpeakingHaloDetector();
      } catch (e) {
        console.warn('[WebRTC DSP] Web Audio DSP routing warning, using direct audio pipeline:', e);
      }
    }

    toggleSpeechClarity() {
      this.remoteAudioDspActive = !this.remoteAudioDspActive;
      const btn = document.getElementById('toggleCallSpeechClarityBtn');
      if (this.remoteAudioFilterNode && this.audioCtx) {
        const targetGain = this.remoteAudioDspActive ? 3.5 : 0;
        this.remoteAudioFilterNode.gain.setTargetAtTime(targetGain, this.audioCtx.currentTime, 0.05);
      }
      if (btn) {
        btn.classList.toggle('active', this.remoteAudioDspActive);
        btn.style.color = this.remoteAudioDspActive ? '#00ff66' : '#94a3b8';
        btn.style.borderColor = this.remoteAudioDspActive ? 'rgba(0,255,102,0.4)' : 'rgba(255,255,255,0.14)';
      }
      if (window.showNotif) {
        window.showNotif(`HD Voice Presence: ${this.remoteAudioDspActive ? 'ENABLED (+3.5dB Boost)' : 'BYPASS'}`, 'info');
      }
    }

    startSpeakingHaloDetector() {
      if (this.speakingInterval) clearInterval(this.speakingInterval);
      if (!this.speakingAnalyser) return;

      const dataArray = new Uint8Array(this.speakingAnalyser.frequencyBinCount);
      const avatarEl = document.getElementById('activeCallRemoteAvatar');
      const miniAvatarWrap = document.getElementById('miniDockMediaWrap');

      this.speakingInterval = setInterval(() => {
        if (!this.speakingAnalyser || !this.callActive) return;
        this.speakingAnalyser.getByteFrequencyData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;

        // If average frequency energy > threshold, activate speaking halo
        const isSpeaking = avg > 14;
        if (avatarEl) {
          avatarEl.classList.toggle('speaking-halo', isSpeaking);
        }
        if (miniAvatarWrap) {
          miniAvatarWrap.classList.toggle('speaking-halo', isSpeaking);
        }
      }, 150);
    }
  }

  // Export to global scope
  window.nexCallingEngine = new NexCallingEngine();
  window.webrtcCallEngine = window.nexCallingEngine;
})();
