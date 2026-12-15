import crypto from "crypto";
import {
  applySecurityHeaders,
  handleCors,
  enforceRateLimit,
  getClientIp,
  isIpBanned,
  banIpWithStrikes,
  verifyFirebaseIdToken
} from "./_security.js";

const SIGNUP_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const SIGNUP_QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS_PER_15M = 10;
const MAX_ACCOUNTS_PER_IP_24H = 3;
const STRICT_IP_QUOTA_ENABLED = process.env.ENABLE_STRICT_IP_QUOTA === "true";

export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamailblock.com",
  "sharklasers.com",
  "tempmail.com",
  "temp-mail.org",
  "10minutemail.com",
  "10minutemail.net",
  "yopmail.com",
  "yopmail.fr",
  "trashmail.com",
  "throwawaymail.com",
  "dispostable.com",
  "getnada.com",
  "maildrop.cc",
  "mohmal.com",
  "fakeinbox.com",
  "mintemail.com",
  "tempail.com",
  "emailondeck.com"
]);

const signupAttemptsByIp = new Map();
const signupCommitsByIp = new Map();

function pruneExpired(map, now) {
  if (map.size < 2000) return;
  for (const [k, rec] of map.entries()) {
    if (now > rec.resetAt) map.delete(k);
  }
}

export function computeIpHash(ip) {
  const normalized = String(ip || "unknown").trim().toLowerCase();
  return crypto.createHash("sha256").update(`nex_signup_v1:${normalized}`).digest("hex");
}

export function isDisposableEmail(email) {
  const parts = String(email || "").toLowerCase().trim().split("@");
  if (parts.length !== 2 || !parts[1]) return false;
  return DISPOSABLE_EMAIL_DOMAINS.has(parts[1]);
}

export default async function handleRegisterGuardRequest(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (req.method !== "POST") {
    return res.status(405).json({ allowed: false, error: "Method not allowed. Use POST." });
  }

  const ip = getClientIp(req) || "unknown";
  if (isIpBanned(ip)) {
    return res.status(403).json({
      allowed: false,
      code: "IP_JAILED",
      reason: "Automated abuse detected from this network. Registration temporarily suspended."
    });
  }

  if (!enforceRateLimit(req, res, 6)) {
    return;
  }

  const now = Date.now();
  pruneExpired(signupAttemptsByIp, now);
  pruneExpired(signupCommitsByIp, now);

  const body = req.body || {};
  const mode = body.mode === "commit" ? "commit" : "preflight";
  const email = String(body.email || "").trim().toLowerCase();
  const ipHash = computeIpHash(ip);

  if (mode === "commit") {
    const verifiedUser = await verifyFirebaseIdToken(req);
    if (!verifiedUser?.uid) {
      return res.status(401).json({ allowed: false, error: "Valid Firebase ID token required to commit registration." });
    }

    let rec = signupCommitsByIp.get(ip);
    if (!rec || now > rec.resetAt) {
      rec = { count: 0, uids: new Set(), resetAt: now + SIGNUP_QUOTA_WINDOW_MS };
      signupCommitsByIp.set(ip, rec);
    }
    if (!rec.uids.has(verifiedUser.uid)) {
      if (STRICT_IP_QUOTA_ENABLED && rec.uids.size >= MAX_ACCOUNTS_PER_IP_24H) {
        return res.status(429).json({
          allowed: false,
          code: "IP_REGISTRATION_QUOTA",
          ipHash,
          count: rec.count,
          maxAllowed: MAX_ACCOUNTS_PER_IP_24H,
          reason: `Registration Limit Exceeded: Maximum ${MAX_ACCOUNTS_PER_IP_24H} accounts permitted per network within 24 hours.`
        });
      }
      rec.uids.add(verifiedUser.uid);
      rec.count = rec.uids.size;
    }
    return res.status(200).json({
      allowed: true,
      ipHash,
      ipTrackingEnabled: STRICT_IP_QUOTA_ENABLED,
      count: rec.count,
      maxAllowed: MAX_ACCOUNTS_PER_IP_24H
    });
  }

  if (email && isDisposableEmail(email)) {
    banIpWithStrikes(ip, "DISPOSABLE_EMAIL_SIGNUP_BLOCKED");
    return res.status(403).json({
      allowed: false,
      code: "DISPOSABLE_EMAIL_BLOCKED",
      ipHash,
      reason: "Disposable or temporary email addresses are blocked for security."
    });
  }

  let att = signupAttemptsByIp.get(ip);
  if (!att || now > att.resetAt) {
    att = { count: 1, resetAt: now + SIGNUP_ATTEMPT_WINDOW_MS };
    signupAttemptsByIp.set(ip, att);
  } else {
    att.count++;
  }

  if (att.count > MAX_ATTEMPTS_PER_15M) {
    if (att.count > MAX_ATTEMPTS_PER_15M * 2) {
      banIpWithStrikes(ip, "MASS_SIGNUP_RATE_LIMIT");
    }
    return res.status(429).json({
      allowed: false,
      code: "SIGNUP_ATTEMPT_LIMIT",
      ipHash,
      reason: "Too many registration attempts from this IP. Please wait 15 minutes."
    });
  }

  const commits = signupCommitsByIp.get(ip);
  const committedCount = commits && now <= commits.resetAt ? commits.count : 0;
  if (STRICT_IP_QUOTA_ENABLED && committedCount >= MAX_ACCOUNTS_PER_IP_24H) {
    return res.status(429).json({
      allowed: false,
      code: "IP_REGISTRATION_QUOTA",
      ipHash,
      count: committedCount,
      reason: `Registration Limit Exceeded: Maximum ${MAX_ACCOUNTS_PER_IP_24H} accounts permitted per network within 24 hours.`
    });
  }

  return res.status(200).json({
    allowed: true,
    ipHash,
    ipTrackingEnabled: STRICT_IP_QUOTA_ENABLED,
    count: committedCount,
    maxAllowed: MAX_ACCOUNTS_PER_IP_24H
  });
}
