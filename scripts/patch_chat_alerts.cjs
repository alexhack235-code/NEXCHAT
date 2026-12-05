const fs = require('fs');

let html = fs.readFileSync('chat.html', 'utf8');
const norm = str => str.replace(/\r\n/g, '\n');
let normHtml = norm(html);

// 1. In mobile-header-actions, add mobileAlertsBtn right between search and menu
const target1 = `<button id="mobileSearchBtn" class="header-icon-btn mobile-action-btn" title="Search Chats" onclick="if(window.openSearch) window.openSearch();">
            <i class="fa-solid fa-magnifying-glass"></i>
          </button>
          <button id="mobileMenuBtn"`;

const replace1 = `<button id="mobileAlertsBtn" class="header-icon-btn mobile-action-btn" title="Alerts & Announcements" onclick="if(window.handleNavigation) window.handleNavigation('announcements');" style="font-size: 12px; width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; position: relative; color: #94a3b8;" aria-label="Alerts">
            <i class="fa-solid fa-bell"></i>
            <span class="nav-status-beacon" id="mobileAlertsBeacon" style="display: none; background: #00ff88; width: 6px; height: 6px; position: absolute; top: 4px; right: 4px; border-radius: 50%;"></span>
          </button>
          <button id="mobileSearchBtn" class="header-icon-btn mobile-action-btn" title="Search Chats" onclick="if(window.openSearch) window.openSearch();">
            <i class="fa-solid fa-magnifying-glass"></i>
          </button>
          <button id="mobileMenuBtn"`;

// 2. In chatSearchContainer pill wrapper, add trailing small alert icon
const target2 = `<input type="text" id="searchInput" class="search-bar chat-search-pill-input" placeholder="Search chats or ask ChronEX AI..." autocomplete="off" />
          </div>`;

const replace2 = `<input type="text" id="searchInput" class="search-bar chat-search-pill-input" placeholder="Search chats or ask ChronEX AI..." autocomplete="off" />
            <button type="button" id="chatSearchAlertsBtn" class="chat-search-pill-alert-btn" title="System Alerts & Announcements" onclick="if(window.handleNavigation) window.handleNavigation('announcements');" style="background: none; border: none; color: #94a3b8; font-size: 11px; cursor: pointer; padding: 4px 8px; display: inline-flex; align-items: center; justify-content: center; position: relative;" aria-label="Alerts">
              <i class="fa-solid fa-bell"></i>
              <span class="nav-status-beacon" id="searchAlertsBeacon" style="display: none; background: #00ff88; width: 5px; height: 5px; position: absolute; top: 3px; right: 4px; border-radius: 50%;"></span>
            </button>
          </div>`;

let patched = 0;
if (normHtml.includes(norm(target1))) {
  normHtml = normHtml.replace(norm(target1), norm(replace1));
  patched++;
} else {
  console.log('Target 1 not found');
}

if (normHtml.includes(norm(target2))) {
  normHtml = normHtml.replace(norm(target2), norm(replace2));
  patched++;
} else {
  console.log('Target 2 not found');
}

console.log('chat.html patched:', patched, 'times');
if (patched > 0) {
  fs.writeFileSync('chat.html', normHtml, 'utf8');
}
