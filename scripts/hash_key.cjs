const crypto = require('crypto');
const pass = 'IAM.THE.UNKOWN.NEXCHAT.DEV.BACKEND.enc"statics"ATOMICDEVELOPER16@$00101110 01100101 01101110 01100011 00100000.move eax, rbx';
const hash = crypto.createHash('sha256').update(pass, 'utf8').digest('hex');
console.log('COMPUTED_HASH:', hash);
