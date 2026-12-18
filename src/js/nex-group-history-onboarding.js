(function (global) {
  'use strict';

  var MODAL_ID = 'nexGroupHistorySyncModal';
  var OPTIONS = [
    {
      value: '500',
      title: 'Last 500 messages',
      badge: 'FAST',
      desc: 'Immediate overview of recent discussions with minimal device storage.'
    },
    {
      value: '1000',
      title: 'Last 1,000 messages',
      badge: 'RECOMMENDED',
      desc: 'Ideal balance of recent project decisions, shared files, and sync speed.'
    },
    {
      value: '10000',
      title: 'Last 10,000 messages',
      badge: 'EXTENDED',
      desc: 'Deep conversation timeline and searchable team archive.'
    },
    {
      value: 'all',
      title: 'Complete group history',
      badge: 'FULL ARCHIVE',
      desc: 'Restore every available message from the group\'s inception.'
    }
  ];

  var _activeCtx = null;
  var _selectedValue = '1000';

  function ensureModalEl() {
    var existing = document.getElementById(MODAL_ID);
    if (existing) return existing;

    var el = document.createElement('div');
    el.id = MODAL_ID;
    el.className = 'nex-ghs-backdrop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Restore Group Message History');

    el.innerHTML =
      '<div class="nex-ghs-card">' +
        '<div class="nex-ghs-head">' +
          '<div class="nex-ghs-head-left">' +
            '<span class="nex-ghs-icon"><i class="fa-solid fa-clock-rotate-left"></i></span>' +
            '<div>' +
              '<h3 class="nex-ghs-title">Sync Group Message History</h3>' +
              '<p id="nexGhsSubtitle" class="nex-ghs-subtitle"></p>' +
            '</div>' +
          '</div>' +
          '<button type="button" id="nexGhsCloseBtn" class="nex-ghs-close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>' +
        '</div>' +
        '<div id="nexGhsOptions" class="nex-ghs-options"></div>' +
        '<div id="nexGhsProgress" class="nex-ghs-progress">' +
          '<span id="nexGhsProgressText"><i class="fa-solid fa-spinner fa-spin"></i> Synchronizing encrypted history...</span>' +
        '</div>' +
        '<div class="nex-ghs-actions">' +
          '<button type="button" id="nexGhsFreshBtn" class="nex-ghs-fresh-btn">Start fresh</button>' +
          '<button type="button" id="nexGhsConfirmBtn" class="nex-ghs-confirm-btn">Sync & Open Chat</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(el);

    el.querySelector('#nexGhsCloseBtn').addEventListener('click', function () {
      runSync('0');
    });
    el.querySelector('#nexGhsFreshBtn').addEventListener('click', function () {
      runSync('0');
    });
    el.querySelector('#nexGhsConfirmBtn').addEventListener('click', function () {
      runSync(_selectedValue);
    });

    return el;
  }

  function renderOptions() {
    var box = document.getElementById('nexGhsOptions');
    if (!box) return;
    box.innerHTML = '';
    OPTIONS.forEach(function (opt) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nex-ghs-opt' + (_selectedValue === opt.value ? ' is-selected' : '');
      btn.setAttribute('data-history-val', opt.value);
      btn.innerHTML =
        '<div>' +
          '<div class="nex-ghs-opt-title">' +
            '<span>' + opt.title + '</span>' +
            '<span class="nex-ghs-badge">' + opt.badge + '</span>' +
          '</div>' +
          '<div class="nex-ghs-opt-desc">' + opt.desc + '</div>' +
        '</div>' +
        '<span class="nex-ghs-radio"></span>';
      btn.addEventListener('click', function () {
        _selectedValue = opt.value;
        renderOptions();
      });
      box.appendChild(btn);
    });
  }

  function runSync(choice) {
    var ctx = _activeCtx;
    if (!ctx || !ctx.groupId) {
      closeModal();
      return;
    }
    var confirmBtn = document.getElementById('nexGhsConfirmBtn');
    var freshBtn = document.getElementById('nexGhsFreshBtn');
    var prog = document.getElementById('nexGhsProgress');
    var progTxt = document.getElementById('nexGhsProgressText');

    if (confirmBtn) confirmBtn.disabled = true;
    if (freshBtn) freshBtn.disabled = true;
    if (prog && String(choice) !== '0') prog.style.display = 'flex';

    var syncFn = typeof global.syncGroupHistoryDepth === 'function'
      ? global.syncGroupHistoryDepth
      : function (gid, ch) {
          try { localStorage.setItem('nex_group_history_pref_' + gid, String(ch)); } catch (_) {}
          return Promise.resolve({ count: 0, choice: ch });
        };

    syncFn(ctx.groupId, choice, function (info) {
      if (progTxt && info && !info.done) {
        progTxt.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Synchronizing ' + info.fetched + ' messages to local cache...';
      }
    }).then(function (res) {
      closeModal();
      if (typeof global.showNotif === 'function') {
        var msg = String(choice) === '0'
          ? 'Group ready — starting fresh from new messages.'
          : ('Synced ' + (res && res.count ? res.count : 0) + ' historical group messages for offline access.');
        global.showNotif(msg, 'success', 3000);
      }
      if (typeof ctx.onComplete === 'function') ctx.onComplete(res);
    }).catch(function () {
      closeModal();
      if (typeof ctx.onComplete === 'function') ctx.onComplete({ count: 0, choice: choice });
    }).finally(function () {
      if (confirmBtn) confirmBtn.disabled = false;
      if (freshBtn) freshBtn.disabled = false;
      if (prog) prog.style.display = 'none';
    });
  }

  function openModal(opts) {
    var cfg = opts || {};
    if (!cfg.groupId) return;
    _activeCtx = cfg;
    _selectedValue = cfg.defaultChoice || '1000';
    var el = ensureModalEl();
    var sub = el.querySelector('#nexGhsSubtitle');
    if (sub) {
      var gName = cfg.groupName ? ('"' + cfg.groupName + '"') : 'this group';
      sub.textContent =
        'Welcome to ' + gName + '. Select how much prior conversation history you would like automatically synchronized to your device—no manual admin export required.';
    }
    renderOptions();
    el.hidden = false;
    el.removeAttribute('hidden');
    el.inert = false;
    el.removeAttribute('data-nex-modal-closed');
    el.setAttribute('aria-hidden', 'false');
    el.style.display = 'flex';
    el.classList.add('is-open', 'open');
  }

  function closeModal() {
    var el = document.getElementById(MODAL_ID);
    if (el) {
      el.classList.remove('is-open', 'open');
      el.style.display = 'none';
      el.setAttribute('aria-hidden', 'true');
    }
    _activeCtx = null;
  }

  global.openGroupHistorySyncModal = openModal;
  global.closeGroupHistorySyncModal = closeModal;
})(typeof window !== 'undefined' ? window : globalThis);
