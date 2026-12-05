const fs = require('fs');

const html = fs.readFileSync('chat.html', 'utf8').split('\n');
console.log('Searching chat.html for core elements:');
html.forEach((l, i) => {
  if (l.includes('class="chat-main') || l.includes('class="sidebar') || l.includes('id="sidebar') || l.includes('class="chat-area') || l.includes('id="chatArea') || l.includes('class="top-header')) {
    console.log(`Line ${i + 1}: ${l.trim().slice(0, 80)}`);
  }
});
