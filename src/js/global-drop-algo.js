/**
 * NEXCHAT Global Drop Local-First Dwell-Time Recommendation Algorithm
 * -------------------------------------------------------------------
 * TikTok-style watch-second / dwell-time feed ranking executed 100% locally
 * on the user's device (localStorage). Zero behavioral tracking or extra fields
 * are ever written to Firestore `global_drops` docs, preserving strict
 * firestore.rules compatibility and zero-knowledge privacy.
 */

const PROFILE_KEY = 'nex_gd_algo_profile_v1';
const MAX_DROPS_TRACKED = 240;
const MAX_KEYS_PER_MAP = 80;
const DECAY_HALF_LIFE_MS = 10 * 24 * 60 * 60 * 1000; // 10 days exponential decay

function defaultProfile() {
  return {
    version: 1,
    updatedAt: Date.now(),
    topics: {},       // { [topicOrTag]: score }
    authors: {},      // { [authorId]: score }
    formats: {        // media format preference scores
      video: 0,
      image: 0,
      audio: 0,
      poll: 0,
      text: 0
    },
    drops: {}         // { [dropId]: { dwellSec, seenCount, lastSeenMs, skipped, completed } }
  };
}

function clampMap(obj, maxKeys) {
  const entries = Object.entries(obj || {});
  if (entries.length <= maxKeys) return obj || {};
  entries.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const out = {};
  for (let i = 0; i < maxKeys; i++) out[entries[i][0]] = entries[i][1];
  return out;
}

function clampDropsMap(obj, maxKeys) {
  const entries = Object.entries(obj || {});
  if (entries.length <= maxKeys) return obj || {};
  entries.sort((a, b) => (b[1]?.lastSeenMs || 0) - (a[1]?.lastSeenMs || 0));
  const out = {};
  for (let i = 0; i < maxKeys; i++) out[entries[i][0]] = entries[i][1];
  return out;
}

function detectDropFormat(drop) {
  if (!drop) return 'text';
  if (Array.isArray(drop.mediaItems) && drop.mediaItems.some((m) => String(m?.type || '').startsWith('video'))) return 'video';
  if (drop.videoUrl || drop.mediaType === 'video') return 'video';
  if (drop.voiceUrl || drop.audioUrl || drop.mediaType === 'voice' || drop.mediaType === 'audio') return 'audio';
  if (drop.poll && Array.isArray(drop.poll.options) && drop.poll.options.length >= 2) return 'poll';
  if (drop.imageUrl || (Array.isArray(drop.mediaUrls) && drop.mediaUrls.length > 0) || (Array.isArray(drop.mediaItems) && drop.mediaItems.length > 0)) return 'image';
  return 'text';
}

