/**
 * GroupCallButton - WebRTC group call placeholder
 * Renders a call button in the group header and provides
 * a modal showing active participants.
 * 
 * Integrates with the existing LiveKit call system in src/js/livekit-call.js
 * 
 * @module group-call-button
 */

/**
 * Create the group call button element
 * @param {Object} options
 * @param {Function} options.onAudioCall - Called when audio call is initiated
 * @param {Function} options.onVideoCall - Called when video call is initiated
 * @returns {HTMLElement}
 */
export function createGroupCallButton(options = {}) {
  const container = document.createElement('div');
  container.classList.add('nex-group-call-buttons');
  container.innerHTML = `
    <button type="button" class="nex-group-call-btn nex-group-audio-call" title="Group Audio Call" aria-label="Start audio call">
      <i class="fa-solid fa-phone"></i>
    </button>
    <button type="button" class="nex-group-call-btn nex-group-video-call" title="Group Video Call" aria-label="Start video call">
      <i class="fa-solid fa-video"></i>
    </button>
  `;

  const audioBtn = container.querySelector('.nex-group-audio-call');
  const videoBtn = container.querySelector('.nex-group-video-call');

  audioBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (options.onAudioCall) options.onAudioCall();
  });

  videoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (options.onVideoCall) options.onVideoCall();
  });

  return container;
}

/**
 * Create the group call modal showing active participants & active group stage
 * @param {Object} options
 * @param {string} options.groupName - Name of the group
 * @param {string} options.callType - 'audio' or 'video'
 * @param {Array<{uid: string, username: string, avatar: string}>} options.participants
 * @param {Function} options.onJoin - Called when user joins the call
 * @param {Function} options.onLeave - Called when user leaves the call
 * @param {Function} options.onClose - Called when modal is closed
 * @returns {HTMLElement}
 */
