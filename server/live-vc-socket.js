/**
 * NEXCHAT - ChronEX Live VC Socket.IO Relay Server
 * Module: server/live-vc-socket.js
 * 
 * Flow:
 * 1. Client emits 'join-live-vc' with speakLang and hearLang.
 * 2. Client speaks -> emits 'voice-chunk' with raw transcript in speakLang.
 * 3. Server relays translation -> emits 'translated-voice' to peers in their individual hearLang.
 * 4. WebRTC peer signaling for low-latency P2P audio streaming.
 * 
 * STRICT COMPLIANCE:
 * - Strictly 0 Unicode emojis (FontAwesome 6 glyphs or text only).
 * - Pure Windows CRLF line endings.
 */

const https = require('https');
const crypto = require('crypto');

// Room State: roomId -> Map<socketId, participantData>
const liveVcRooms = new Map();

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'nexchat-47326';
let cachedFirebaseApiKey = process.env.FIREBASE_API_KEY || '';

async function getFirebaseApiKey() {
  if (cachedFirebaseApiKey) return cachedFirebaseApiKey;
  try {
    const mod = await import('../firebase-public-config.js');
    if (mod?.firebaseConfig?.apiKey) {
      cachedFirebaseApiKey = String(mod.firebaseConfig.apiKey);
      return cachedFirebaseApiKey;
    }
  } catch (_) {}
  return '';
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function verifyHs256Jwt(token) {
  const secret = process.env.JWT_SECRET;
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch (_) {
    return null;
  }
  if (!header || header.alg !== 'HS256') return null;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${parts[0]}.${parts[1]}`)
    .digest('base64url');
  if (!timingSafeEqualStr(parts[2], expectedSig)) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.exp && Number(payload.exp) < nowSec) return null;
  const uid = String(payload.uid || payload.sub || '').trim();
  if (!uid) return null;
  return { uid, email: payload.email || null, claims: payload };
}

function verifyFirebaseIdTokenString(token) {
  return new Promise(async (resolve) => {
    if (typeof token !== 'string' || token.length < 20) return resolve(null);
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return resolve(null);
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      const alg = String(header?.alg || '').toLowerCase();
      if (!alg || alg === 'none' || alg.startsWith('hs')) return resolve(null);
      const nowSec = Math.floor(Date.now() / 1000);
      if (payload.exp && Number(payload.exp) < nowSec) return resolve(null);
      if (payload.aud && payload.aud !== FIREBASE_PROJECT_ID) return resolve(null);
      if (payload.iss && payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return resolve(null);
      if (payload.sub !== undefined && !String(payload.sub).trim()) return resolve(null);
    } catch (_) {
      return resolve(null);
    }

    const apiKey = await getFirebaseApiKey();
    if (!apiKey) return resolve(null);

    const body = JSON.stringify({ idToken: token });
    const req = https.request(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: 5000
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          if (res.statusCode !== 200) return resolve(null);
          try {
            const parsed = JSON.parse(raw);
            const user = parsed?.users?.[0];
            if (user?.localId) {
              return resolve({
                uid: String(user.localId),
                email: user.email || null,
                emailVerified: Boolean(user.emailVerified)
              });
            }
          } catch (_) {}
          resolve(null);
        });
      }
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.write(body);
    req.end();
  });
}

async function authenticateSocketHandshake(socket) {
  const preVerifiedUid = socket.data?.uid || socket.userId || socket.user?.uid || socket.user?.sub;
  if (preVerifiedUid) {
    return {
      uid: String(preVerifiedUid),
      user: socket.user || { uid: String(preVerifiedUid) }
    };
  }

  const authHeader = String(socket.handshake?.headers?.authorization || '');
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = String(
    socket.handshake?.auth?.token ||
    (bearerMatch ? bearerMatch[1] : '')
  ).trim();

  if (!token) return null;

  const jwtSession = verifyHs256Jwt(token);
  if (jwtSession) {
    return { uid: jwtSession.uid, user: jwtSession.claims };
  }

  const fbSession = await verifyFirebaseIdTokenString(token);
  if (fbSession) {
    return { uid: fbSession.uid, user: fbSession };
  }

  return null;
}

/**
 * Fast server-side translation helper via GTX endpoint (sub-150ms)
 */
async function translateText(text, targetLang) {
  if (!text || !targetLang || targetLang === 'en') return text;
  return new Promise((resolve) => {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
    https.get(url, (res) => {
      let rawData = '';
      res.on('data', chunk => { rawData += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(rawData);
          if (Array.isArray(parsed) && Array.isArray(parsed[0])) {
            const translated = parsed[0].map(item => item[0]).filter(Boolean).join('').trim();
            if (translated) return resolve(translated);
          }
        } catch (_) {}
        resolve(text);
      });
    }).on('error', () => {
      resolve(text);
    });
  });
}

function registerLiveVcSocketHandlers(io) {
  if (!io) return;

  if (typeof io.use === 'function') {
    io.use(async (socket, next) => {
      try {
        const session = await authenticateSocketHandshake(socket);
        if (!session || !session.uid) {
          return next(new Error('Authentication required for Live VC'));
        }
        socket.data = socket.data || {};
        socket.data.uid = session.uid;
        socket.userId = session.uid;
        socket.user = session.user;
        return next();
      } catch (_) {
        return next(new Error('Unauthorized Live VC session'));
      }
    });
  }

  io.on('connection', (socket) => {
    const verifiedUid = socket.data?.uid || socket.userId || socket.user?.uid || socket.user?.sub;
    if (!verifiedUid) {
      socket.emit('live-vc-error', { code: 'AUTH_REQUIRED', error: 'Authentication required' });
      socket.disconnect(true);
      return;
    }
    socket.data = socket.data || {};
    socket.data.uid = String(verifiedUid);

    console.log(`[ChronEX Live VC] Authenticated peer connected: ${socket.id} (uid=${socket.data.uid})`);

    // 1. Join Live VC Room (uid strictly bound to verified session socket.data.uid)
    socket.on('join-live-vc', ({ roomId, username, avatar, speakLang = 'en', hearLang = 'en' } = {}) => {
      if (!socket.data?.uid) return;
      if (typeof roomId !== 'string' || !roomId.trim() || roomId.length > 128) return;
      const cleanRoomId = roomId.trim();

      socket.join(cleanRoomId);

      if (!liveVcRooms.has(cleanRoomId)) {
        liveVcRooms.set(cleanRoomId, new Map());
      }

      const roomMap = liveVcRooms.get(cleanRoomId);
      const participant = {
        socketId: socket.id,
        uid: socket.data.uid,
        username: (typeof username === 'string' && username.trim()) ? username.trim().slice(0, 64) : 'User',
        avatar: (typeof avatar === 'string' && avatar.trim()) ? avatar.trim().slice(0, 512) : 'logo.jpg',
        speakLang: (typeof speakLang === 'string' && speakLang.trim()) ? speakLang.trim().slice(0, 16) : 'en',
        hearLang: (typeof hearLang === 'string' && hearLang.trim()) ? hearLang.trim().slice(0, 16) : 'en',
        isSpeaking: false,
        joinedAt: Date.now()
      };

      roomMap.set(socket.id, participant);

      // Broadcast updated participant roster to room
      const participantsList = Array.from(roomMap.values());
      io.to(cleanRoomId).emit('live-vc-roster', {
        roomId: cleanRoomId,
        participants: participantsList
      });

      console.log(`[ChronEX Live VC] User ${participant.username} (${participant.speakLang}->${participant.hearLang}) joined room ${cleanRoomId}`);
    });

    // 2. Client Speaks: Receives 'voice-chunk' -> Relays 'translated-voice'
    socket.on('voice-chunk', async (data) => {
      if (!socket.data?.uid) return;
      const { roomId, text, speakLang } = data || {};
      if (typeof roomId !== 'string' || !roomId.trim() || typeof text !== 'string' || !text.trim()) return;
      const cleanRoomId = roomId.trim();

      const roomMap = liveVcRooms.get(cleanRoomId);
      if (!roomMap || !roomMap.has(socket.id)) return;

      const sender = roomMap.get(socket.id);
      const senderUid = socket.data.uid;

      // Broadcast speaking status to show visualizer ring
      socket.to(cleanRoomId).emit('peer-speaking-state', {
        uid: senderUid,
        socketId: socket.id,
        isSpeaking: true
      });

      // Deliver translated voice / subtitles to each peer based on their unique hearLang
      for (const [peerSocketId, peer] of roomMap.entries()) {
        if (peerSocketId === socket.id) continue;

        let translated = text;
        const targetLang = peer.hearLang || 'en';

        if (sender.speakLang !== targetLang) {
          translated = await translateText(text, targetLang);
        }

        io.to(peerSocketId).emit('translated-voice', {
          senderId: senderUid,
          senderName: sender.username,
          originalText: text,
          speakLang: sender.speakLang || speakLang || 'en',
          targetLang,
          translatedText: translated,
          timestamp: Date.now()
        });
      }

      setTimeout(() => {
        socket.to(cleanRoomId).emit('peer-speaking-state', {
          uid: senderUid,
          socketId: socket.id,
          isSpeaking: false
        });
      }, 1500);
    });

    // 3. WebRTC Direct P2P Signaling (Offer, Answer, ICE Candidate)
    socket.on('webrtc-signal', ({ roomId, targetSocketId, signalData } = {}) => {
      if (!socket.data?.uid) return;
      if (typeof roomId !== 'string' || !roomId.trim()) return;
      const cleanRoomId = roomId.trim();
      const roomMap = liveVcRooms.get(cleanRoomId);
      if (!roomMap || !roomMap.has(socket.id)) return;

      if (targetSocketId) {
        if (!roomMap.has(targetSocketId)) return;
        io.to(targetSocketId).emit('webrtc-signal', {
          fromSocketId: socket.id,
          fromUid: socket.data.uid,
          signalData
        });
      } else {
        socket.to(cleanRoomId).emit('webrtc-signal', {
          fromSocketId: socket.id,
          fromUid: socket.data.uid,
          signalData
        });
      }
    });

    // 4. Update Language Preferences
    socket.on('update-live-vc-lang', ({ roomId, speakLang, hearLang } = {}) => {
      if (!socket.data?.uid || typeof roomId !== 'string' || !roomId.trim()) return;
      const cleanRoomId = roomId.trim();
      const roomMap = liveVcRooms.get(cleanRoomId);
      if (roomMap && roomMap.has(socket.id)) {
        const participant = roomMap.get(socket.id);
        if (typeof speakLang === 'string' && speakLang.trim()) participant.speakLang = speakLang.trim().slice(0, 16);
        if (typeof hearLang === 'string' && hearLang.trim()) participant.hearLang = hearLang.trim().slice(0, 16);
        io.to(cleanRoomId).emit('live-vc-roster', {
          roomId: cleanRoomId,
          participants: Array.from(roomMap.values())
        });
      }
    });

    // 5. Leave Room
    const handleLeave = () => {
      for (const [roomId, roomMap] of liveVcRooms.entries()) {
        if (roomMap.has(socket.id)) {
          const leavingUser = roomMap.get(socket.id);
          roomMap.delete(socket.id);

          io.to(roomId).emit('live-vc-roster', {
            roomId,
            participants: Array.from(roomMap.values())
          });

          io.to(roomId).emit('peer-left-vc', {
            uid: leavingUser?.uid,
            socketId: socket.id
          });

          if (roomMap.size === 0) {
            liveVcRooms.delete(roomId);
          }
          break;
        }
      }
    };

    socket.on('leave-live-vc', handleLeave);
    socket.on('disconnect', handleLeave);
  });
}

module.exports = { registerLiveVcSocketHandlers, liveVcRooms };
