/**
 * NEXCHAT Real Cloud Terminal Bridge Server
 * Connects browser WebSocket terminal sessions to a live Linux shell on Linode/VPS.
 *
 * Requirements on Linode:
 *   npm install ws node-pty
 * Run:
 *   node server/cloud-terminal-bridge.js
 * Or with PM2:
 *   pm2 start server/cloud-terminal-bridge.js --name "nex-cloud-terminal"
 */

const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const os = require('os');
const path = require('path');

function timingSafeSecretEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !provided || !expected) {
    return false;
  }
  const providedHash = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

function extractClientToken(req) {
  const authHeader = String(req.headers['authorization'] || '');
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  if (bearerMatch && bearerMatch[1].trim()) {
    return { token: bearerMatch[1].trim(), source: 'authorization' };
  }

  const wsProtoHeader = req.headers['sec-websocket-protocol'];
  if (wsProtoHeader) {
    const protocols = String(wsProtoHeader)
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    for (const proto of protocols) {
      if (/^bearer\./i.test(proto)) {
        const stripped = proto.slice(7).trim();
        if (stripped) return { token: stripped, source: 'sec-websocket-protocol' };
      }
      if (proto !== 'nexchat-terminal' && proto !== 'terminal' && proto.length >= 16) {
        return { token: proto, source: 'sec-websocket-protocol' };
      }
    }
  }

  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const queryToken = url.searchParams.get('token');
    if (queryToken) {
      if (process.env.NODE_ENV === 'production' && process.env.ALLOW_WS_QUERY_TOKEN !== 'true') {
        console.warn(`[NEX-TERMINAL] Rejected ?token= query string authentication in production from ${req.socket?.remoteAddress}`);
        return { token: '', source: 'rejected-query' };
      }
      console.warn(`[NEX-TERMINAL] Deprecated ?token= query string authentication used from ${req.socket?.remoteAddress}; use Authorization or Sec-WebSocket-Protocol header instead.`);
      return { token: queryToken, source: 'query' };
    }
  } catch (_) {}

  return { token: '', source: 'none' };
}

const PORT = process.env.PORT || 7070;
const AUTH_SECRET = process.env.TERMINAL_SECRET;
if (!AUTH_SECRET || AUTH_SECRET.length < 32) {
  console.error('[SECURITY FATAL] TERMINAL_SECRET environment variable is missing or shorter than 32 characters.');
  process.exit(1);
}

// Detect shell: Linux/Linode defaults to /bin/bash; Windows defaults to powershell.exe
const isWindows = os.platform() === 'win32';
const DEFAULT_SHELL = isWindows ? 'powershell.exe' : (process.env.SHELL || '/bin/bash');

let pty;
try {
  pty = require('node-pty');
  console.log('[NEX-TERMINAL] node-pty loaded successfully. Native pseudo-terminal ready.');
} catch (e) {
  console.warn('[NEX-TERMINAL] node-pty not installed. Falling back to standard child_process.');
  pty = null;
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    status: 'ONLINE',
    service: 'NEXCHAT Cloud Terminal Bridge',
    node: os.hostname(),
    uptime: process.uptime()
  }));
});

const wss = new WebSocketServer({
  server,
  handleProtocols(protocols) {
    if (protocols.has('nexchat-terminal')) return 'nexchat-terminal';
    if (protocols.has('terminal')) return 'terminal';
    for (const proto of protocols) {
      return proto;
    }
    return false;
  }
});

wss.on('connection', (ws, req) => {
  const { token: clientToken } = extractClientToken(req);

  // Verify authorization token in constant time over SHA-256 digests
  if (!timingSafeSecretEqual(clientToken, AUTH_SECRET)) {
    console.warn(`[NEX-TERMINAL] Unauthorized connection attempt from ${req.socket.remoteAddress}`);
    ws.send('\r\n\x1b[31;1m[SECURITY ALERT] Unauthorized Access: Invalid or missing token.\x1b[0m\r\n');
    ws.close(1008, 'Unauthorized');
    return;
  }

  console.log(`[NEX-TERMINAL] Authorized session opened from ${req.socket.remoteAddress}`);

  let shellProcess;

  if (pty) {
    // Native pseudo-terminal with ANSI color, cursor movement, and resize
    shellProcess = pty.spawn(DEFAULT_SHELL, [], {
      name: 'xterm-256color',
      cols: 80,
      rows: 24,
      cwd: process.env.HOME || process.cwd(),
      env: process.env
    });

    shellProcess.onData((data) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(data);
      }
    });

    shellProcess.onExit(({ exitCode }) => {
      console.log(`[NEX-TERMINAL] Shell process exited with code ${exitCode}`);
      if (ws.readyState === ws.OPEN) {
        ws.send(`\r\n\x1b[33m[PROCESS TERMINATED] Exit code: ${exitCode}\x1b[0m\r\n`);
        ws.close();
      }
    });

    ws.on('message', (message) => {
      try {
        const parsed = JSON.parse(message);
        if (parsed.type === 'resize' && parsed.cols && parsed.rows) {
          shellProcess.resize(parsed.cols, parsed.rows);
          return;
        }
      } catch (_) {
        // Raw keyboard input string
      }
      shellProcess.write(message.toString());
    });
  } else {
    // Basic child_process fallback
    const { spawn } = require('child_process');
    shellProcess = spawn(DEFAULT_SHELL, [], {
      cwd: process.env.HOME || process.cwd(),
      env: process.env
    });

    shellProcess.stdout.on('data', (data) => {
      if (ws.readyState === ws.OPEN) ws.send(data.toString());
    });
    shellProcess.stderr.on('data', (data) => {
      if (ws.readyState === ws.OPEN) ws.send(data.toString());
    });

    ws.on('message', (msg) => {
      shellProcess.stdin.write(msg.toString());
    });
  }

  ws.on('close', () => {
    console.log('[NEX-TERMINAL] WebSocket disconnected. Terminating shell process.');
    if (shellProcess) {
      try {
        if (shellProcess.kill) shellProcess.kill();
      } catch (err) {
        // Process cleanup
      }
    }
  });

  ws.on('error', (err) => {
    console.error('[NEX-TERMINAL] WebSocket error:', err.message);
  });
});

server.listen(PORT, () => {
  console.log(`===================================================`);
  console.log(`[NEXCHAT] Real Cloud Terminal Bridge Listening on :${PORT}`);
  console.log(`Linode Host: ${os.hostname()} (${os.platform()} ${os.arch()})`);
  console.log(`Default Shell: ${DEFAULT_SHELL}`);
  console.log(`Endpoint: ws://YOUR_LINODE_IP:${PORT} (Authorization: Bearer <TERMINAL_SECRET> or Sec-WebSocket-Protocol)`);
  console.log(`===================================================`);
});
