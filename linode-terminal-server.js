const WebSocket = require('ws');
const { spawn } = require('child_process');
const http = require('http');
const crypto = require('crypto');

// Create HTTP server for WebSocket upgrade
const server = http.createServer();
const wss = new WebSocket.Server({ server });

// Store active terminals
const terminals = new Map();

// Fail closed unless explicit environment credentials are configured
const TERMINAL_AUTH_USER = process.env.TERMINAL_AUTH_USER || '';
const TERMINAL_AUTH_PASS = process.env.TERMINAL_AUTH_PASS || '';
if (!TERMINAL_AUTH_USER || !TERMINAL_AUTH_PASS || TERMINAL_AUTH_PASS.length < 16) {
    console.error('[SECURITY FATAL] TERMINAL_AUTH_USER and TERMINAL_AUTH_PASS (>= 16 chars) environment variables must be set.');
    process.exit(1);
}

function timingSafeSecretEqual(provided, expected) {
    if (typeof provided !== 'string' || typeof expected !== 'string' || !provided || !expected) {
        return false;
    }
    const providedHash = crypto.createHash('sha256').update(provided, 'utf8').digest();
    const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
    return crypto.timingSafeEqual(providedHash, expectedHash);
}

wss.on('connection', (ws, req) => {
    console.log('New WebSocket connection');

    let authenticated = false;
    let terminal = null;
    let clientId = Math.random().toString(36).substring(7);

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);

            if (data.type === 'auth') {
                if (authenticated) return;
                // Handle authentication using constant-time digest comparison
                const userValid = timingSafeSecretEqual(String(data.username || ''), TERMINAL_AUTH_USER);
                const passValid = timingSafeSecretEqual(String(data.password || ''), TERMINAL_AUTH_PASS);
                if (userValid && passValid) {
                    authenticated = true;
                    ws.send(JSON.stringify({ type: 'auth_success' }));

                    // Create new terminal session without leaking auth secret to child env
                    const childEnv = { ...process.env, TERM: 'xterm-256color' };
                    delete childEnv.TERMINAL_AUTH_PASS;
                    terminal = spawn('bash', [], {
                        cwd: process.env.HOME || '/home',
                        env: childEnv
                    });

                    terminals.set(clientId, terminal);

                    // Send terminal output to client
                    terminal.stdout.on('data', (data) => {
                        if (ws.readyState === WebSocket.OPEN) {
                            ws.send(data);
                        }
                    });

                    terminal.stderr.on('data', (data) => {
                        if (ws.readyState === WebSocket.OPEN) {
                            ws.send(data);
                        }
                    });

                    terminal.on('close', (code) => {
                        console.log(`Terminal ${clientId} closed with code ${code}`);
                        terminals.delete(clientId);
                        if (ws.readyState === WebSocket.OPEN) {
                            ws.send('\r\n\x1b[31mTerminal session ended\x1b[0m\r\n');
                        }
                    });

                    console.log(`Terminal session created for ${clientId}`);
                } else {
                    ws.send(JSON.stringify({ type: 'auth_failed' }));
                    ws.close();
                }
            } else if (data.type === 'system_info') {
                if (!authenticated) {
                    ws.send(JSON.stringify({ type: 'auth_failed' }));
                    ws.close();
                    return;
                }
                // Send system information
                const os = require('os');
                const info = {
                    hostname: os.hostname(),
                    platform: os.platform(),
                    arch: os.arch(),
                    cpus: os.cpus().length,
                    memory: Math.round(os.totalmem() / 1024 / 1024 / 1024) + 'GB',
                    uptime: Math.round(os.uptime() / 3600) + 'h'
                };
                ws.send(JSON.stringify({
                    type: 'system_info',
                    info: `Hostname: ${info.hostname}, Platform: ${info.platform}, CPUs: ${info.cpus}, Memory: ${info.memory}, Uptime: ${info.uptime}`
                }));
            }
        } catch (e) {
            // Not JSON, treat as terminal input
            if (authenticated && terminal && !terminal.killed) {
                terminal.stdin.write(message);
            }
        }
    });

    ws.on('close', () => {
        console.log(`WebSocket closed for ${clientId}`);
        if (terminal && !terminal.killed) {
            terminal.kill();
            terminals.delete(clientId);
        }
    });

    ws.on('error', (error) => {
        console.error(`WebSocket error for ${clientId}:`, error);
    });
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
    console.log(`Linode Terminal Server running on port ${PORT}`);
    console.log('Authentication configured via TERMINAL_AUTH_USER / TERMINAL_AUTH_PASS.');
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('Shutting down server...');
    terminals.forEach((terminal) => {
        if (!terminal.killed) {
            terminal.kill();
        }
    });
    server.close(() => {
        process.exit(0);
    });
});