function extractDropTopics(drop) {
  const set = new Set();
  if (drop?.topic) set.add(String(drop.topic).trim().toLowerCase().replace(/^#/, ''));
  if (Array.isArray(drop?.tags)) {
    drop.tags.slice(0, 8).forEach((t) => {
      const clean = String(t || '').trim().toLowerCase().replace(/^#/, '');
      if (clean) set.add(clean);
    });
  }
  return Array.from(set).filter(Boolean);
}

export class GlobalDropLocalAlgo {
  constructor() {
    this.profile = this._loadProfile();
    this._saveTimer = null;
    this._observer = null;
    this._visibleStartMs = new Map(); // dropId -> started visible timestamp
    this._dropMetaMap = new Map();    // dropId -> drop metadata snapshot
    this._boundVisibility = () => this._handleVisibilityChange();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._boundVisibility);
    }
  }

  _loadProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return defaultProfile();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaultProfile();
      const merged = {
        ...defaultProfile(),
        ...parsed,
        topics: parsed.topics && typeof parsed.topics === 'object' ? parsed.topics : {},
        authors: parsed.authors && typeof parsed.authors === 'object' ? parsed.authors : {},
        formats: { ...defaultProfile().formats, ...(parsed.formats || {}) },
        drops: parsed.drops && typeof parsed.drops === 'object' ? parsed.drops : {}
      };
      this._applyDecay(merged);
      return merged;
    } catch (_) {
      return defaultProfile();
    }
  }

  _applyDecay(profile) {
    const now = Date.now();
    const elapsed = Math.max(0, now - (Number(profile.updatedAt) || now));
    if (elapsed < 60 * 60 * 1000) return; // Decay only after >= 1h elapsed
    const factor = Math.pow(0.5, elapsed / DECAY_HALF_LIFE_MS);
    Object.keys(profile.topics).forEach((k) => { profile.topics[k] = Number((profile.topics[k] * factor).toFixed(3)); });
    Object.keys(profile.authors).forEach((k) => { profile.authors[k] = Number((profile.authors[k] * factor).toFixed(3)); });
    Object.keys(profile.formats).forEach((k) => { profile.formats[k] = Number((profile.formats[k] * factor).toFixed(3)); });
    profile.updatedAt = now;
  }

  _scheduleSave() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.profile.topics = clampMap(this.profile.topics, MAX_KEYS_PER_MAP);
      this.profile.authors = clampMap(this.profile.authors, MAX_KEYS_PER_MAP);
      this.profile.drops = clampDropsMap(this.profile.drops, MAX_DROPS_TRACKED);
      this.profile.updatedAt = Date.now();
      try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(this.profile));
      } catch (_) {}
    }, 600);
  }

  _bumpAffinity(drop, weight) {
    if (!drop || !Number.isFinite(weight) || weight === 0) return;
    const topics = extractDropTopics(drop);
    topics.forEach((t) => {
      const prev = Number(this.profile.topics[t] || 0);
      this.profile.topics[t] = Math.max(-20, Math.min(40, Number((prev + weight).toFixed(3))));
    });
    if (drop.authorId) {
      const prevA = Number(this.profile.authors[drop.authorId] || 0);
      this.profile.authors[drop.authorId] = Math.max(-20, Math.min(40, Number((prevA + weight * 0.85).toFixed(3))));
    }
    const fmt = detectDropFormat(drop);
    const prevF = Number(this.profile.formats[fmt] || 0);
    this.profile.formats[fmt] = Math.max(-10, Math.min(25, Number((prevF + weight * 0.35).toFixed(3))));
    this._scheduleSave();
  }

  recordDwell(dropId, seconds, options = {}) {
    if (!dropId || !Number.isFinite(seconds) || seconds < 0.25) return;
    const drop = options.drop || this._dropMetaMap.get(dropId);
    const now = Date.now();
    const rec = this.profile.drops[dropId] || { dwellSec: 0, seenCount: 0, lastSeenMs: now, skipped: false, completed: false };
    rec.dwellSec = Math.min(600, Number((rec.dwellSec + seconds).toFixed(2)));
    rec.seenCount = (rec.seenCount || 0) + 1;
    rec.lastSeenMs = now;

    // Fast-skip penalty (< 1.5s on first glance) vs strong watch-time reward
    let weight = 0;
    if (seconds < 1.5 && rec.dwellSec < 1.8) {
      rec.skipped = true;
      weight = -0.35;
    } else if (seconds >= 12) {
      weight = 2.4;
    } else if (seconds >= 6) {
      weight = 1.4;
    } else if (seconds >= 3) {
      weight = 0.7;
    } else {
      weight = 0.2;
    }
    if (options.completed) {
      rec.completed = true;
      weight += 1.6;
    }
    this.profile.drops[dropId] = rec;
    if (drop) this._bumpAffinity(drop, weight);
    else this._scheduleSave();
  }

  recordEngagement(drop, action) {
    if (!drop) return;
    const weights = {
      like: 3.5,
      unlike: -1.5,
      echo: 5.0,
      unecho: -2.0,
      reply: 6.0,
      bookmark: 4.5,
      share: 5.5,
      profile_tap: 2.0,
      media_expand: 2.2,
      video_complete: 3.2,
      poll_vote: 2.5,
      not_interested: -8.0
    };
    const w = weights[action];
    if (typeof w === 'number') {
      this._bumpAffinity(drop, w);
    }
  }

  scoreDrop(drop, now = Date.now()) {
    if (!drop) return -9999;
    const dropId = drop.id;
    const createdMs = Number(drop.createdAtMs || 0) || (drop.createdAt?.toMillis ? drop.createdAt.toMillis() : now);
    const ageHours = Math.max(0, (now - createdMs) / 3600000);

    // 1. Freshness & cold-start boost (new drops get initial exposure window)
    const recencyScore = 18 * Math.pow(0.5, ageHours / 18); // half-life 18h
    const coldStartBoost = ageHours < 6 && Number(drop.viewsCount || 0) < 25 ? 4.5 : 0;

    // 2. Local topic/hashtag affinity
    const topics = extractDropTopics(drop);
    let topicScore = 0;
    topics.forEach((t) => {
      topicScore += Number(this.profile.topics[t] || 0);
    });
    if (topics.length > 1) topicScore /= Math.sqrt(topics.length);
    topicScore = Math.max(-10, Math.min(22, topicScore));

    // 3. Author affinity
    const authorScore = Math.max(-8, Math.min(16, Number(this.profile.authors[drop.authorId] || 0)));

    // 4. Media format affinity (video/image/audio/poll/text)
    const fmt = detectDropFormat(drop);
    const formatScore = Math.max(-4, Math.min(8, Number(this.profile.formats[fmt] || 0)));

    // 5. Public engagement velocity (uses existing Firestore counters only)
    const likes = Number(drop.likesCount || (Array.isArray(drop.likes) ? drop.likes.length : 0) || 0);
    const echoes = Number(drop.echoesCount || (Array.isArray(drop.echoes) ? drop.echoes.length : 0) || 0);
    const replies = Number(drop.repliesCount || 0);
    const engRaw = likes * 1.0 + echoes * 2.2 + replies * 1.8;
    const engagementScore = Math.min(12, Math.log1p(Math.max(0, engRaw)) * 2.6);

    // 6. Seen / fast-skip fatigue penalty
    const seen = dropId ? this.profile.drops[dropId] : null;
    let fatiguePenalty = 0;
    if (seen) {
      if (seen.skipped) fatiguePenalty -= 10;
      const hrsSinceSeen = Math.max(0, (now - (seen.lastSeenMs || 0)) / 3600000);
      if (hrsSinceSeen < 2) fatiguePenalty -= 6.5;
      else if (hrsSinceSeen < 12) fatiguePenalty -= 3.0;
      fatiguePenalty -= Math.min(6, (seen.seenCount || 0) * 1.1);
    }

    return recencyScore + coldStartBoost + topicScore + authorScore + formatScore + engagementScore + fatiguePenalty;
  }

  rankDrops(drops) {
    if (!Array.isArray(drops) || drops.length <= 1) return Array.isArray(drops) ? [...drops] : [];
    const now = Date.now();
    const scored = drops.map((drop) => ({
      drop,
      score: this.scoreDrop(drop, now),
      unseen: !this.profile.drops[drop?.id]
    }));
    scored.sort((a, b) => b.score - a.score);

    // Author diversity cap (max 2 consecutive from same author) + ~15% exploration slot
    const result = [];
    const deferred = [];
    let lastAuthor = null;
    let authorRun = 0;

    for (let i = 0; i < scored.length; i++) {
      const entry = scored[i];
      const authorId = entry.drop?.authorId || '';
      if (authorId && authorId === lastAuthor && authorRun >= 2) {
        deferred.push(entry);
        continue;
      }
      result.push(entry.drop);
      if (authorId === lastAuthor) authorRun += 1;
      else {
        lastAuthor = authorId;
        authorRun = 1;
      }
    }
    deferred.forEach((e) => result.push(e.drop));

    // Exploration: gently promote up to 1 unseen drop every ~6 positions so feed stays fresh
    if (result.length >= 6) {
      const unseenCandidates = scored.filter((e) => e.unseen).map((e) => e.drop);
      let uIdx = 0;
      for (let pos = 5; pos < result.length && uIdx < unseenCandidates.length; pos += 6) {
        const candidate = unseenCandidates[uIdx++];
        const existingIdx = result.indexOf(candidate);
        if (existingIdx > pos) {
          result.splice(existingIdx, 1);
          result.splice(pos, 0, candidate);
        }
      }
    }

    return result;
  }

  observeRenderedCards(container, dropsList = []) {
    if (typeof window === 'undefined' || typeof IntersectionObserver !== 'function' || !container) return;
    this._flushVisibleDwells();
    if (this._observer) {
      try { this._observer.disconnect(); } catch (_) {}
      this._observer = null;
    }
    dropsList.forEach((d) => {
      if (d?.id) this._dropMetaMap.set(d.id, d);
    });

    this._observer = new IntersectionObserver((entries) => {
      const now = Date.now();
      entries.forEach((entry) => {
        const id = entry.target?.getAttribute?.('data-drop-id') || entry.target?.dataset?.dropId;
        if (!id) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
          if (!this._visibleStartMs.has(id)) {
            this._visibleStartMs.set(id, now);
          }
        } else if (this._visibleStartMs.has(id)) {
          const started = this._visibleStartMs.get(id);
          this._visibleStartMs.delete(id);
          const sec = (now - started) / 1000;
          if (sec >= 0.35) this.recordDwell(id, sec);
        }
      });
    }, { threshold: [0.2, 0.55] });

    container.querySelectorAll('.global-drop-card[data-drop-id]').forEach((card) => {
      this._observer.observe(card);
    });
  }

  _flushVisibleDwells() {
    const now = Date.now();
    this._visibleStartMs.forEach((started, id) => {
      const sec = (now - started) / 1000;
      if (sec >= 0.35) this.recordDwell(id, sec);
    });
    this._visibleStartMs.clear();
  }

  _handleVisibilityChange() {
    if (document.hidden) {
      this._flushVisibleDwells();
    }
  }

  getProfileStats() {
    const topTopics = Object.entries(this.profile.topics)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([topic, score]) => ({ topic, score }));
    return {
      trackedDrops: Object.keys(this.profile.drops).length,
      trackedAuthors: Object.keys(this.profile.authors).length,
      topTopics,
      formats: { ...this.profile.formats },
      localOnly: true
    };
  }

  resetProfile() {
    this._visibleStartMs.clear();
    this.profile = defaultProfile();
    try { localStorage.removeItem(PROFILE_KEY); } catch (_) {}
  }
}

export const globalDropAlgo = new GlobalDropLocalAlgo();
if (typeof window !== 'undefined') {
  window.NexGlobalDropAlgo = globalDropAlgo;
}
