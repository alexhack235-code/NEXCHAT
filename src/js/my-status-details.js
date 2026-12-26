(function (global) {
  'use strict';

  var OVERLAY_ID = 'nexMyStatusDetailsOverlay';
  var REACTION_META = {
    heart: { icon: 'fa-solid fa-heart', color: '#00e676', label: 'Liked' },
    like: { icon: 'fa-solid fa-heart', color: '#00e676', label: 'Liked' },
    fire: { icon: 'fa-solid fa-fire', color: '#f97316', label: 'Fire' },
    laugh: { icon: 'fa-solid fa-face-laugh-squint', color: '#facc15', label: 'Laugh' },
    wow: { icon: 'fa-solid fa-face-surprise', color: '#38bdf8', label: 'Wow' },
    sad: { icon: 'fa-solid fa-face-sad-tear', color: '#a78bfa', label: 'Sad' }
  };

  var _state = {
    slides: [],
    selectedIdx: 0,
    glow: (function () {
      try {
        var saved = localStorage.getItem('nex_theme_glow');
        if (saved === 'off' || saved === 'low' || saved === 'high') return saved;
      } catch (_) {}
      return 'low';
    })(),
    menuOpen: false,
    viewersBySlideId: {},
    isMorphing: false,
    pendingViewerRender: false,
    fetchGen: 0
  };

  function safeStr(v, fallback) {
    return typeof v === 'string' && v.trim() ? v.trim() : (fallback || '');
  }

  function safeAvatarUrl(raw) {
    var s = safeStr(raw, '');
    if (/^(https?:|blob:|data:image\/|\/(?!\/)|[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp|svg|gif))/i.test(s)) {
      return s;
    }
    return 'logo.jpg';
  }

  function formatPrivacyLabel(mode) {
    switch (String(mode || 'contacts')) {
      case 'contacts_except':
      case 'except':
        return 'My contacts except';
      case 'only_share':
      case 'selected':
        return 'Only share with';
      case 'public':
      case 'everyone':
        return 'Everyone';
      default:
        return 'My contacts';
    }
  }

  function formatViewedTime(ts) {
    if (!ts) return 'Viewed recently';
    var ms = typeof ts === 'number' ? ts : (ts && ts.toMillis ? ts.toMillis() : Date.parse(ts));
    if (!Number.isFinite(ms)) return 'Viewed recently';
    var diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return diffMin + 'm ago';
    var diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return diffHr + 'h ago';
    return 'Yesterday';
  }

  function getExpiryStats(slide) {
    var now = Date.now();
    var createdMs = Number(slide.timestamp || slide.createdAtMs || now);
    var expiresMs = Number(slide.expiresAtMs || (createdMs + 86400000));
    var totalMs = Math.max(60000, expiresMs - createdMs);
    var remMs = Math.max(0, expiresMs - now);
    var pct = Math.max(0, Math.min(1, remMs / totalMs));
    var remHours = Math.ceil(remMs / 3600000);
    var remMins = Math.ceil(remMs / 60000);
    var label = remMs <= 0 ? '0m' : (remHours >= 1 ? (remHours + 'h') : (remMins + 'm'));
    return { expired: remMs <= 0, pct: pct, label: label };
  }

  function applyGlowSetting(mode) {
    _state.glow = mode;
    try {
      localStorage.setItem('nex_theme_glow', mode);
      document.documentElement.dataset.nexGlow = mode;
    } catch (_) {}
    var overlay = document.getElementById(OVERLAY_ID);
    if (overlay) {
      overlay.setAttribute('data-glow', mode);
      var lbl = overlay.querySelector('#nexMsdGlowValue');
      if (lbl) lbl.textContent = mode.charAt(0).toUpperCase() + mode.slice(1);
    }
  }

  function resolveViewerContext(slide, fallbackIdx) {
    var stories = Array.isArray(global.activeStoriesList)
      ? global.activeStoriesList
      : (typeof global.getActiveStoriesList === 'function' ? global.getActiveStoriesList() : []);
    var uid = (typeof global.getEffectiveMyStatusUid === 'function' ? global.getEffectiveMyStatusUid() : '') ||
      global.myUID || localStorage.getItem('auth_uid') || localStorage.getItem('myUID') || '';
    var myIdx = stories.findIndex(function (g) {
      return g && (g.isOwn || (uid && g.userId === uid));
    });
    var myGrp = myIdx !== -1 ? stories[myIdx] : null;
    var targetSlideIdx = fallbackIdx;
    if (myGrp && Array.isArray(myGrp.slides) && slide && slide.id) {
      var foundSlideIdx = myGrp.slides.findIndex(function (s) { return s && s.id === slide.id; });
      if (foundSlideIdx !== -1) targetSlideIdx = foundSlideIdx;
    }
    return { myIdx: myIdx, targetSlideIdx: targetSlideIdx };
  }

  function centerCarouselSlot(carousel, slotEl) {
    if (!carousel || !slotEl) return;
    var targetLeft = slotEl.offsetLeft - Math.max(0, (carousel.clientWidth - slotEl.offsetWidth) / 2);
    var maxScroll = Math.max(0, carousel.scrollWidth - carousel.clientWidth);
    var clamped = Math.max(0, Math.min(maxScroll, targetLeft));
    var prevBehavior = carousel.style.scrollBehavior;
    carousel.style.scrollBehavior = 'auto';
    carousel.scrollLeft = clamped;
    carousel.style.scrollBehavior = prevBehavior;
  }

  function clearMorphClasses(el) {
    if (!el) return;
    el.classList.remove('is-morph-underlay');
    var hiddenCards = el.querySelectorAll('.nex-msd-card.is-morph-target-hidden');
    for (var i = 0; i < hiddenCards.length; i++) {
      hiddenCards[i].classList.remove('is-morph-target-hidden');
    }
  }

  function showOverlayElement(el, asUnderlay) {
    if (!el) return;
    el.hidden = false;
    el.removeAttribute('hidden');
    el.inert = false;
    el.removeAttribute('inert');
    el.removeAttribute('data-nex-modal-closed');
    el.setAttribute('aria-hidden', 'false');
    el.style.display = 'flex';
    el.style.opacity = '';
    el.style.pointerEvents = '';
    el.classList.add('is-open', 'open');
    if (asUnderlay) {
      el.classList.add('is-morph-underlay');
    } else {
      el.classList.remove('is-morph-underlay');
    }
  }

  function enterReverseUnderlay(targetCardEl) {
    var el = ensureOverlayEl();
    clearMorphClasses(el);
    _state.isMorphing = true;
    el.setAttribute('data-nex-morphing', 'true');
    showOverlayElement(el, true);
    if (targetCardEl) {
      targetCardEl.classList.add('is-morph-target-hidden');
    }
    return el;
  }

  function wireCardReverseGesture(card, slide, index, onSelect) {
    var gesture = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      startTime: 0,
      mode: 'idle',
      suppressClickUntil: 0,
      captured: false
    };

    function releaseCapture() {
      if (gesture.captured && gesture.pointerId !== null) {
        try {
          if (!card.hasPointerCapture || card.hasPointerCapture(gesture.pointerId)) {
            card.releasePointerCapture(gesture.pointerId);
          }
        } catch (_) {}
      }
      gesture.captured = false;
    }

    function resetGesture() {
      releaseCapture();
      gesture.active = false;
      gesture.pointerId = null;
      gesture.mode = 'idle';
    }

    function cleanupInterruptedDrag() {
      if (gesture.mode === 'vertical') {
        gesture.mode = 'done';
        gesture.active = false;
        gesture.suppressClickUntil = Date.now() + 400;
        releaseCapture();
        gesture.pointerId = null;
        var host = global.NexStatusViewerMorphHost;
        if (host && typeof host.snapReverseMorphToDetails === 'function') {
          host.snapReverseMorphToDetails();
        } else {
          settleMorphToDetails();
        }
        return;
      }
      resetGesture();
    }

    card.addEventListener('pointerdown', function (e) {
      if (e.button && e.button !== 0) return;
      gesture.active = true;
      gesture.pointerId = e.pointerId;
      gesture.startX = e.clientX;
      gesture.startY = e.clientY;
      gesture.startTime = Date.now();
      gesture.mode = 'pending';
      gesture.captured = false;
    });

    card.addEventListener('pointermove', function (e) {
      if (!gesture.active || e.pointerId !== gesture.pointerId) return;
      var dx = e.clientX - gesture.startX;
      var dy = e.clientY - gesture.startY;

      if (gesture.mode === 'pending') {
        if (Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
          gesture.mode = 'horizontal';
          gesture.active = false;
          gesture.suppressClickUntil = Date.now() + 300;
          return;
        }
        if (dy > 10 && Math.abs(dy) > Math.abs(dx)) {
          var host = global.NexStatusViewerMorphHost;
          if (!host || typeof host.startReverseMorphFromDetails !== 'function') {
            gesture.active = false;
            gesture.mode = 'idle';
            return;
          }
          gesture.mode = 'vertical';
          gesture.suppressClickUntil = Date.now() + 450;
          try {
            card.setPointerCapture(e.pointerId);
            gesture.captured = true;
          } catch (_) {}
          var cardRect = card.getBoundingClientRect();
          var targetSlideIdx = resolveViewerContext(slide, index).targetSlideIdx;
          enterReverseUnderlay(card);
          var started = host.startReverseMorphFromDetails(targetSlideIdx, cardRect);
          if (started === false) {
            gesture.mode = 'done';
            resetGesture();
            settleMorphToDetails();
            return;
          }
        }
      }

      if (gesture.mode === 'vertical') {
        var dragDy = Math.max(0, dy);
        var progress = Math.max(0, Math.min(1, dragDy / 220));
        if (global.NexStatusViewerMorphHost && typeof global.NexStatusViewerMorphHost.updateReverseMorph === 'function') {
          global.NexStatusViewerMorphHost.updateReverseMorph(progress, dragDy);
        }
      }
    });

    card.addEventListener('pointerup', function (e) {
      if (e.pointerId !== gesture.pointerId) return;
      if (gesture.mode === 'vertical') {
        gesture.mode = 'done';
        gesture.active = false;
        gesture.suppressClickUntil = Date.now() + 400;
        releaseCapture();
        gesture.pointerId = null;
        var finalDy = Math.max(0, (typeof e.clientY === 'number' ? e.clientY : gesture.startY) - gesture.startY);
        var velocityY = finalDy / Math.max(1, Date.now() - gesture.startTime);
        var shouldExpand = finalDy > 85 || (finalDy > 32 && velocityY > 0.45);
        var host = global.NexStatusViewerMorphHost;
        if (shouldExpand) {
          if (host && typeof host.finishReverseMorphToViewer === 'function') {
            host.finishReverseMorphToViewer();
          } else {
            cancelMorphBackToViewer({ resumeViewer: true });
          }
        } else {
          if (host && typeof host.snapReverseMorphToDetails === 'function') {
            host.snapReverseMorphToDetails();
          } else {
            settleMorphToDetails();
          }
        }
        return;
      }
      resetGesture();
    });

    card.addEventListener('pointercancel', cleanupInterruptedDrag);
    card.addEventListener('lostpointercapture', cleanupInterruptedDrag);

    card.addEventListener('click', function (e) {
      if (Date.now() < gesture.suppressClickUntil || gesture.mode === 'vertical') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      var targetSlideIdx = resolveViewerContext(slide, index).targetSlideIdx;
      var cardRect = card.getBoundingClientRect();
      var host = global.NexStatusViewerMorphHost;
      if (host && typeof host.expandFromDetailsCard === 'function') {
        enterReverseUnderlay(card);
        var expanded = host.expandFromDetailsCard(targetSlideIdx, cardRect);
        if (expanded !== false) return;
        settleMorphToDetails();
      }
      if (typeof onSelect === 'function') onSelect(index);
    });
  }

  // Reusable Component 1: StatusCard (110x180px, 16px radius)
  function createStatusCard(slide, index, isSelected, onSelect) {
    var slot = document.createElement('div');
    slot.className = 'nex-msd-card-slot' + (isSelected ? ' is-selected' : '');
    slot.setAttribute('data-slide-index', String(index));
    if (slide && slide.id) slot.setAttribute('data-slide-id', String(slide.id));

    var exp = getExpiryStats(slide);
    var card = document.createElement('button');
    card.type = 'button';
    card.className = 'nex-msd-card' + (isSelected ? ' is-selected' : '') + (exp.expired ? ' is-expired' : '');
    card.setAttribute('data-slide-index', String(index));
    if (slide && slide.id) card.setAttribute('data-slide-id', String(slide.id));
    card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    card.title = slide.caption || slide.content || 'Status update';

    var mediaUrl = safeStr(slide.mediaUrl || slide.imageUrl, '');
    var mediaTypeStr = String(slide.mediaType || '').toLowerCase();
    var isVideoSlide = mediaTypeStr === 'video' || mediaTypeStr.indexOf('video/') === 0;
    var isAudioSlide = mediaTypeStr === 'audio' || mediaTypeStr.indexOf('audio/') === 0;
    var isCodeSlide = mediaTypeStr === 'code';
    if (mediaUrl && isVideoSlide) {
      var vid = document.createElement('video');
      vid.className = 'nex-msd-card-media';
      vid.src = mediaUrl;
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'metadata';
      card.appendChild(vid);
    } else if (
      mediaUrl &&
      !isAudioSlide &&
      !isCodeSlide &&
      (mediaTypeStr === 'image' || mediaTypeStr.indexOf('image/') === 0 || /^data:image\/|^https?:\/\//i.test(mediaUrl))
    ) {
      var img = document.createElement('img');
      img.className = 'nex-msd-card-media';
      img.loading = 'eager';
      img.decoding = 'sync';
      img.src = mediaUrl;
      img.alt = 'Status';
      img.onerror = function () { img.style.display = 'none'; };
      card.appendChild(img);
    } else {
      var textBg = document.createElement('div');
      textBg.className = 'nex-msd-card-text-bg';
      textBg.style.background = slide.gradient || 'linear-gradient(135deg, #0d2137 0%, #113a2d 100%)';
      var fallbackLabel = isAudioSlide ? 'Voice status' : (isCodeSlide ? 'Code status' : 'Text status');
      textBg.textContent = (slide.content || slide.caption || fallbackLabel).slice(0, 60);
      card.appendChild(textBg);
    }

    var scrim = document.createElement('div');
    scrim.className = 'nex-msd-card-scrim';
    card.appendChild(scrim);

    // Twist 4: 15TB Cloud Storage backup indicator
    var isCloudBacked = Boolean(slide.id && !String(slide.id).startsWith('local_'));
    if (isCloudBacked) {
      var cloud = document.createElement('span');
      cloud.className = 'nex-msd-cloud-badge';
      cloud.title = 'Backed up to NEXCHAT 15TB Cloud Layer';
      cloud.innerHTML = '<i class="fa-solid fa-cloud"></i>';
      card.appendChild(cloud);
    }

    // Twist 3: 24h Expiry Timer SVG Ring
    var r = 9;
    var c = 2 * Math.PI * r;
    var offset = c * (1 - exp.pct);
    var ringColor = exp.expired ? '#9aa0a6' : '#00e676';
    var ringWrap = document.createElement('span');
    ringWrap.className = 'nex-msd-expiry-ring';
    ringWrap.title = exp.expired ? 'Expired' : ('Expires in ' + exp.label);
    ringWrap.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="' + r + '" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="2"></circle>' +
        '<circle cx="12" cy="12" r="' + r + '" fill="none" stroke="' + ringColor + '" stroke-width="2" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '" stroke-linecap="round"></circle>' +
      '</svg>' +
      '<span class="nex-msd-expiry-label">' + exp.label + '</span>';
    card.appendChild(ringWrap);

    var bottom = document.createElement('div');
    bottom.className = 'nex-msd-card-bottom';
    var viewersForSlide = getMergedViewers(slide);
    var vCount = Math.max(Number(slide.viewCount || slide.views || 0), viewersForSlide.length);
    var viewsEl = document.createElement('span');
    viewsEl.className = 'nex-msd-views-pill';
    viewsEl.innerHTML = '<i class="fa-solid fa-eye"></i><span>' + vCount + '</span>';
    bottom.appendChild(viewsEl);

    var topReact = resolveCardReaction(slide, viewersForSlide);
    if (topReact) {
      var meta = REACTION_META[topReact] || REACTION_META.heart;
      var reactBadge = document.createElement('span');
      reactBadge.className = 'nex-msd-card-react';
      reactBadge.innerHTML = '<i class="' + meta.icon + '" style="color:' + meta.color + ';"></i>';
      bottom.appendChild(reactBadge);
    }
    card.appendChild(bottom);

    wireCardReverseGesture(card, slide, index, onSelect);

    var pointer = document.createElement('div');
    pointer.className = 'nex-msd-card-pointer';
    slot.appendChild(card);
    slot.appendChild(pointer);
    return slot;
  }

  function createAddStatusCard(avatarUrl, onAdd) {
    var slot = document.createElement('div');
    slot.className = 'nex-msd-card-slot';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nex-msd-add-card';
    btn.innerHTML =
      '<div class="nex-msd-add-avatar-wrap">' +
        '<img src="' + safeAvatarUrl(avatarUrl) + '" alt="Me" class="nex-msd-add-avatar">' +
        '<span class="nex-msd-add-plus"><i class="fa-solid fa-plus"></i></span>' +
      '</div>' +
      '<span class="nex-msd-add-label">Add status</span>';
    btn.addEventListener('click', function () {
      closeModal({ resumeViewer: false });
      closeUnderlyingViewer();
      if (typeof onAdd === 'function') onAdd();
    });
    slot.appendChild(btn);
    return slot;
  }

  // Reusable Component 2: PrivacyPill
  function createPrivacyPill(privacyLabel, callbacks) {
    var row = document.createElement('div');
    row.className = 'nex-msd-privacy-row';

    var labelText = privacyLabel || 'My contacts';
    var iconClass = 'fa-solid fa-user-group';
    if (labelText === 'My contacts except') iconClass = 'fa-solid fa-user-xmark';
    else if (labelText === 'Only share with') iconClass = 'fa-solid fa-user-check';
    else if (labelText === 'Everyone') iconClass = 'fa-solid fa-earth-americas';

    var pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'nex-msd-privacy-pill';
    pill.innerHTML = '<i class="' + iconClass + '"></i><span></span>';
    pill.querySelector('span').textContent = labelText;
    pill.addEventListener('click', function () {
      if (callbacks && typeof callbacks.onPrivacy === 'function') callbacks.onPrivacy();
    });

    var menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'nex-msd-menu-btn';
    menuBtn.title = 'Status options';
    menuBtn.setAttribute('aria-label', 'Status options');
    menuBtn.innerHTML = '<i class="fa-solid fa-ellipsis-vertical"></i>';

    var dropdown = document.createElement('div');
    dropdown.className = 'nex-msd-menu-dropdown';
    dropdown.innerHTML =
      '<button type="button" class="nex-msd-menu-item" data-act="privacy"><i class="fa-solid fa-user-shield"></i><span>Status privacy</span></button>' +
      '<button type="button" class="nex-msd-menu-item" data-act="forward"><i class="fa-solid fa-share"></i><span>Forward</span></button>' +
      '<button type="button" class="nex-msd-menu-item" data-act="share"><i class="fa-solid fa-arrow-up-from-bracket"></i><span>Share</span></button>' +
      '<button type="button" class="nex-msd-menu-item is-danger" data-act="delete"><i class="fa-solid fa-trash-can"></i><span>Delete</span></button>';

    menuBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      _state.menuOpen = !dropdown.classList.contains('is-open');
      dropdown.classList.toggle('is-open', _state.menuOpen);
    });

    dropdown.querySelectorAll('.nex-msd-menu-item').forEach(function (item) {
      item.addEventListener('click', function (e) {
        e.stopPropagation();
        dropdown.classList.remove('is-open');
        _state.menuOpen = false;
        var act = item.getAttribute('data-act');
        if (callbacks && typeof callbacks[act] === 'function') {
          callbacks[act]();
        }
      });
    });

    row.appendChild(pill);
    row.appendChild(menuBtn);
    row.appendChild(dropdown);
    return row;
  }

  // Reusable Component 3: ViewerRow
  function createViewerRow(viewer, slide, onReply) {
    var row = document.createElement('div');
    row.className = 'nex-msd-viewer-row';

    var left = document.createElement('div');
    left.className = 'nex-msd-viewer-left';

    var avWrap = document.createElement('div');
    avWrap.className = 'nex-msd-viewer-avatar-wrap';
    var av = document.createElement('img');
    av.className = 'nex-msd-viewer-avatar';
    av.loading = 'eager';
    av.decoding = 'sync';
    av.src = safeAvatarUrl(viewer.avatarUrl || viewer.profilePic);
    av.alt = safeStr(viewer.username || viewer.name, 'Viewer');
    av.onerror = function () {
      av.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='32' fill='%2323282e'/%3E%3Ccircle cx='32' cy='24' r='11' fill='%239aa0a6'/%3E%3Cpath d='M16 52c0-8.837 7.163-16 16-16s16 7.163 16 16z' fill='%239aa0a6'/%3E%3C/svg%3E";
    };
    avWrap.appendChild(av);

    var rKey = viewer.reaction || (viewer.liked ? 'heart' : '');
    if (rKey) {
      var rMeta = REACTION_META[String(rKey).toLowerCase()] || REACTION_META.heart;
      var badge = document.createElement('span');
      badge.className = 'nex-msd-viewer-react-badge';
      badge.title = rMeta.label;
      badge.innerHTML = '<i class="' + rMeta.icon + '" style="color:' + rMeta.color + ';"></i>';
      avWrap.appendChild(badge);
    }

    var meta = document.createElement('div');
    meta.className = 'nex-msd-viewer-meta';
    var nameEl = document.createElement('span');
    nameEl.className = 'nex-msd-viewer-name';
    nameEl.textContent = safeStr(viewer.username || viewer.name, 'User');
    var timeEl = document.createElement('span');
    timeEl.className = 'nex-msd-viewer-time';
    var rText = rKey ? ((REACTION_META[String(rKey).toLowerCase()] || REACTION_META.heart).label + ' - ') : '';
    timeEl.textContent = rText + formatViewedTime(viewer.viewedAt || viewer.timestamp);
    meta.appendChild(nameEl);
    meta.appendChild(timeEl);

    left.appendChild(avWrap);
    left.appendChild(meta);

    var replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'nex-msd-viewer-reply-btn';
    replyBtn.title = 'Reply to viewer';
    replyBtn.innerHTML = '<i class="fa-solid fa-comment-dots"></i>';
    replyBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (typeof onReply === 'function') onReply(viewer, slide);
    });

    row.addEventListener('click', function () {
      if (typeof onReply === 'function') onReply(viewer, slide);
    });

    row.appendChild(left);
    row.appendChild(replyBtn);
    return row;
  }

  function getMergedViewers(slide) {
    if (!slide) return [];
    var fetched = (slide.id && _state.viewersBySlideId[slide.id]) || null;
    var raw = Array.isArray(fetched) && fetched.length > 0
      ? fetched
      : (Array.isArray(slide.viewersList) ? slide.viewersList : (Array.isArray(slide.viewers) ? slide.viewers : []));
    var reactionsMap = {};
    var reactionMetaMap = {};
    if (Array.isArray(slide.reactions)) {
      slide.reactions.forEach(function (r) {
        if (!r || typeof r !== 'object') return;
        var rUid = safeStr(r.uid || r.userId || r.id, '');
        if (!rUid) return;
        reactionsMap[rUid] = r.type || r.reaction || r.emoji || 'heart';
        reactionMetaMap[rUid] = r;
      });
    } else if (slide.reactions && typeof slide.reactions === 'object') {
      Object.keys(slide.reactions).forEach(function (k) {
        var rUid = safeStr(k, '');
        if (!rUid) return;
        var val = slide.reactions[k];
        if (val && typeof val === 'object') {
          reactionsMap[rUid] = val.type || val.reaction || val.emoji || 'heart';
          reactionMetaMap[rUid] = val;
        } else {
          reactionsMap[rUid] = val || 'heart';
        }
      });
    }
    var likedBy = Array.isArray(slide.likedBy) ? slide.likedBy : [];
    var likedUids = [];
    var likedSet = {};
    var likedMetaMap = {};
    likedBy.forEach(function (item) {
      if (typeof item === 'string') {
        var sUid = safeStr(item, '');
        if (sUid && !likedSet[sUid]) {
          likedSet[sUid] = true;
          likedUids.push(sUid);
        }
      } else if (item && typeof item === 'object') {
        var oUid = safeStr(item.uid || item.userId || item.id, '');
        if (oUid && !likedSet[oUid]) {
          likedSet[oUid] = true;
          likedUids.push(oUid);
          likedMetaMap[oUid] = item;
        }
      }
    });
    var seenUids = {};
    var merged = raw.map(function (v) {
      var obj = typeof v === 'object' && v ? Object.assign({}, v) : { uid: String(v), username: 'Contact' };
      var uid = safeStr(obj.uid || obj.userId || obj.id, '');
      if (uid) seenUids[uid] = true;
      if (!obj.reaction && uid && reactionsMap[uid]) obj.reaction = reactionsMap[uid];
      if (!obj.reaction && uid && likedSet[uid]) obj.reaction = 'heart';
      if (uid && likedSet[uid]) obj.liked = true;
      return obj;
    });
    var fallbackTs = slide.timestamp || slide.createdAtMs || null;
    Object.keys(reactionsMap).forEach(function (uid) {
      if (!uid || seenUids[uid]) return;
      seenUids[uid] = true;
      var meta = reactionMetaMap[uid] || likedMetaMap[uid] || {};
      merged.push({
        uid: uid,
        username: safeStr(meta.username || meta.name, 'Contact'),
        avatarUrl: meta.avatarUrl || meta.profilePic || 'logo.jpg',
        reaction: reactionsMap[uid] || 'heart',
        liked: Boolean(likedSet[uid]),
        viewedAt: meta.viewedAt || meta.timestamp || fallbackTs
      });
    });
    likedUids.forEach(function (uid) {
      if (!uid || seenUids[uid]) return;
      seenUids[uid] = true;
      var meta = likedMetaMap[uid] || {};
      merged.push({
        uid: uid,
        username: safeStr(meta.username || meta.name, 'Contact'),
        avatarUrl: meta.avatarUrl || meta.profilePic || 'logo.jpg',
        reaction: 'heart',
        liked: true,
        viewedAt: meta.viewedAt || meta.timestamp || fallbackTs
      });
    });
    return merged;
  }

  function resolveCardReaction(slide, viewersList) {
    if (slide && (slide.liked || (Array.isArray(slide.likedBy) && slide.likedBy.length > 0))) return 'heart';
    for (var i = 0; i < viewersList.length; i++) {
      if (viewersList[i] && viewersList[i].reaction) return viewersList[i].reaction;
      if (viewersList[i] && viewersList[i].liked) return 'heart';
    }
    if (slide && slide.reactions && !Array.isArray(slide.reactions) && Object.keys(slide.reactions).length > 0) {
      return slide.reactions[Object.keys(slide.reactions)[0]];
    }
    return '';
  }

  function ensureOverlayEl() {
    var existing = document.getElementById(OVERLAY_ID);
    if (existing) return existing;

    var el = document.createElement('div');
    el.id = OVERLAY_ID;
    el.className = 'nex-msd-overlay';
    el.setAttribute('data-glow', _state.glow);
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'My Status Details');

    el.innerHTML =
      '<header class="nex-msd-topbar">' +
        '<button type="button" id="nexMsdCloseBtn" class="nex-msd-top-btn" aria-label="Close" title="Close"><i class="fa-solid fa-xmark"></i></button>' +
        '<h2 class="nex-msd-title">My status details</h2>' +
        '<button type="button" id="nexMsdComposeBtn" class="nex-msd-top-btn" aria-label="Create status" title="Create status"><i class="fa-solid fa-pen"></i></button>' +
      '</header>' +
      '<div class="nex-msd-body">' +
        '<section class="nex-msd-carousel-wrap">' +
          '<div id="nexMsdCarousel" class="nex-msd-carousel"></div>' +
          '<div class="nex-msd-glow-bar">' +
            '<span class="nex-msd-glow-label"><i class="fa-solid fa-sparkles"></i> Glow</span>' +
            '<div class="nex-msd-glow-controls">' +
              '<input type="range" id="nexMsdGlowSlider" class="nex-msd-glow-range" min="0" max="2" step="1" aria-label="Status glow intensity">' +
              '<span id="nexMsdGlowValue" class="nex-msd-glow-value">Low</span>' +
            '</div>' +
          '</div>' +
        '</section>' +
        '<section id="nexMsdMiddle" class="nex-msd-middle"></section>' +
      '</div>' +
      '<footer class="nex-msd-footer">' +
        '<i class="fa-solid fa-lock"></i>' +
        '<span class="nex-msd-footer-text">Your statuses are <span class="nex-e2ee-green">end-to-end encrypted</span>. They will disappear after 24 hours.</span>' +
      '</footer>';

    document.body.appendChild(el);

    el.querySelector('#nexMsdCloseBtn').addEventListener('click', function () { closeModal({ resumeViewer: true }); });
    el.querySelector('#nexMsdComposeBtn').addEventListener('click', function () {
      closeModal({ resumeViewer: false });
      closeUnderlyingViewer();
      if (typeof global.openCreateStatusModal === 'function') global.openCreateStatusModal('text');
    });

    var slider = el.querySelector('#nexMsdGlowSlider');
    slider.value = _state.glow === 'off' ? '0' : (_state.glow === 'high' ? '2' : '1');
    el.querySelector('#nexMsdGlowValue').textContent = _state.glow.charAt(0).toUpperCase() + _state.glow.slice(1);
    slider.addEventListener('input', function () {
      var val = slider.value === '0' ? 'off' : (slider.value === '2' ? 'high' : 'low');
      applyGlowSetting(val);
    });

    el.addEventListener('click', function () {
      var dd = el.querySelector('.nex-msd-menu-dropdown.is-open');
      if (dd) dd.classList.remove('is-open');
    });

    return el;
  }

  function render(options) {
    var el = ensureOverlayEl();
    var carousel = el.querySelector('#nexMsdCarousel');
    var middle = el.querySelector('#nexMsdMiddle');
    var preserveScroll = Boolean(options && options.preserveScroll);
    var savedScrollLeft = (preserveScroll && carousel) ? carousel.scrollLeft : null;
    carousel.innerHTML = '';
    middle.innerHTML = '';

    var slides = _state.slides;
    if (_state.selectedIdx >= slides.length) _state.selectedIdx = Math.max(0, slides.length - 1);

    slides.forEach(function (sl, idx) {
      var cardSlot = createStatusCard(sl, idx, idx === _state.selectedIdx, function (pickedIdx) {
        _state.selectedIdx = pickedIdx;
        var ctx = resolveViewerContext(sl, pickedIdx);
        if (ctx.myIdx !== -1 && typeof global.viewStatusGroup === 'function') {
          closeModal({ resumeViewer: false });
          global.viewStatusGroup(ctx.myIdx, ctx.targetSlideIdx);
        } else {
          render();
        }
      });
      carousel.appendChild(cardSlot);
    });

    var myPic = global.myProfilePic || localStorage.getItem('myProfilePic') || 'logo.jpg';
    carousel.appendChild(createAddStatusCard(myPic, function () {
      if (typeof global.openCreateStatusModal === 'function') global.openCreateStatusModal('media');
    }));

    if (savedScrollLeft !== null) {
      var prevBehavior = carousel.style.scrollBehavior;
      carousel.style.scrollBehavior = 'auto';
      carousel.scrollLeft = savedScrollLeft;
      carousel.style.scrollBehavior = prevBehavior;
    }

    var activeSlide = slides[_state.selectedIdx] || null;
    var privacyRow = createPrivacyPill(formatPrivacyLabel(activeSlide && activeSlide.privacyMode), {
      onPrivacy: function () {
        closeModal({ resumeViewer: false });
        closeUnderlyingViewer();
        if (typeof global.openCreateStatusModal === 'function') global.openCreateStatusModal('text');
      },
      privacy: function () {
        closeModal({ resumeViewer: false });
        closeUnderlyingViewer();
        if (typeof global.openCreateStatusModal === 'function') global.openCreateStatusModal('text');
      },
      forward: function () {
        var text = activeSlide ? (activeSlide.content || activeSlide.caption || activeSlide.mediaUrl || '') : '';
        if (text && navigator.clipboard) {
          navigator.clipboard.writeText(text).catch(function () {});
        }
        if (typeof global.showNotif === 'function') global.showNotif('Status content ready to forward', 'info', 2200);
      },
      share: function () {
        var txt = activeSlide ? (activeSlide.content || activeSlide.caption || 'Check out my NEXCHAT status') : 'NEXCHAT Status';
        if (navigator.share) {
          navigator.share({ title: 'NEXCHAT Status', text: txt, url: activeSlide && activeSlide.mediaUrl ? activeSlide.mediaUrl : undefined }).catch(function () {});
        } else if (typeof global.showNotif === 'function') {
          global.showNotif('Share link ready', 'info', 2000);
        }
      },
      delete: function () {
        if (!activeSlide || !activeSlide.id) return;
        if (typeof global.deleteMyStatusById === 'function') {
          global.deleteMyStatusById(activeSlide.id).then(function (ok) {
            if (ok) {
              _state.slides = _state.slides.filter(function (s) { return s.id !== activeSlide.id; });
              if (_state.slides.length === 0) {
                closeModal({ resumeViewer: false });
                if (typeof global.closeStatusViewerModal === 'function') {
                  var vm = document.getElementById('statusViewerModal');
                  if (vm && (vm.classList.contains('open') || vm.classList.contains('active') || vm.style.display === 'flex')) {
                    global.closeStatusViewerModal({ popHistory: true });
                  }
                }
              } else {
                render();
              }
            }
          });
        }
      }
    });

    middle.appendChild(privacyRow);

    var div = document.createElement('div');
    div.className = 'nex-msd-divider';
    middle.appendChild(div);

    var viewers = getMergedViewers(activeSlide);
    var totalViews = Math.max(
      viewers.length,
      activeSlide ? (Number(activeSlide.viewCount || activeSlide.views || 0) || 0) : 0
    );
    if (viewers.length === 0 && totalViews === 0) {
      var empty = document.createElement('div');
      empty.className = 'nex-msd-viewers-empty';
      empty.textContent = 'No activity yet';
      middle.appendChild(empty);
    } else {
      var heading = document.createElement('h3');
      heading.className = 'nex-msd-viewers-heading';
      heading.textContent = totalViews === 1 ? '1 view' : (totalViews + ' views');
      middle.appendChild(heading);

      if (viewers.length === 0) {
        var syncingNote = document.createElement('div');
        syncingNote.className = 'nex-msd-viewers-empty';
        syncingNote.style.flex = '0 0 auto';
        syncingNote.style.padding = '14px 12px';
        syncingNote.style.fontSize = '13px';
        syncingNote.textContent = 'Viewer activity syncing...';
        middle.appendChild(syncingNote);
      } else {
        var list = document.createElement('div');
        list.className = 'nex-msd-viewers-list';
        viewers.forEach(function (v) {
          list.appendChild(createViewerRow(v, activeSlide, function (viewer) {
            closeModal({ resumeViewer: false });
            closeUnderlyingViewer();
            if (viewer && viewer.uid && typeof global.openChat === 'function') {
              global.openChat(viewer.uid, viewer.username || viewer.name || 'User', viewer.avatarUrl || 'logo.jpg', 'direct');
            }
          }));
        });
        middle.appendChild(list);
      }
    }
  }

  function scheduleViewerFetches(el) {
    if (typeof global.fetchStatusSlideViewers !== 'function') return;
    var gen = ++_state.fetchGen;
    _state.slides.forEach(function (sl) {
      if (!sl || !sl.id) return;
      global.fetchStatusSlideViewers(sl.id).then(function (rows) {
        if (gen !== _state.fetchGen) return;
        if (Array.isArray(rows) && rows.length > 0) {
          _state.viewersBySlideId[sl.id] = rows;
          if (_state.isMorphing || (el && el.getAttribute('data-nex-morphing') === 'true')) {
            _state.pendingViewerRender = true;
          } else if (el && el.classList.contains('is-open')) {
            render({ preserveScroll: true });
          }
        }
      }).catch(function () {});
    });
  }

  function prepareForMorph(slideId) {
    var slides = resolveMyStatusSlides();
    _state.slides = slides;
    _state.selectedIdx = 0;
    var targetSlideId = slideId || (global.currentStatusSlide && global.currentStatusSlide.id) || null;
    if (targetSlideId && _state.slides.length > 0) {
      var idx = _state.slides.findIndex(function (s) { return s && s.id === targetSlideId; });
      if (idx !== -1) _state.selectedIdx = idx;
    }

    var el = ensureOverlayEl();
    clearMorphClasses(el);
    _state.isMorphing = true;
    _state.pendingViewerRender = false;
    el.setAttribute('data-nex-morphing', 'true');
    showOverlayElement(el, true);

    render({ preserveScroll: false });

    var carousel = el.querySelector('#nexMsdCarousel');
    var targetSlotEl = carousel ? carousel.querySelector('.nex-msd-card-slot[data-slide-index="' + _state.selectedIdx + '"]') : null;
    var targetCardEl = targetSlotEl ? targetSlotEl.querySelector('.nex-msd-card') : null;
    if (carousel && targetSlotEl) {
      centerCarouselSlot(carousel, targetSlotEl);
    }

    var targetRect = targetCardEl ? targetCardEl.getBoundingClientRect() : null;
    if (targetCardEl) {
      targetCardEl.classList.add('is-morph-target-hidden');
    }

    scheduleViewerFetches(el);

    var activeSlide = _state.slides[_state.selectedIdx] || null;
    return {
      overlayEl: el,
      targetCardEl: targetCardEl,
      targetRect: targetRect,
      slideIndex: _state.selectedIdx,
      slideId: activeSlide ? activeSlide.id : (targetSlideId || null)
    };
  }

  function settleMorphToDetails() {
    _state.isMorphing = false;
    var el = document.getElementById(OVERLAY_ID);
    if (el) {
      clearMorphClasses(el);
      el.removeAttribute('data-nex-morphing');
      showOverlayElement(el, false);
      if (_state.pendingViewerRender) {
        _state.pendingViewerRender = false;
        render({ preserveScroll: true });
      }
    } else {
      _state.pendingViewerRender = false;
    }
  }

  function cancelMorphBackToViewer(options) {
    _state.isMorphing = false;
    _state.pendingViewerRender = false;
    var el = document.getElementById(OVERLAY_ID);
    if (el) {
      clearMorphClasses(el);
      el.removeAttribute('data-nex-morphing');
      el.style.pointerEvents = '';
      el.style.opacity = '';
    }
    closeModal({ resumeViewer: !options || options.resumeViewer !== false });
  }

  function openModal(mySlides, selectedSlideId) {
    _state.slides = Array.isArray(mySlides) ? mySlides : [];
    _state.selectedIdx = 0;
    if (selectedSlideId && _state.slides.length > 0) {
      var idx = _state.slides.findIndex(function (s) { return s && s.id === selectedSlideId; });
      if (idx !== -1) _state.selectedIdx = idx;
    }
    var el = ensureOverlayEl();
    clearMorphClasses(el);
    el.removeAttribute('data-nex-morphing');
    _state.isMorphing = false;
    _state.pendingViewerRender = false;
    render({ preserveScroll: false });
    showOverlayElement(el, false);
    var carousel = el.querySelector('#nexMsdCarousel');
    var targetSlotEl = carousel ? carousel.querySelector('.nex-msd-card-slot[data-slide-index="' + _state.selectedIdx + '"]') : null;
    if (carousel && targetSlotEl) {
      centerCarouselSlot(carousel, targetSlotEl);
    }
    scheduleViewerFetches(el);
  }

  function closeUnderlyingViewer() {
    var vm = document.getElementById('statusViewerModal');
    var isViewerOpen = Boolean(
      vm &&
      vm.style.display !== 'none' &&
      !vm.hidden &&
      !vm.hasAttribute('hidden') &&
      (vm.classList.contains('open') || vm.classList.contains('active') || vm.style.display === 'flex')
    );
    if ((isViewerOpen || global._nexViewerHistoryActive) && typeof global.closeStatusViewerModal === 'function') {
      global.closeStatusViewerModal({ popHistory: false });
    }
  }

  function closeModal(options) {
    var shouldResume = !options || options.resumeViewer !== false;
    _state.isMorphing = false;
    _state.pendingViewerRender = false;
    var el = document.getElementById(OVERLAY_ID);
    if (el) {
      if (el.classList.contains('is-open') || el.classList.contains('open') || el.style.display === 'flex') {
        global.__nexMsdLastClosedAt = Date.now();
      }
      clearMorphClasses(el);
      el.removeAttribute('data-nex-morphing');
      el.style.pointerEvents = '';
      el.style.opacity = '';
      el.classList.remove('is-open', 'open');
      el.style.display = 'none';
      el.setAttribute('aria-hidden', 'true');
      el.inert = true;
      el.setAttribute('inert', '');
      el.setAttribute('data-nex-modal-closed', 'true');
    }
    if (shouldResume && typeof global.setStoryPaused === 'function') {
      var viewerModal = document.getElementById('statusViewerModal');
      var viewerVisible = Boolean(
        viewerModal &&
        viewerModal.style.display !== 'none' &&
        !viewerModal.hidden &&
        !viewerModal.hasAttribute('hidden') &&
        !viewerModal.inert &&
        !viewerModal.hasAttribute('inert') &&
        viewerModal.getAttribute('aria-hidden') !== 'true' &&
        (viewerModal.classList.contains('open') || viewerModal.classList.contains('active') || viewerModal.style.display === 'flex')
      );
      if (viewerVisible) {
        global.setStoryPaused(false);
      }
    }
  }

  global.NexMyStatusDetails = {
    open: openModal,
    close: closeModal,
    prepareForMorph: prepareForMorph,
    settleMorphToDetails: settleMorphToDetails,
    cancelMorphBackToViewer: cancelMorphBackToViewer,
    StatusCard: createStatusCard,
    AddStatusCard: createAddStatusCard,
    PrivacyPill: createPrivacyPill,
    ViewerRow: createViewerRow
  };
  function resolveMyStatusSlides() {
    var stories = Array.isArray(global.activeStoriesList)
      ? global.activeStoriesList
      : (typeof global.getActiveStoriesList === 'function' ? global.getActiveStoriesList() : []);
    var uid = (typeof global.getEffectiveMyStatusUid === 'function' ? global.getEffectiveMyStatusUid() : '') ||
      global.myUID || localStorage.getItem('auth_uid') || localStorage.getItem('myUID') || '';
    var myGrp = stories.find(function (g) {
      return g && (g.isOwn || (uid && g.userId === uid));
    }) || global.__nexMyActiveStatusGroup || null;
    var rawSlides = myGrp && Array.isArray(myGrp.slides) ? myGrp.slides : [];
    return rawSlides.filter(function (s) { return s && !getExpiryStats(s).expired; });
  }
  global.openMyStatusDetailsModal = function (slideId) {
    var slides = resolveMyStatusSlides();
    openModal(slides, slideId);
    if (slides.length === 0 && typeof global.loadStatusFeed === 'function') {
      Promise.resolve(global.loadStatusFeed({ force: true })).then(function () {
        var refreshed = resolveMyStatusSlides();
        var overlayEl = document.getElementById(OVERLAY_ID);
        if (refreshed.length > 0 && overlayEl && overlayEl.classList.contains('is-open')) {
          openModal(refreshed, slideId);
        }
      }).catch(function () {});
    }
  };
  global.closeMyStatusDetailsModal = function () {
    closeModal({ resumeViewer: true });
  };
})(typeof window !== 'undefined' ? window : globalThis);
