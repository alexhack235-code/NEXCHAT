/**
 * NEXCHAT VERCEL EDGE SECURITY MIDDLEWARE (Layers 1-65 Edge Parity)
 * Implements Recursive Multi-Pass URL Deobfuscation, Edge WAF (SQLi/NoSQLi/XSS/LFI/Bidi),
 * and Edge Rate Limiting across all dynamic routes and pages.
 */

const SQL_INJECTION_PATTERNS = [
  /(\b(SELECT\s+[\w*`"'()\s,]+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|DROP\s+(TABLE|DATABASE|VIEW|INDEX)|UNION\s+(ALL\s+)?SELECT|ALTER\s+TABLE|EXEC(UTE)?\s*\(?)\b)/i,
  /(['";])\s*(OR|AND)\s+(?:\d+\s*[=<>]|['"][^'"]*['"]\s*=\s*['"])/i, // ' OR 1=1, ' OR '1'='1
  /\b1\s*'\s*order\s+by\s+\d+/i,
  /(--|#|\/\*|\*\/)/,
  /(\bWAITFOR\b\s+\bDELAY\b)/i,
  /(\bBENCHMARK\b\s*\()/i,
  /(\bSLEEP\b\s*\()/i,
  /(LOAD_FILE|INTO\s+OUTFILE|INTO\s+DUMPFILE)/i,
  /(\bCHAR\b\s*\()/i,
  /(0x[0-9a-fA-F]{4,})/,
  /(\$where|\$regex|\$gt|\$gte|\$lt|\$lte|\$ne|\$in|\$nin|\$or|\$and|\$not|\$expr|\$exists)/i,
];

const XSS_AND_LFI_PATTERNS = [
  /<script\b[^>]*>|<\/script>/i,
  /<svg\b[^>]*on\w+\s*=|<img\b[^>]*on\w+\s*=|<iframe\b/i,
  /\bon(?:error|load|click|focus|mouseover)\s*=/i,
  /javascript\s*:/i,
  /(?:\.\.[\/\\]|\/etc\/(?:passwd|shadow|hosts)|\\windows\\win\.ini|proc\/self\/environ)/i,
  /(?:169\.254\.169\.254|metadata\.google\.internal)/i,
  /[\u202A-\u202E\u2066-\u2069]/,
];

// In-memory sliding window IP rate limiter for edge instances
const edgeRateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const MAX_GLOBAL_PER_MIN = 60;
const MAX_AUTH_PER_MIN = 10;

function recursiveDecode(input, maxPasses = 4) {
  let cur = String(input || '').slice(0, 16384);
  for (let i = 0; i < maxPasses; i++) {
    try {
      const next = decodeURIComponent(cur);
      if (next === cur) break;
      cur = next;
    } catch (_) {
      break;
    }
  }
  return cur;
}

function collapseSqlComments(input) {
  return String(input || '')
    .replace(/\/\*![\d]*\s*([\s\S]*?)\*\//gi, '$1')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

function isSafeBlobParam(val) {
  if (typeof val !== 'string' || val.length === 0 || val.length > 512) return false;
  if (val.includes('..') || val.includes('\\') || val.includes('\0') || val.startsWith('/')) return false;
  return /^[a-zA-Z0-9._\/-]+$/.test(val);
}

function blockResponse() {
  return new Response(
    JSON.stringify({
      error: 'Request blocked by security filter',
      code: 'WAF_VIOLATION',
    }),
    {
      status: 403,
      headers: {
        'Content-Type': 'application/json',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
        'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
      },
    }
  );
}

// Cleanup stale edge entries periodically
function cleanupStaleLimits(now) {
  if (edgeRateLimitMap.size > 2000) {
    for (const [ip, data] of edgeRateLimitMap.entries()) {
      if (now > data.resetAt) {
        edgeRateLimitMap.delete(ip);
      }
    }
  }
}

function getVerifiedClientIp(request) {
  const pickRightmost = (raw) => {
    if (!raw) return '';
    const parts = String(raw).split(',').map((s) => s.trim()).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : '';
  };
  const vercelFwd = pickRightmost(request.headers.get('x-vercel-forwarded-for'));
  if (vercelFwd) return vercelFwd;
  const realIp = (request.headers.get('x-real-ip') || '').trim();
  if (realIp) return realIp;
  const cfIp = (request.headers.get('cf-connecting-ip') || '').trim();
  if (cfIp) return cfIp;
  const xff = pickRightmost(request.headers.get('x-forwarded-for'));
  if (xff) return xff;
  return 'unknown';
}

export const config = {
  matcher: [
    '/((?!favicon\\.ico|_vercel|.*\\.(?:jpg|jpeg|png|gif|webp|svg|ico|css|woff|woff2|ttf|mp3|wav|ogg|glb|gltf|bin)).*)',
  ],
};

export default function middleware(request) {
  const url = new URL(request.url);
  const pathname = url.pathname.toLowerCase();

  // Never serve sensitive dotfiles or backup artifacts (even with static extensions)
  if (/(?:^|\/)\.(?:env|git|aws|docker|vercel|npmrc)|(?:\/|\.)(?:env\.local|env\.example)/i.test(pathname)) {
    return blockResponse();
  }

  const isStaticAssetPath =
    pathname.endsWith('.js') ||
    pathname.endsWith('.mjs') ||
    pathname.endsWith('.cjs') ||
    pathname.endsWith('.css') ||
    pathname.endsWith('.map') ||
    pathname.endsWith('.json') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/js/') ||
    pathname.startsWith('/css/') ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/favicons/');

  // Only clean GET/HEAD requests to non-API static frontend paths can bypass Edge rate limiting AFTER Edge WAF passes
  const isStaticFrontendAssetGet =
    (request.method === 'GET' || request.method === 'HEAD') &&
    !pathname.startsWith('/api/') &&
    isStaticAssetPath;

  const search = url.search;
  const rawUrl = request.url;
  const decodedUrl = recursiveDecode(rawUrl, 4);
  const decodedSearch = recursiveDecode(search, 4);

  // =========================================================================
  // 1. DEFENSE PROTOCOL 1: EDGE WAF (Multi-Pass Encoding Bypass + XSS/SQLi/LFI/Bidi)
  // =========================================================================
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  const isBlobStorageRoute = normalizedPath === '/api/upload' || normalizedPath === '/api/serve-blob';

  // Build query inspection string; on blob routes exempt only strictly safe pathname/filename params
  let inspectSearch = search;
  let inspectDecodedSearch = decodedSearch;
  if (isBlobStorageRoute && search) {
    const cleanParams = new URLSearchParams();
    for (const [k, v] of url.searchParams.entries()) {
      if ((k === 'pathname' || k === 'filename') && isSafeBlobParam(v)) continue;
      cleanParams.append(k, v);
    }
    const remainder = cleanParams.toString();
    inspectSearch = remainder ? `?${remainder}` : '';
    inspectDecodedSearch = recursiveDecode(inspectSearch, 4);
  }

  const combined = [
    normalizedPath,
    inspectSearch,
    inspectDecodedSearch,
    isBlobStorageRoute ? '' : rawUrl,
    isBlobStorageRoute ? '' : decodedUrl,
    request.headers.get('user-agent') || '',
    request.headers.get('referer') || '',
  ]
    .join(' ')
    .slice(0, 65536);

  const collapsed = collapseSqlComments(combined);

  // Always check path traversal / null bytes on raw search as well
  if (
    decodedSearch.includes('..') ||
    decodedSearch.includes('\\') ||
    decodedSearch.includes('\0') ||
    /%00|%2e%2e/i.test(search)
  ) {
    return blockResponse();
  }

  for (const pattern of XSS_AND_LFI_PATTERNS) {
    if (pattern.test(combined) || pattern.test(collapsed)) {
      return blockResponse();
    }
  }

  for (const pattern of SQL_INJECTION_PATTERNS) {
    if (pattern.test(combined) || pattern.test(collapsed)) {
      return blockResponse();
    }
  }

  // Skip rate limiting ONLY for verified clean static frontend GET/HEAD requests (never /api/* or POST)
  if (isStaticFrontendAssetGet) {
    return;
  }

  // =========================================================================
  // 2. DEFENSE PROTOCOL 2: EDGE RATE LIMITING (Anti-Password Spray)
  // =========================================================================
  const clientIp = getVerifiedClientIp(request);

  const isAuthRoute =
    pathname.includes('/auth') ||
    pathname.includes('/login') ||
    pathname.includes('/register') ||
    pathname.includes('/reset');

  const maxAllowed = isAuthRoute ? MAX_AUTH_PER_MIN : MAX_GLOBAL_PER_MIN;
  const now = Date.now();
  cleanupStaleLimits(now);

  const trackerKey = `${clientIp}:${isAuthRoute ? 'auth' : 'all'}`;
  let record = edgeRateLimitMap.get(trackerKey);

  if (!record || now > record.resetAt) {
    record = { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS };
    edgeRateLimitMap.set(trackerKey, record);
  } else {
    record.count++;
  }

  if (record.count > maxAllowed) {
    const retryAfterSec = Math.ceil((record.resetAt - now) / 1000);
    return new Response(
      JSON.stringify({
        error: isAuthRoute
          ? 'Too many login attempts. Account protection active. Please retry in a few moments.'
          : 'Too many requests. Please slow down.',
        code: isAuthRoute ? 'AUTH_RATE_LIMITED' : 'RATE_LIMITED',
        retryAfterSeconds: retryAfterSec,
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(retryAfterSec),
          'X-RateLimit-Limit': String(maxAllowed),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(Math.ceil(record.resetAt / 1000)),
        },
      }
    );
  }

  return;
}
