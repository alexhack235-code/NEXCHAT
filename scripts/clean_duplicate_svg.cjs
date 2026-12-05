const fs = require('fs');

let code = fs.readFileSync('chat.js', 'utf8');
const norm = str => str.replace(/\r\n/g, '\n');
let normCode = norm(code);

const duplicateBlock = `    if (messagesArea) {
      messagesArea.classList.add('has-custom-wallpaper', 'chat-background');
      messagesArea.style.removeProperty('background');
      messagesArea.style.setProperty('background-image', 'none', 'important');
      messagesArea.style.setProperty('background-color', 'rgba(6, 10, 20, 0.40)', 'important');
    }
    const isSvg = String(imageUrl).startsWith('data:image/svg');
    const bgSize = isSvg ? 'auto' : '100% 100%';
    const bgRepeat = isSvg ? 'repeat' : 'no-repeat';
if (app) {
      app.style.backgroundImage = \`url('\${imageUrl}')\`;
app.style.backgroundSize = bgSize;
app.style.backgroundPosition = 'center center';
app.style.backgroundRepeat = bgRepeat;
app.style.backgroundColor = 'transparent';
app.setAttribute('data-custom-bg', 'true');
    }
if (chatDetail) {
      chatDetail.style.backgroundImage = \`url('\${imageUrl}')\`;
chatDetail.style.backgroundSize = bgSize;
chatDetail.style.backgroundPosition = 'center center';
chatDetail.style.backgroundRepeat = bgRepeat;
chatDetail.style.backgroundColor = 'transparent';
chatDetail.classList.add('has-custom-wallpaper');
if (isSvg) chatDetail.setAttribute('data-wallpaper-type', 'svg');
else chatDetail.removeAttribute('data-wallpaper-type');
    }
if (messagesArea) {
      messagesArea.classList.add('has-custom-wallpaper');
messagesArea.style.backgroundImage = 'none';
messagesArea.style.backgroundColor = 'rgba(6, 9, 18, 0.35)';
    }
updateBackgroundPreview(imageUrl);`;

const cleanBlock = `    if (messagesArea) {
      messagesArea.classList.add('has-custom-wallpaper', 'chat-background');
      messagesArea.style.removeProperty('background');
      messagesArea.style.setProperty('background-image', 'none', 'important');
      messagesArea.style.setProperty('background-color', 'rgba(6, 10, 20, 0.40)', 'important');
    }
    updateBackgroundPreview(cleanUrl);`;

if (normCode.includes(norm(duplicateBlock))) {
  normCode = normCode.replace(norm(duplicateBlock), norm(cleanBlock));
  fs.writeFileSync('chat.js', normCode, 'utf8');
  console.log('Duplicate block removed successfully from chat.js!');
} else {
  console.log('Duplicate block not found in chat.js');
}
