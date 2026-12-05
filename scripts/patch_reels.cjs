const fs = require('fs');

let html = fs.readFileSync('reels.html', 'utf8');
const norm = str => str.replace(/\r\n/g, '\n');
let normHtml = norm(html);

const target = `<body class="reels-body">
  <!-- Ambient Luxury Background Grid -->`;

const replacement = `<body class="reels-body">
  <!-- PERMANENT UNDER-DEVELOPMENT LOCK SCREEN (Full-Screen Blocking Overlay) -->
  <div id="reelsLockedScreenOverlay" style="position: fixed; inset: 0; z-index: 2147483647; background: radial-gradient(circle at center, #0c1527 0%, #040711 100%); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; text-align: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; pointer-events: all; user-select: none;">
    <div style="position: relative; width: 88px; height: 88px; border-radius: 50%; background: rgba(0, 255, 136, 0.08); border: 2px solid rgba(0, 255, 136, 0.45); display: flex; align-items: center; justify-content: center; font-size: 34px; color: #00ff88; margin-bottom: 24px; box-shadow: 0 0 50px rgba(0, 255, 136, 0.3);">
      <i class="fa-solid fa-lock"></i>
      <div style="position: absolute; inset: -8px; border-radius: 50%; border: 1px dashed rgba(0, 212, 255, 0.4); animation: spin 12s linear infinite;"></div>
    </div>
    <div style="display: inline-flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 800; letter-spacing: 3px; color: #00ff88; text-transform: uppercase; margin-bottom: 14px; background: rgba(0, 255, 136, 0.1); padding: 6px 16px; border-radius: 9999px; border: 1px solid rgba(0, 255, 136, 0.3);">
      <span style="width: 7px; height: 7px; border-radius: 50%; background: #00ff88; box-shadow: 0 0 10px #00ff88;"></span>
      PLATFORM NOTICE
    </div>
    <h1 style="font-size: clamp(26px, 5.5vw, 40px); font-weight: 800; color: #ffffff; margin: 0 0 14px 0; letter-spacing: -0.5px;">
      Coming Soon Under Development
    </h1>
    <p style="font-size: 15px; color: #94a3b8; max-width: 460px; line-height: 1.6; margin: 0 0 32px 0;">
      CamShot Video Reels is currently locked for scheduled infrastructure enhancements and core system development. All reel feeds and uploads are temporarily quarantined.
    </p>
    <a href="chat.html" style="display: inline-flex; align-items: center; gap: 10px; background: linear-gradient(135deg, #00ff88, #00d4ff); color: #050811; font-weight: 800; font-size: 14px; padding: 13px 28px; border-radius: 14px; text-decoration: none; box-shadow: 0 4px 24px rgba(0, 255, 136, 0.35); transition: transform 0.2s;">
      <i class="fa-solid fa-arrow-left"></i> Return to NEXCHAT
    </a>
  </div>
  <script>
    document.addEventListener('DOMContentLoaded', () => {
      document.querySelectorAll('video, audio').forEach(el => {
        try { el.pause(); el.src = ''; } catch (_) {}
      });
    });
  </script>

  <!-- Ambient Luxury Background Grid -->`;

if (normHtml.includes(norm(target))) {
  normHtml = normHtml.replace(norm(target), norm(replacement));
  fs.writeFileSync('reels.html', normHtml, 'utf8');
  console.log('reels.html successfully patched with permanent Coming Soon Under Development lock overlay!');
} else {
  console.log('Target not found in reels.html');
}
