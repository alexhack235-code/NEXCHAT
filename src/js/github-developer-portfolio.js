/**
 * NEXCHAT — GitHub Developer Portfolio Engine (v2.0)
 * Renders complete GitHub Developer telemetry wherever a developer's profile is opened:
 *   - All Repositories (search, source/fork filter, sort by stars/forks/updated, descriptions,
 *     languages, forks, stars, open issues, default branch, updated date, per-repo commit drilldown)
 *   - Commits (live push-event & repository commit log with SHA, message, repo, branch, date)
 *   - Forks (total forks metric, forked repositories tab, upstream/source metrics)
 *
 * Strictly zero Unicode emojis (FontAwesome 6 icons only) and full HTML/URL sanitization.
 */
(function initNexGitHubPortfolio(global) {
  'use strict';

  const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
  const _profileCache = new Map(); // username -> { ts, data }
  const _repoCommitsCache = new Map(); // fullName -> { ts, commits }
  const _inFlightProfile = new Map();

  function escapeHtml(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeHttpUrl(rawUrl, fallback = 'https://github.com') {
    if (!rawUrl || typeof rawUrl !== 'string') return fallback;
    const trimmed = rawUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return fallback;
  }

  function formatCompactNum(num) {
    const n = Number(num || 0);
    if (!isFinite(n)) return '0';
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(Math.round(n));
  }

  function formatRelativeTime(isoOrMs) {
    if (!isoOrMs) return '';
    const ts = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
    if (!isFinite(ts) || ts <= 0) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return diffMin + 'm ago';
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return diffHr + 'h ago';
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return diffDay + 'd ago';
    const diffMo = Math.floor(diffDay / 30);
    if (diffMo < 12) return diffMo + 'mo ago';
    return Math.floor(diffMo / 12) + 'y ago';
  }

  function getLanguageColor(lang) {
    const map = {
      JavaScript: '#f1e05a',
      TypeScript: '#3178c6',
      Python: '#3572A5',
      Rust: '#dea584',
      Go: '#00ADD8',
      'C++': '#f34b7d',
      C: '#555555',
      'C#': '#178600',
      Java: '#b07219',
      HTML: '#e34c26',
      CSS: '#563d7c',
      Dart: '#00B4AB',
      Kotlin: '#A97BFF',
      Swift: '#F05138',
      PHP: '#4F5D95',
      Ruby: '#701516',
      Shell: '#89e051'
    };
    return map[lang] || '#38bdf8';
  }

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById('nexDevPortfolioStyles')) return;
    const style = document.createElement('style');
    style.id = 'nexDevPortfolioStyles';
    style.textContent = `
      .nex-p2p-dev-portfolio-host {
        margin-bottom: 12px;
      }
      .nex-devp-card {
        background: rgba(12, 20, 34, 0.78);
        border: 1px solid rgba(16, 185, 129, 0.28);
        border-radius: 14px;
        padding: 14px;
        color: #f1f5f9;
        text-align: left;
        box-sizing: border-box;
      }
      .nex-devp-card.is-compact {
        padding: 12px;
      }
      .nex-devp-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 10px;
      }
      .nex-devp-ident {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
        flex: 1;
      }
      .nex-devp-gh-icon {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        background: rgba(16, 185, 129, 0.14);
        border: 1px solid rgba(16, 185, 129, 0.4);
        color: #34d399;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 17px;
        flex-shrink: 0;
      }
      .nex-devp-ident-text {
        min-width: 0;
        flex: 1;
      }
      .nex-devp-title-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
      .nex-devp-title {
        font-size: 13.5px;
        font-weight: 800;
        color: #f8fafc;
        letter-spacing: 0.2px;
      }
      .nex-devp-tier-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        background: rgba(16, 185, 129, 0.16);
        border: 1px solid rgba(16, 185, 129, 0.42);
        color: #34d399;
      }
      .nex-devp-subline {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 3px;
        font-size: 11.5px;
        color: #94a3b8;
      }
      .nex-devp-gh-link {
        color: #38bdf8;
        text-decoration: none;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .nex-devp-gh-link:hover {
        text-decoration: underline;
      }
      .nex-devp-refresh-btn {
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid rgba(255, 255, 255, 0.14);
        color: #cbd5e1;
        border-radius: 8px;
        padding: 5px 8px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .nex-devp-refresh-btn:hover {
        background: rgba(16, 185, 129, 0.16);
        border-color: rgba(16, 185, 129, 0.4);
        color: #34d399;
      }
      .nex-devp-meta-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 12px;
        font-size: 11px;
        color: #cbd5e1;
        margin-bottom: 10px;
        padding: 7px 10px;
        border-radius: 9px;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.06);
      }
      .nex-devp-meta-strip span {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .nex-devp-kpi-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 7px;
        margin-bottom: 10px;
      }
      .nex-devp-kpi {
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.07);
        border-radius: 10px;
        padding: 8px 6px;
        text-align: center;
      }
      .nex-devp-kpi-val {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        font-size: 14.5px;
        font-weight: 800;
        color: #f8fafc;
      }
      .nex-devp-kpi-lbl {
        font-size: 10px;
        color: #94a3b8;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        margin-top: 2px;
      }
      .nex-devp-langs {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 10px;
      }
      .nex-devp-lang-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 10.5px;
        font-weight: 600;
        color: #cbd5e1;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.09);
        padding: 2px 8px;
        border-radius: 999px;
      }
      .nex-devp-lang-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        display: inline-block;
      }
      .nex-devp-tabs {
        display: flex;
        gap: 6px;
        margin-bottom: 10px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        padding-bottom: 8px;
      }
      .nex-devp-tab {
        flex: 1;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
        color: #94a3b8;
        border-radius: 8px;
        padding: 6px 8px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        white-space: nowrap;
        transition: all 0.15s ease;
      }
      .nex-devp-tab.active {
        background: rgba(16, 185, 129, 0.16);
        border-color: rgba(16, 185, 129, 0.5);
        color: #34d399;
      }
      .nex-devp-toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 8px;
      }
      .nex-devp-search {
        flex: 1 1 130px;
        min-width: 0;
        background: rgba(5, 10, 18, 0.7);
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 8px;
        color: #f8fafc;
        font-size: 12px;
        padding: 6px 10px;
        outline: none;
      }
      .nex-devp-search:focus {
        border-color: rgba(56, 189, 248, 0.55);
      }
      .nex-devp-sort {
        background: rgba(5, 10, 18, 0.75);
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 8px;
        color: #cbd5e1;
        font-size: 11.5px;
        padding: 6px 8px;
        cursor: pointer;
      }
      .nex-devp-list {
        display: flex;
        flex-direction: column;
        gap: 7px;
        max-height: 290px;
        overflow-y: auto;
        padding-right: 2px;
        scrollbar-width: thin;
      }
      .nex-devp-repo-card {
        background: rgba(255, 255, 255, 0.035);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 10px;
        padding: 10px;
        transition: border-color 0.15s ease, background 0.15s ease;
      }
      .nex-devp-repo-card:hover {
        border-color: rgba(56, 189, 248, 0.35);
        background: rgba(255, 255, 255, 0.055);
      }
      .nex-devp-repo-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
      }
      .nex-devp-repo-name-wrap {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        min-width: 0;
        flex: 1;
      }
      .nex-devp-repo-name {
        font-size: 12.5px;
        font-weight: 700;
        color: #38bdf8;
        text-decoration: none;
        word-break: break-word;
      }
      .nex-devp-repo-name:hover {
        text-decoration: underline;
      }
      .nex-devp-badge-source,
      .nex-devp-badge-fork {
        font-size: 9.5px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.3px;
        padding: 1px 6px;
        border-radius: 999px;
      }
      .nex-devp-badge-source {
        background: rgba(0, 255, 102, 0.12);
        color: #00ff66;
        border: 1px solid rgba(0, 255, 102, 0.3);
      }
      .nex-devp-badge-fork {
        background: rgba(168, 85, 247, 0.14);
        color: #c084fc;
        border: 1px solid rgba(168, 85, 247, 0.35);
      }
      .nex-devp-repo-desc {
        font-size: 11.5px;
        color: #cbd5e1;
        margin: 5px 0 7px;
        line-height: 1.4;
        word-break: break-word;
      }
      .nex-devp-repo-stats {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 7px 11px;
        font-size: 11px;
        color: #94a3b8;
      }
      .nex-devp-repo-stats span {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .nex-devp-repo-commits-btn {
        margin-left: auto;
        background: rgba(56, 189, 248, 0.12);
        border: 1px solid rgba(56, 189, 248, 0.3);
        color: #38bdf8;
        font-size: 10.5px;
        font-weight: 700;
        padding: 3px 8px;
        border-radius: 6px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .nex-devp-repo-commits-btn:hover {
        background: rgba(56, 189, 248, 0.22);
      }
      .nex-devp-repo-commit-drawer {
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px dashed rgba(255, 255, 255, 0.12);
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .nex-devp-commit-item {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.07);
        border-radius: 8px;
        padding: 7px 9px;
      }
      .nex-devp-sha {
        font-family: 'Fira Code', monospace;
        font-size: 10.5px;
        font-weight: 700;
        color: #34d399;
        background: rgba(16, 185, 129, 0.14);
        border: 1px solid rgba(16, 185, 129, 0.3);
        padding: 2px 6px;
        border-radius: 5px;
        text-decoration: none;
        flex-shrink: 0;
      }
      .nex-devp-sha:hover {
        text-decoration: underline;
      }
      .nex-devp-commit-body {
        min-width: 0;
        flex: 1;
      }
      .nex-devp-commit-msg {
        font-size: 12px;
        font-weight: 600;
        color: #f1f5f9;
        line-height: 1.35;
        word-break: break-word;
      }
      .nex-devp-commit-meta {
        font-size: 10.5px;
        color: #94a3b8;
        margin-top: 3px;
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
      }
      .nex-devp-empty {
        font-size: 12px;
        color: #94a3b8;
        text-align: center;
        padding: 16px 10px;
        background: rgba(255, 255, 255, 0.02);
        border-radius: 8px;
      }
      body.light-mode .nex-devp-card,
      body.light-theme .nex-devp-card {
        background: #f8fafc;
        color: #0f172a;
        border-color: rgba(16, 185, 129, 0.35);
      }
      body.light-mode .nex-devp-title,
      body.light-theme .nex-devp-title,
      body.light-mode .nex-devp-kpi-val,
      body.light-theme .nex-devp-kpi-val,
      body.light-mode .nex-devp-commit-msg,
      body.light-theme .nex-devp-commit-msg {
        color: #0f172a;
      }
      body.light-mode .nex-devp-repo-card,
      body.light-theme .nex-devp-repo-card,
      body.light-mode .nex-devp-kpi,
      body.light-theme .nex-devp-kpi,
      body.light-mode .nex-devp-commit-item,
      body.light-theme .nex-devp-commit-item {
        background: #ffffff;
        border-color: rgba(15, 23, 42, 0.1);
      }
      body.light-mode .nex-devp-repo-desc,
      body.light-theme .nex-devp-repo-desc,
      body.light-mode .nex-devp-meta-strip,
      body.light-theme .nex-devp-meta-strip {
        color: #334155;
      }
      body.light-mode .nex-devp-search,
      body.light-theme .nex-devp-search,
      body.light-mode .nex-devp-sort,
      body.light-theme .nex-devp-sort {
        background: #ffffff;
        color: #0f172a;
        border-color: rgba(15, 23, 42, 0.16);
      }
    `;
    document.head.appendChild(style);
  }

  function isDeveloperAccount(userObj) {
    if (!userObj || typeof userObj !== 'object') return false;
    return Boolean(
      userObj.isDeveloper ||
      userObj.authProvider === 'github' ||
      (userObj.githubUsername && String(userObj.githubUsername).trim()) ||
      (userObj.githubStats && userObj.githubStats.username)
    );
  }

  function resolveGitHubUsername(userObj) {
    if (!userObj) return '';
    const stats = userObj.githubStats || {};
    const direct = String(userObj.githubUsername || stats.username || '').trim().replace(/^@/, '');
    if (direct) return direct;
    const url = String(userObj.githubProfileUrl || stats.profileUrl || '').trim();
    const m = url.match(/github\.com\/([^/?#]+)/i);
    if (m && m[1]) return m[1];
    return '';
  }

  async function fetchRepoCommits(fullName) {
    const cleanFull = String(fullName || '').trim();
    if (!cleanFull || !cleanFull.includes('/')) return [];
    const cached = _repoCommitsCache.get(cleanFull);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return cached.commits;
    }
    try {
      const res = await fetch(`https://api.github.com/repos/${cleanFull}/commits?per_page=15`, {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (!res.ok) return [];
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      const commits = rows.map((c) => {
        const sha = c.sha || '';
        const msg = String(c.commit?.message || '').split('\n')[0] || 'Commit update';
        const author = c.commit?.author?.name || c.author?.login || cleanFull.split('/')[0];
        const ts = c.commit?.author?.date || '';
        return {
          sha,
          shortSha: sha.slice(0, 7),
          message: msg,
          repo: cleanFull,
          branch: '',
          author,
          timestamp: ts,
          url: sanitizeHttpUrl(c.html_url, `https://github.com/${cleanFull}/commit/${sha}`)
        };
      });
      _repoCommitsCache.set(cleanFull, { ts: Date.now(), commits });
      return commits;
    } catch (_) {
      return [];
    }
  }

  async function hydrateDeveloperStats(username, existingStats = {}, options = {}) {
    const cleanUser = String(username || '').trim().replace(/^@/, '');
    if (!cleanUser) return existingStats || null;

    const forceRefresh = !!options.forceRefresh;
    if (!forceRefresh) {
      const hit = _profileCache.get(cleanUser.toLowerCase());
      if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
        return hit.data;
      }
    }
    if (_inFlightProfile.has(cleanUser.toLowerCase()) && !forceRefresh) {
      return _inFlightProfile.get(cleanUser.toLowerCase());
    }

    const work = (async () => {
      const headers = { Accept: 'application/vnd.github+json' };
      try {
        const profileRes = await fetch(`https://api.github.com/users/${encodeURIComponent(cleanUser)}`, { headers });
        if (!profileRes.ok) return existingStats || null;
        const profile = await profileRes.json();
        const resolvedLogin = profile?.login || cleanUser;

        let allRepos = [];
        for (let page = 1; page <= 5; page++) {
          const rRes = await fetch(
            `https://api.github.com/users/${encodeURIComponent(resolvedLogin)}/repos?per_page=100&page=${page}&sort=updated`,
            { headers }
          );
          if (!rRes.ok) break;
          const pageData = await rRes.json();
          if (!Array.isArray(pageData) || pageData.length === 0) break;
          allRepos = allRepos.concat(pageData);
          if (pageData.length < 100) break;
        }

        let totalStars = 0;
        let totalForks = 0;
        let totalOpenIssues = 0;
        const langCounts = new Map();

        const repositories = allRepos.map((repo) => {
          const stars = Number(repo.stargazers_count || 0);
          const forks = Number(repo.forks_count || 0);
          const openIssues = Number(repo.open_issues_count || 0);
          totalStars += stars;
          totalForks += forks;
          totalOpenIssues += openIssues;
          if (repo.language) {
            langCounts.set(repo.language, (langCounts.get(repo.language) || 0) + 1);
          }
          return {
            name: repo.name || '',
            fullName: repo.full_name || `${resolvedLogin}/${repo.name || ''}`,
            description: repo.description || '',
            stars,
            forks,
            watchers: Number(repo.watchers_count || stars || 0),
            openIssues,
            isFork: Boolean(repo.fork),
            language: repo.language || '',
            defaultBranch: repo.default_branch || 'main',
            topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 6) : [],
            updatedAt: repo.updated_at || repo.pushed_at || '',
            createdAt: repo.created_at || '',
            url: sanitizeHttpUrl(repo.html_url, `https://github.com/${resolvedLogin}`),
            homepage: repo.homepage ? sanitizeHttpUrl(repo.homepage, '') : ''
          };
        });

        const topLanguages = Array.from(langCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([name, count]) => ({ name, count }));

        let recentCommits = [];
        let eventCount = 0;
        try {
          const evRes = await fetch(`https://api.github.com/users/${encodeURIComponent(resolvedLogin)}/events/public?per_page=100`, { headers });
          if (evRes.ok) {
            const events = await evRes.json();
            if (Array.isArray(events)) {
              eventCount = events.length;
              events.forEach((ev) => {
                if (ev && ev.type === 'PushEvent' && ev.payload && Array.isArray(ev.payload.commits)) {
                  const repoName = ev.repo?.name || '';
                  const branch = String(ev.payload.ref || '').replace(/^refs\/heads\//, '');
                  ev.payload.commits.forEach((c) => {
                    if (recentCommits.length < 40) {
                      const sha = c.sha || '';
                      recentCommits.push({
                        sha,
                        shortSha: sha.slice(0, 7),
                        message: String(c.message || '').split('\n')[0] || 'Commit update',
                        repo: repoName,
                        branch,
                        author: c.author?.name || resolvedLogin,
                        timestamp: ev.created_at || '',
                        url: repoName && sha ? `https://github.com/${repoName}/commit/${sha}` : `https://github.com/${resolvedLogin}`
                      });
                    }
                  });
                }
              });
            }
          }
        } catch (_) {}

        // If public events aged out (>90d) or have few commits, pull latest commits from top non-empty repos
        if (recentCommits.length < 5 && repositories.length > 0) {
          const candidateRepos = repositories
            .filter((r) => r.fullName)
            .sort((a, b) => Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0))
            .slice(0, 3);
          const extraBatches = await Promise.all(candidateRepos.map((r) => fetchRepoCommits(r.fullName)));
          const seenSha = new Set(recentCommits.map((c) => c.sha).filter(Boolean));
          extraBatches.flat().forEach((c) => {
            if (c && (!c.sha || !seenSha.has(c.sha))) {
              if (c.sha) seenSha.add(c.sha);
              recentCommits.push(c);
            }
          });
          recentCommits.sort((a, b) => (Date.parse(b.timestamp || 0) || 0) - (Date.parse(a.timestamp || 0) || 0));
          recentCommits = recentCommits.slice(0, 40);
        }

        const publicRepos = Number(profile?.public_repos ?? repositories.length ?? 0);
        const followers = Number(profile?.followers || 0);
        const following = Number(profile?.following || 0);
        const publicGists = Number(profile?.public_gists || 0);

        let tier = existingStats?.tier || 'Developer';
        if (totalStars >= 500) tier = 'Legend';
        else if (totalStars >= 50 || publicRepos >= 20) tier = 'Senior';
        else if (totalStars >= 5 || publicRepos >= 5) tier = 'Builder';

        const merged = {
          ...(existingStats || {}),
          username: resolvedLogin,
          profileUrl: sanitizeHttpUrl(profile?.html_url, `https://github.com/${resolvedLogin}`),
          bio: profile?.bio || existingStats?.bio || '',
          company: profile?.company || existingStats?.company || '',
          location: profile?.location || existingStats?.location || '',
          blog: profile?.blog ? sanitizeHttpUrl(profile.blog, '') : (existingStats?.blog || ''),
          joinedAt: profile?.created_at || existingStats?.joinedAt || '',
          publicRepos,
          publicGists,
          totalStars,
          totalForks,
          totalOpenIssues,
          totalContributions: Math.max(Number(existingStats?.totalContributions || 0), eventCount, recentCommits.length),
          followers,
          following,
          tier,
          topLanguages,
          repositories,
          recentCommits,
          syncedAt: new Date().toISOString()
        };

        _profileCache.set(cleanUser.toLowerCase(), { ts: Date.now(), data: merged });
        return merged;
      } catch (_) {
        return existingStats || null;
      } finally {
        _inFlightProfile.delete(cleanUser.toLowerCase());
      }
    })();

    _inFlightProfile.set(cleanUser.toLowerCase(), work);
    return work;
  }

  function renderInto(containerEl, userObj, options = {}) {
    if (!containerEl) return;
    injectStyles();

    if (!isDeveloperAccount(userObj)) {
      containerEl.innerHTML = '';
      containerEl.style.display = 'none';
      return;
    }

    containerEl.style.display = '';
    const ghUser = resolveGitHubUsername(userObj) || 'developer';
    const rawStats = userObj.githubStats || {};
    const liveHydrate = options.liveHydrate !== false;
    const state = {
      stats: {
        username: ghUser,
        profileUrl: sanitizeHttpUrl(userObj.githubProfileUrl || rawStats.profileUrl, `https://github.com/${ghUser}`),
        publicRepos: Number(rawStats.publicRepos || (Array.isArray(rawStats.repositories) ? rawStats.repositories.length : 0)),
        publicGists: Number(rawStats.publicGists || 0),
        totalStars: Number(rawStats.totalStars || 0),
        totalForks: typeof rawStats.totalForks === 'number'
          ? rawStats.totalForks
          : (Array.isArray(rawStats.repositories) ? rawStats.repositories.reduce((sum, r) => sum + Number(r?.forks || 0), 0) : 0),
        totalOpenIssues: Number(rawStats.totalOpenIssues || 0),
        totalContributions: Number(rawStats.totalContributions || 0),
        followers: Number(rawStats.followers || 0),
        following: Number(rawStats.following || 0),
        tier: rawStats.tier || 'Developer',
        bio: rawStats.bio || '',
        company: rawStats.company || '',
        location: rawStats.location || '',
        joinedAt: rawStats.joinedAt || '',
        topLanguages: Array.isArray(rawStats.topLanguages) ? rawStats.topLanguages : [],
        repositories: Array.isArray(rawStats.repositories) ? rawStats.repositories : [],
        recentCommits: Array.isArray(rawStats.recentCommits) ? rawStats.recentCommits : []
      },
      tab: options.defaultTab || 'repos',
      search: '',
      filter: 'all', // 'all' | 'sources' | 'forks'
      sort: 'updated', // 'updated' | 'stars' | 'forks'
      loading: false
    };

    const token = String(Date.now()) + '_' + Math.random().toString(36).slice(2, 7);
    containerEl._nexDevToken = token;

    function getFilteredRepos() {
      let list = Array.isArray(state.stats.repositories) ? state.stats.repositories.slice() : [];
      if (state.tab === 'forks' || state.filter === 'forks') {
        list = list.filter((r) => r && (r.isFork || Number(r.forks || 0) > 0));
      } else if (state.filter === 'sources') {
        list = list.filter((r) => r && !r.isFork);
      }
      if (state.search) {
        const q = state.search.toLowerCase();
        list = list.filter((r) => {
          const hay = `${r.name || ''} ${r.description || ''} ${r.language || ''}`.toLowerCase();
          return hay.includes(q);
        });
      }
      if (state.sort === 'stars') {
        list.sort((a, b) => Number(b.stars || 0) - Number(a.stars || 0));
      } else if (state.sort === 'forks') {
        list.sort((a, b) => Number(b.forks || 0) - Number(a.forks || 0));
      } else {
        list.sort((a, b) => (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0));
      }
      return list;
    }

    function buildReposHtml(repos) {
      if (!repos || repos.length === 0) {
        if (state.loading) {
          return '<div class="nex-devp-empty"><i class="fa-solid fa-spinner fa-spin"></i> Loading GitHub repositories...</div>';
        }
        return '<div class="nex-devp-empty">No matching repositories found.</div>';
      }
      return repos.map((r) => {
        const repoUrl = sanitizeHttpUrl(r.url, state.stats.profileUrl);
        const fullName = r.fullName || `${state.stats.username}/${r.name || ''}`;
        const langDot = r.language ? `<span class="nex-devp-lang-dot" style="background:${getLanguageColor(r.language)};"></span>` : '';
        const updatedTxt = r.updatedAt ? formatRelativeTime(r.updatedAt) : '';
        return `
          <div class="nex-devp-repo-card" data-repo-full="${escapeHtml(fullName)}">
            <div class="nex-devp-repo-top">
              <div class="nex-devp-repo-name-wrap">
                <a href="${escapeHtml(repoUrl)}" target="_blank" rel="noopener" class="nex-devp-repo-name">
                  <i class="fa-solid fa-book-bookmark"></i> ${escapeHtml(r.name || 'repository')}
                </a>
                ${r.isFork
                  ? '<span class="nex-devp-badge-fork"><i class="fa-solid fa-code-fork"></i> Fork</span>'
                  : '<span class="nex-devp-badge-source">Source</span>'}
              </div>
              <a href="${escapeHtml(repoUrl)}" target="_blank" rel="noopener" class="nex-devp-gh-link" title="Open on GitHub" style="font-size:11px;">
                <i class="fa-solid fa-arrow-up-right-from-square"></i>
              </a>
            </div>
            ${r.description ? `<div class="nex-devp-repo-desc">${escapeHtml(r.description)}</div>` : ''}
            <div class="nex-devp-repo-stats">
              ${r.language ? `<span>${langDot}${escapeHtml(r.language)}</span>` : ''}
              <span title="Stars"><i class="fa-solid fa-star" style="color:#fbbf24;"></i> ${formatCompactNum(r.stars || 0)}</span>
              <span title="Forks"><i class="fa-solid fa-code-branch" style="color:#c084fc;"></i> ${formatCompactNum(r.forks || 0)}</span>
              ${typeof r.openIssues === 'number' ? `<span title="Open Issues"><i class="fa-regular fa-circle-dot" style="color:#38bdf8;"></i> ${formatCompactNum(r.openIssues)}</span>` : ''}
              ${r.defaultBranch ? `<span title="Default Branch"><i class="fa-solid fa-code-commit"></i> ${escapeHtml(r.defaultBranch)}</span>` : ''}
              ${updatedTxt ? `<span title="Last Updated">Updated ${escapeHtml(updatedTxt)}</span>` : ''}
              <button type="button" class="nex-devp-repo-commits-btn" data-action="toggle-commits" data-repo="${escapeHtml(fullName)}">
                <i class="fa-solid fa-code-commit"></i> <span>Commits</span>
              </button>
            </div>
            <div class="nex-devp-repo-commit-drawer" style="display:none;"></div>
          </div>
        `;
      }).join('');
    }

    function buildCommitsHtml(commits) {
      if (!commits || commits.length === 0) {
        if (state.loading) {
          return '<div class="nex-devp-empty"><i class="fa-solid fa-spinner fa-spin"></i> Loading recent commits from GitHub...</div>';
        }
        return '<div class="nex-devp-empty">No recent commits cached yet. Open any repository above and click Commits to load its commit log.</div>';
      }
      return commits.map((c) => {
        const commitUrl = sanitizeHttpUrl(c.url, state.stats.profileUrl);
        const rel = formatRelativeTime(c.timestamp);
        return `
          <div class="nex-devp-commit-item">
            <a href="${escapeHtml(commitUrl)}" target="_blank" rel="noopener" class="nex-devp-sha">${escapeHtml(c.shortSha || (c.sha || '').slice(0, 7) || 'commit')}</a>
            <div class="nex-devp-commit-body">
              <div class="nex-devp-commit-msg">${escapeHtml(c.message || 'Commit update')}</div>
              <div class="nex-devp-commit-meta">
                ${c.repo ? `<span><i class="fa-solid fa-book"></i> ${escapeHtml(c.repo)}</span>` : ''}
                ${c.branch ? `<span><i class="fa-solid fa-code-branch"></i> ${escapeHtml(c.branch)}</span>` : ''}
                ${c.author ? `<span><i class="fa-regular fa-user"></i> ${escapeHtml(c.author)}</span>` : ''}
                ${rel ? `<span><i class="fa-regular fa-clock"></i> ${escapeHtml(rel)}</span>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    function draw() {
      if (containerEl._nexDevToken !== token) return;
      const st = state.stats;
      const allRepos = Array.isArray(st.repositories) ? st.repositories : [];
      const forksCount = allRepos.filter((r) => r && (r.isFork || Number(r.forks || 0) > 0)).length;
      const commits = Array.isArray(st.recentCommits) ? st.recentCommits : [];
      const shownRepos = getFilteredRepos();

      const metaItems = [];
      if (st.company) metaItems.push(`<span><i class="fa-solid fa-building"></i> ${escapeHtml(st.company)}</span>`);
      if (st.location) metaItems.push(`<span><i class="fa-solid fa-location-dot"></i> ${escapeHtml(st.location)}</span>`);
      if (st.joinedAt) {
        const yr = new Date(st.joinedAt).getFullYear();
        if (yr > 2005) metaItems.push(`<span><i class="fa-regular fa-calendar"></i> GitHub since ${yr}</span>`);
      }

      const langsHtml = Array.isArray(st.topLanguages) && st.topLanguages.length > 0
        ? `<div class="nex-devp-langs">${st.topLanguages.map((l) => `
            <span class="nex-devp-lang-pill">
              <span class="nex-devp-lang-dot" style="background:${getLanguageColor(l.name)};"></span>
              <span>${escapeHtml(l.name)} (${Number(l.count || 0)})</span>
            </span>`).join('')}</div>`
        : '';

      const isRepoTab = state.tab === 'repos' || state.tab === 'forks';

      containerEl.innerHTML = `
        <div class="nex-devp-card ${options.compact ? 'is-compact' : ''}">
          <div class="nex-devp-header">
            <div class="nex-devp-ident">
              <div class="nex-devp-gh-icon"><i class="fa-brands fa-github"></i></div>
              <div class="nex-devp-ident-text">
                <div class="nex-devp-title-row">
                  <span class="nex-devp-title">GitHub Developer Profile</span>
                  <span class="nex-devp-tier-pill"><i class="fa-solid fa-code"></i> ${escapeHtml(st.tier || 'Developer')}</span>
                </div>
                <div class="nex-devp-subline">
                  <a href="${escapeHtml(st.profileUrl)}" target="_blank" rel="noopener" class="nex-devp-gh-link">
                    @${escapeHtml(st.username)} <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:10px;"></i>
                  </a>
                  ${st.loading ? '<span><i class="fa-solid fa-spinner fa-spin"></i> Syncing live GitHub...</span>' : ''}
                </div>
              </div>
            </div>
            <button type="button" class="nex-devp-refresh-btn" data-action="refresh" title="Sync latest repos, commits & forks from GitHub">
              <i class="fa-solid fa-rotate ${state.loading ? 'fa-spin' : ''}"></i> <span>Sync</span>
            </button>
          </div>

          ${(st.bio || metaItems.length > 0) ? `
            <div class="nex-devp-meta-strip">
              ${st.bio ? `<span style="flex-basis:100%;color:#e2e8f0;">${escapeHtml(st.bio)}</span>` : ''}
              ${metaItems.join('')}
            </div>` : ''}

          <div class="nex-devp-kpi-grid">
            <div class="nex-devp-kpi">
              <div class="nex-devp-kpi-val" style="color:#38bdf8;"><i class="fa-solid fa-book-bookmark"></i> ${formatCompactNum(st.publicRepos)}</div>
              <div class="nex-devp-kpi-lbl">Repositories</div>
            </div>
            <div class="nex-devp-kpi">
              <div class="nex-devp-kpi-val" style="color:#fbbf24;"><i class="fa-solid fa-star"></i> ${formatCompactNum(st.totalStars)}</div>
              <div class="nex-devp-kpi-lbl">Total Stars</div>
            </div>
            <div class="nex-devp-kpi">
              <div class="nex-devp-kpi-val" style="color:#c084fc;"><i class="fa-solid fa-code-branch"></i> ${formatCompactNum(st.totalForks)}</div>
              <div class="nex-devp-kpi-lbl">Total Forks</div>
            </div>
            <div class="nex-devp-kpi">
              <div class="nex-devp-kpi-val" style="color:#34d399;"><i class="fa-solid fa-code-commit"></i> ${formatCompactNum(Math.max(commits.length, st.totalContributions || 0))}</div>
              <div class="nex-devp-kpi-lbl">Commits / Activity</div>
            </div>
            <div class="nex-devp-kpi">
              <div class="nex-devp-kpi-val" style="color:#e2e8f0;"><i class="fa-solid fa-users"></i> ${formatCompactNum(st.followers)}</div>
              <div class="nex-devp-kpi-lbl">Followers (${formatCompactNum(st.following)} following)</div>
            </div>
            <div class="nex-devp-kpi">
              <div class="nex-devp-kpi-val" style="color:#fb7185;"><i class="fa-solid fa-file-code"></i> ${formatCompactNum(st.publicGists)}</div>
              <div class="nex-devp-kpi-lbl">Public Gists</div>
            </div>
          </div>

          ${langsHtml}

          <div class="nex-devp-tabs" role="tablist">
            <button type="button" class="nex-devp-tab ${state.tab === 'repos' ? 'active' : ''}" data-tab="repos">
              <i class="fa-solid fa-folder-open"></i> Repos (${allRepos.length})
            </button>
            <button type="button" class="nex-devp-tab ${state.tab === 'commits' ? 'active' : ''}" data-tab="commits">
              <i class="fa-solid fa-code-commit"></i> Commits (${commits.length})
            </button>
            <button type="button" class="nex-devp-tab ${state.tab === 'forks' ? 'active' : ''}" data-tab="forks">
              <i class="fa-solid fa-code-branch"></i> Forks (${forksCount})
            </button>
          </div>

          ${isRepoTab ? `
            <div class="nex-devp-toolbar">
              <input type="text" class="nex-devp-search" placeholder="Search repositories or language..." value="${escapeHtml(state.search)}" aria-label="Search repositories">
              <select class="nex-devp-sort" aria-label="Sort repositories">
                <option value="updated" ${state.sort === 'updated' ? 'selected' : ''}>Recently Updated</option>
                <option value="stars" ${state.sort === 'stars' ? 'selected' : ''}>Most Stars</option>
                <option value="forks" ${state.sort === 'forks' ? 'selected' : ''}>Most Forks</option>
              </select>
            </div>
            <div class="nex-devp-list">${buildReposHtml(shownRepos)}</div>
          ` : `
            <div class="nex-devp-list">${buildCommitsHtml(commits)}</div>
          `}
        </div>
      `;

      // Bind interactive controls
      containerEl.querySelectorAll('.nex-devp-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.tab = btn.getAttribute('data-tab') || 'repos';
          draw();
        });
      });

      const searchInput = containerEl.querySelector('.nex-devp-search');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          state.search = e.target.value || '';
          const listEl = containerEl.querySelector('.nex-devp-list');
          if (listEl) listEl.innerHTML = buildReposHtml(getFilteredRepos());
          bindCommitButtons();
        });
      }

      const sortSel = containerEl.querySelector('.nex-devp-sort');
      if (sortSel) {
        sortSel.addEventListener('change', (e) => {
          state.sort = e.target.value || 'updated';
          draw();
        });
      }

      const refreshBtn = containerEl.querySelector('[data-action="refresh"]');
      if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
          runHydrate(true);
        });
      }

      function bindCommitButtons() {
        containerEl.querySelectorAll('[data-action="toggle-commits"]').forEach((btn) => {
          if (btn.dataset.bound === 'true') return;
          btn.dataset.bound = 'true';
          btn.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            const card = btn.closest('.nex-devp-repo-card');
            const drawer = card ? card.querySelector('.nex-devp-repo-commit-drawer') : null;
            const fullName = btn.getAttribute('data-repo');
            if (!drawer || !fullName) return;

            if (drawer.style.display !== 'none') {
              drawer.style.display = 'none';
              return;
            }
            drawer.style.display = 'flex';
            drawer.innerHTML = '<div style="font-size:11px;color:#94a3b8;"><i class="fa-solid fa-spinner fa-spin"></i> Fetching commits...</div>';
            const repoCommits = await fetchRepoCommits(fullName);
            if (containerEl._nexDevToken !== token) return;
            drawer.innerHTML = repoCommits.length > 0
              ? buildCommitsHtml(repoCommits)
              : '<div style="font-size:11px;color:#94a3b8;">No commits returned for this repository.</div>';
          });
        });
      }
      bindCommitButtons();
    }

    async function runHydrate(forceRefresh) {
      if (!ghUser || ghUser === 'developer') return;
      state.loading = true;
      draw();
      const hydrated = await hydrateDeveloperStats(ghUser, state.stats, { forceRefresh });
      if (containerEl._nexDevToken !== token) return;
      state.loading = false;
      if (hydrated) {
        state.stats = hydrated;
      }
      draw();
    }

    draw();

    // Auto-hydrate if cached data is missing full fork totals, commits, or full repo list
    const needsEnrich =
      liveHydrate &&
      ghUser &&
      ghUser !== 'developer' &&
      (
        state.stats.repositories.length === 0 ||
        (state.stats.publicRepos > state.stats.repositories.length) ||
        !Array.isArray(state.stats.recentCommits) ||
        state.stats.recentCommits.length === 0 ||
        typeof rawStats.totalForks !== 'number'
      );
    if (needsEnrich) {
      runHydrate(false);
    }
  }

  global.NexGitHubPortfolio = {
    isDeveloperAccount,
    resolveGitHubUsername,
    hydrateDeveloperStats,
    fetchRepoCommits,
    renderInto
  };
})(window);
