const fs = require('fs');

let code = fs.readFileSync('chat.js', 'utf8');
const norm = str => str.replace(/\r\n/g, '\n');
let normCode = norm(code);

const target3 = `if (chatDetailView) {
    chatDetailView.style.setProperty('display', 'flex', 'important');
if (!chatDetailView.classList.contains('has-custom-wallpaper')) {
      chatDetailView.style.setProperty('background', '#0f0a1e', 'important');
    } else {
      chatDetailView.style.removeProperty('background');
chatDetailView.style.removeProperty('background-color');
    }`;

const replace3 = `if (chatDetailView) {
    chatDetailView.style.setProperty('display', 'flex', 'important');
    const hasWp = chatDetailView.classList.contains('has-custom-wallpaper') ||
      Boolean(localStorage.getItem(\`chat_bg_\${currentChatUser}\`)) ||
      Boolean(localStorage.getItem('nexchat_background'));
    if (hasWp) {
      chatDetailView.classList.add('has-custom-wallpaper', 'chat-background');
      chatDetailView.style.removeProperty('background');
      chatDetailView.style.removeProperty('background-color');
      const curWp = localStorage.getItem(\`chat_bg_\${currentChatUser}\`) || localStorage.getItem('nexchat_background');
      if (curWp && typeof applyActiveWallpaper === 'function') applyActiveWallpaper(curWp);
    } else {
      chatDetailView.style.setProperty('background', '#0f0a1e', 'important');
    }`;

if (normCode.includes(norm(target3))) {
  normCode = normCode.replace(norm(target3), norm(replace3));
  fs.writeFileSync('chat.js', normCode, 'utf8');
  console.log('Target 3 successfully patched!');
} else {
  console.log('Target 3 still not matched');
}