export function createGroupCallModal(options = {}) {
  const { groupName = 'Group', callType = 'audio', participants = [], onJoin, onLeave, onClose } = options;
  const isVideo = callType === 'video';
  const myName = (typeof window !== 'undefined' && (window.myUsername || localStorage.getItem('auth_name'))) || 'You';
  const myAvatar = (typeof window !== 'undefined' && (window.myProfilePic || window.auth?.currentUser?.photoURL)) || 'logo.jpg';

  let micEnabled = true;
  let camEnabled = isVideo;
  let isJoined = false;
  let isClosed = false;
  let stageTimerId = null;

  const modal = document.createElement('div');
  modal.classList.add('nex-group-call-modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'nexGroupCallModalTitle');

  modal.innerHTML = `
    <div class="nex-group-call-modal-backdrop"></div>
    <div class="nex-group-call-modal-content">
      <button type="button" class="nex-group-call-top-close" aria-label="Close group call dialog" title="Close">
        <i class="fa-solid fa-xmark"></i>
      </button>

      <div class="nex-group-call-modal-header">
        <div class="nex-group-call-modal-icon ${isVideo ? 'is-video' : 'is-audio'}">
          <i class="fa-solid fa-${isVideo ? 'video' : 'phone'}"></i>
        </div>
        <h3 id="nexGroupCallModalTitle">${escapeHtml(groupName)}</h3>
        <p class="nex-group-call-modal-subtitle">
          <span>${isVideo ? 'Group Video Stage' : 'Group Voice Stage'}</span>
          <span class="nex-group-call-e2ee-pill"><i class="fa-solid fa-shield-halved"></i> E2EE</span>
        </p>
        <div class="nex-group-call-status-pill" id="nexGroupCallStatusPill" style="display: none;">
          <span class="nex-group-call-live-dot"></span>
          <span id="nexGroupCallTimer">0:00</span>
        </div>
      </div>

      <!-- Lobby View (Pre-Join) -->
      <div class="nex-group-call-lobby" id="nexGroupCallLobby">
        <div class="nex-group-call-participants">
          <div class="nex-group-call-participants-head">
            <h4><i class="fa-solid fa-users"></i> Active Participants</h4>
            <span class="nex-group-call-count-badge">${participants.length}</span>
          </div>
          <div class="nex-group-call-participant-list">
            ${participants.map(p => `
              <div class="nex-group-call-participant">
                <img src="${escapeHtml(p.avatar || 'logo.jpg')}" alt="" class="nex-group-call-participant-avatar" onerror="this.src='logo.jpg'">
                <span class="nex-group-call-participant-name">${escapeHtml(p.username)}</span>
                <span class="nex-group-call-participant-status"><i class="fa-solid fa-circle"></i> In call</span>
              </div>
            `).join('')}
            ${participants.length === 0 ? `
              <div class="nex-group-call-empty">
                <i class="fa-solid fa-tower-broadcast"></i>
                <span>No one is in the stage yet. Be the first to join!</span>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="nex-group-call-lobby-toggles">
          <button type="button" class="nex-group-call-toggle-chip active" id="nexGroupLobbyMicBtn" aria-pressed="true">
            <i class="fa-solid fa-microphone"></i>
            <span>Mic On</span>
          </button>
          ${isVideo ? `
            <button type="button" class="nex-group-call-toggle-chip active" id="nexGroupLobbyCamBtn" aria-pressed="true">
              <i class="fa-solid fa-video"></i>
              <span>Camera On</span>
            </button>
          ` : ''}
        </div>

        <div class="nex-group-call-error" id="nexGroupCallError" style="display: none;"></div>

        <div class="nex-group-call-actions">
          <button type="button" class="nex-group-call-close-btn">
            <i class="fa-solid fa-xmark"></i> Cancel
          </button>
          <button type="button" class="nex-group-call-join-btn">
            <i class="fa-solid fa-${isVideo ? 'video' : 'phone'}"></i> Join ${isVideo ? 'Video' : 'Voice'} Call
          </button>
        </div>
      </div>

      <!-- Active Stage View (Post-Join) -->
      <div class="nex-group-call-stage" id="nexGroupCallStage" style="display: none;">
        <div class="nex-group-call-stage-grid" id="nexGroupCallStageGrid">
          <div class="nex-group-call-stage-tile is-self">
            <div class="nex-group-call-stage-avatar-wrap">
              <img src="${escapeHtml(myAvatar)}" alt="" class="nex-group-call-stage-avatar" onerror="this.src='logo.jpg'">
              <span class="nex-group-call-stage-pulse"></span>
            </div>
            <span class="nex-group-call-stage-name">${escapeHtml(myName)} (You)</span>
            <span class="nex-group-call-stage-badge" id="nexGroupSelfMicBadge">
              <i class="fa-solid fa-microphone"></i> Live
            </span>
          </div>
          ${participants.map(p => `
            <div class="nex-group-call-stage-tile">
              <div class="nex-group-call-stage-avatar-wrap">
                <img src="${escapeHtml(p.avatar || 'logo.jpg')}" alt="" class="nex-group-call-stage-avatar" onerror="this.src='logo.jpg'">
              </div>
              <span class="nex-group-call-stage-name">${escapeHtml(p.username)}</span>
              <span class="nex-group-call-stage-badge"><i class="fa-solid fa-volume-high"></i> Connected</span>
            </div>
          `).join('')}
        </div>

        <div class="nex-group-call-stage-controls">
          <button type="button" class="nex-group-stage-ctrl-btn active" id="nexGroupStageMicBtn" title="Mute/Unmute Mic" aria-label="Toggle microphone">
            <i class="fa-solid fa-microphone"></i>
          </button>
          ${isVideo ? `
            <button type="button" class="nex-group-stage-ctrl-btn active" id="nexGroupStageCamBtn" title="Toggle Camera" aria-label="Toggle camera">
              <i class="fa-solid fa-video"></i>
            </button>
          ` : ''}
          <button type="button" class="nex-group-stage-ctrl-btn leave-btn" id="nexGroupStageLeaveBtn" title="Leave Group Call" aria-label="Leave call">
            <i class="fa-solid fa-phone-slash"></i>
            <span>Leave</span>
          </button>
        </div>
      </div>
    </div>
  `;

  // Event handlers
  const backdrop = modal.querySelector('.nex-group-call-modal-backdrop');
  const topCloseBtn = modal.querySelector('.nex-group-call-top-close');
  const closeBtn = modal.querySelector('.nex-group-call-close-btn');
  const joinBtn = modal.querySelector('.nex-group-call-join-btn');
  const lobbyEl = modal.querySelector('#nexGroupCallLobby');
  const stageEl = modal.querySelector('#nexGroupCallStage');
  const statusPill = modal.querySelector('#nexGroupCallStatusPill');
  const timerEl = modal.querySelector('#nexGroupCallTimer');
  const errorEl = modal.querySelector('#nexGroupCallError');
  const lobbyMicBtn = modal.querySelector('#nexGroupLobbyMicBtn');
  const lobbyCamBtn = modal.querySelector('#nexGroupLobbyCamBtn');
  const stageMicBtn = modal.querySelector('#nexGroupStageMicBtn');
  const stageCamBtn = modal.querySelector('#nexGroupStageCamBtn');
  const stageLeaveBtn = modal.querySelector('#nexGroupStageLeaveBtn');
  const selfMicBadge = modal.querySelector('#nexGroupSelfMicBadge');

  const syncMicUi = () => {
    if (lobbyMicBtn) {
      lobbyMicBtn.classList.toggle('active', micEnabled);
      lobbyMicBtn.setAttribute('aria-pressed', String(micEnabled));
      lobbyMicBtn.innerHTML = micEnabled
        ? '<i class="fa-solid fa-microphone"></i><span>Mic On</span>'
        : '<i class="fa-solid fa-microphone-slash"></i><span>Mic Muted</span>';
    }
    if (stageMicBtn) {
      stageMicBtn.classList.toggle('active', micEnabled);
      stageMicBtn.classList.toggle('is-muted', !micEnabled);
      stageMicBtn.innerHTML = micEnabled
        ? '<i class="fa-solid fa-microphone"></i>'
        : '<i class="fa-solid fa-microphone-slash"></i>';
    }
    if (selfMicBadge) {
      selfMicBadge.classList.toggle('is-muted', !micEnabled);
      selfMicBadge.innerHTML = micEnabled
        ? '<i class="fa-solid fa-microphone"></i> Live'
        : '<i class="fa-solid fa-microphone-slash"></i> Muted';
    }
  };

  const syncCamUi = () => {
    if (lobbyCamBtn) {
      lobbyCamBtn.classList.toggle('active', camEnabled);
      lobbyCamBtn.setAttribute('aria-pressed', String(camEnabled));
      lobbyCamBtn.innerHTML = camEnabled
        ? '<i class="fa-solid fa-video"></i><span>Camera On</span>'
        : '<i class="fa-solid fa-video-slash"></i><span>Camera Off</span>';
    }
    if (stageCamBtn) {
      stageCamBtn.classList.toggle('active', camEnabled);
      stageCamBtn.classList.toggle('is-muted', !camEnabled);
      stageCamBtn.innerHTML = camEnabled
        ? '<i class="fa-solid fa-video"></i>'
        : '<i class="fa-solid fa-video-slash"></i>';
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  const close = () => {
    if (isClosed) return;
    isClosed = true;
    document.removeEventListener('keydown', onKeyDown);
    if (stageTimerId) {
      clearInterval(stageTimerId);
      stageTimerId = null;
    }
    if (isJoined && typeof onLeave === 'function') {
      try { onLeave(); } catch (_) {}
    }
    modal.classList.add('closing');
    modal.classList.remove('open');
    setTimeout(() => {
      modal.remove();
      if (onClose) onClose();
    }, 260);
  };

  backdrop.addEventListener('click', close);
  if (topCloseBtn) topCloseBtn.addEventListener('click', close);
  if (closeBtn) closeBtn.addEventListener('click', close);
  if (stageLeaveBtn) stageLeaveBtn.addEventListener('click', close);

  if (lobbyMicBtn) {
    lobbyMicBtn.addEventListener('click', () => {
      micEnabled = !micEnabled;
      syncMicUi();
    });
  }
  if (lobbyCamBtn) {
    lobbyCamBtn.addEventListener('click', () => {
      camEnabled = !camEnabled;
      syncCamUi();
    });
  }

  if (stageMicBtn) {
    stageMicBtn.addEventListener('click', async () => {
      micEnabled = !micEnabled;
      syncMicUi();
      try {
        const lk = await import('../../../js/livekit-call.js');
        if (typeof lk.toggleMic === 'function') await lk.toggleMic(micEnabled);
      } catch (_) {}
    });
  }

  if (stageCamBtn) {
    stageCamBtn.addEventListener('click', async () => {
      camEnabled = !camEnabled;
      syncCamUi();
      try {
        const lk = await import('../../../js/livekit-call.js');
        if (typeof lk.toggleCamera === 'function') await lk.toggleCamera(camEnabled);
      } catch (_) {}
    });
  }

  joinBtn.addEventListener('click', async () => {
    if (errorEl) errorEl.style.display = 'none';
    joinBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Connecting...';
    joinBtn.disabled = true;

    try {
      if (onJoin) {
        await onJoin(callType);
      }
      if (isClosed) return;
      isJoined = true;
      if (lobbyEl) lobbyEl.style.display = 'none';
      if (stageEl) stageEl.style.display = 'flex';
      if (statusPill) statusPill.style.display = 'inline-flex';

      const joinedAt = Date.now();
      stageTimerId = setInterval(() => {
        const sec = Math.floor((Date.now() - joinedAt) / 1000);
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        if (timerEl) timerEl.textContent = `${m}:${s < 10 ? '0' : ''}${s}`;
      }, 1000);

      // Apply pre-join mic/camera choices if LiveKit connected
      try {
        const lk = await import('../../../js/livekit-call.js');
        if (!micEnabled && typeof lk.toggleMic === 'function') await lk.toggleMic(false);
        if (isVideo && !camEnabled && typeof lk.toggleCamera === 'function') await lk.toggleCamera(false);
      } catch (_) {}
    } catch (err) {
      if (isClosed) return;
      joinBtn.disabled = false;
      joinBtn.innerHTML = `<i class="fa-solid fa-${isVideo ? 'video' : 'phone'}"></i> Retry Join`;
      if (errorEl) {
        errorEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> <span>${escapeHtml(err?.message || 'Unable to join group call right now.')}</span>`;
        errorEl.style.display = 'flex';
      }
    }
  });

  return modal;
}

/**
 * Show the group call modal
 * @param {Object} options - Same as createGroupCallModal
 */
export function showGroupCallModal(options = {}) {
  document.querySelector('.nex-group-call-modal')?.remove();

  const modal = createGroupCallModal(options);
  document.body.appendChild(modal);

  requestAnimationFrame(() => {
    modal.classList.add('open');
  });

  return modal;
}

/**
 * Escape HTML
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
