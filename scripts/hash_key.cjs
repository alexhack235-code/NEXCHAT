const crypto = require('crypto');

const pass = process.env.NEXCHAT_PASSPHRASE || process.argv.slice(2).join(' ');
if (!pass) {
  console.error('Usage: NEXCHAT_PASSPHRASE="<passphrase>" node scripts/hash_key.cjs  OR  node scripts/hash_key.cjs "<passphrase>"');
  process.exit(1);
}
const hash = crypto.createHash('sha256').update(pass, 'utf8').digest('hex');
console.log('COMPUTED_HASH:', hash);
