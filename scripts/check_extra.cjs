const fs = require('fs');
const path = require('path');

const checkList = [
  'presence', 'escrow_contracts', 'nexbot_configs', 'security_scan_logs', 
  'quarantine_vault', 'call_sessions', 'tokens', 'vip_licenses', 
  'tokenTransactions', 'paymentHistory', 'dead_drops', 'scheduled_messages', 
  'spamReports', 'groupCalls'
];

function searchDir(dir) {
  const hits = {};
  checkList.forEach(k => hits[k] = []);
  
  function walk(current) {
    const files = fs.readdirSync(current);
    for (const f of files) {
      if (['node_modules', 'dist', '.vercel', '.git', 'android'].includes(f)) continue;
      const full = path.join(current, f);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        walk(full);
      } else if (f.endsWith('.js') || f.endsWith('.html')) {
        const content = fs.readFileSync(full, 'utf8');
        checkList.forEach(k => {
          const regex = new RegExp(`collection\\([^)]*['"\`]${k}['"\`]`, 'g');
          if (regex.test(content)) {
            hits[k].push(full);
          }
        });
      }
    }
  }
  walk(dir);
  return hits;
}

const res = searchDir('.');
for (const [k, v] of Object.entries(res)) {
  console.log(`${k}: ${v.length} references ${v.length > 0 ? '(' + v.map(p => path.basename(p)).join(', ') + ')' : ''}`);
}
