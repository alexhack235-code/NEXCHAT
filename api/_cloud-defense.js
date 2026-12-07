/**
 * NEXCHAT CLOUD DEFENSE SENTINEL API (FORTRESS LAYER 34)
 * Endpoint: /api/cloud-defense
 * 
 * Capabilities:
 * - inspect-traffic: Analyze scraping, cadence, ID walking
 * - evaluate-login: Credential stuffing & password spraying detection
 * - evaluate-biometrics: Behavioral biometrics, cadence, touch/pointer entropy
 * - evaluate-session: Impossible travel velocity, session anomalies
 * - scan-secrets: Client bundle & source map DLP scanner
 * - incidents: Retrieve recent security incidents
 * - status: Telemetry and sentinel posture
 */

import crypto from "crypto";
import {
  cloudDefenseSentinel,
  enforceWaf,
  enforceRateLimit,
  handleCors,
  applySecurityHeaders,
  getClientIp,
  isIpBanned,
  submitJailAppeal,
  constantTimeSafeEqual,
  layers36To40Engine,
  layers59To66Engine
} from "./_security.js";

function isAuthorizedAdminRequest(req) {
  const adminKey = req.headers["x-admin-key"] || req.headers["x-vault-key"] || "";
  const authHeader = req.headers.authorization || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const candidateKey = (adminKey || token).trim();
  if (!candidateKey) return false;

  const envKeys = [
    process.env.FORTRESS_API_KEY,
    process.env.VAULT_MASTER_KEY,
    process.env.ADMIN_KEY
  ].filter((k) => typeof k === "string" && k.length > 0);

  for (const ek of envKeys) {
    if (constantTimeSafeEqual(candidateKey, ek)) {
      return true;
    }
  }
  return false;
}

export default async function handler(req, res) {
  // 1. CORS Preflight
  if (handleCors(req, res)) return;
  applySecurityHeaders(res);
  if (!enforceRateLimit(req, res, 30)) return;

  const ip = getClientIp(req);

  // 2. WAF Quarantine Inspection
  if (!enforceWaf(req, res)) return;

  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const action = url.searchParams.get("action") || req.body?.action || "status";

  try {
    switch (action) {
      case "telemetry": {
        return res.status(200).json({ ok: true, status: "OPERATIONAL" });
      }

      case "inspect-traffic": {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }
        const result = cloudDefenseSentinel.analyzeRequestTraffic(req);
        return res.status(200).json({ success: true, telemetry: result });
      }

      case "evaluate-login": {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }
        const { username, asn, fingerprint } = req.body || {};
        const evalResult = cloudDefenseSentinel.evaluateLoginAttempt({
          username,
          ip,
          asn,
          fingerprint
        });
        const statusCode = evalResult.action === "HARD_BLOCK" ? 403 : 200;
        return res.status(statusCode).json(evalResult);
      }

      case "evaluate-biometrics": {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }
        const {
          keystrokeDelays = [],
          mouseEventsCount = 0,
          touchEventsCount = 0,
          captchaSolveDurationMs = 5000,
          cdpActive = false,
          isAutofillOrPaste = false
        } = req.body || {};

        const bioResult = cloudDefenseSentinel.evaluateBehavioralBiometrics({
          keystrokeDelays,
          mouseEventsCount,
          touchEventsCount,
          captchaSolveDurationMs,
          cdpActive,
          isAutofillOrPaste
        });
        return res.status(200).json(bioResult);
      }

      case "evaluate-session": {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }
        const {
          userId,
          sessionToken,
          currentCoords,
          prevIp,
          prevCoords,
          prevTimestamp,
          currentFingerprint,
          prevFingerprint,
          actionType,
          credentialChanges
        } = req.body || {};

        const sessionResult = cloudDefenseSentinel.evaluateSessionAnomaly({
          userId,
          sessionToken,
          currentIp: ip,
          currentCoords,
          prevIp,
          prevCoords,
          prevTimestamp,
          currentFingerprint,
          prevFingerprint,
          actionType,
          credentialChanges
        });
        const statusCode = sessionResult.action === "HARD_BLOCK" ? 403 : 200;
        return res.status(statusCode).json(sessionResult);
      }

      case "scan-secrets": {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }
        const { content, filename = "bundle.js" } = req.body || {};
        if (typeof content !== "string" || content.length > 65536) {
          return res.status(400).json({ error: "PAYLOAD_TOO_LARGE", message: "Content must be string <= 64KB" });
        }
        const scanResult = cloudDefenseSentinel.scanBundleForSecrets(content, filename);
        return res.status(200).json(scanResult);
      }

      case "check-lookalike": {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }
        const { domain } = req.body || {};
        const lookalike = cloudDefenseSentinel.checkLookalikeDomain(domain);
        return res.status(200).json(lookalike);
      }

      case "appeal-jail": {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }
        const { reason = "", targetIp } = req.body || {};
        const appeal = submitJailAppeal(targetIp || ip, reason);
        return res.status(appeal.appealed ? 200 : 400).json(appeal);
      }

      case "incidents": {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }

        const limit = parseInt(url.searchParams.get("limit") || "20", 10);
        const incidents = cloudDefenseSentinel.getRecentIncidents(limit);
        return res.status(200).json({
          total: incidents.length,
          incidents,
          client_ip: ip,
          jailed: isIpBanned(ip)
        });
      }

      case "status": {
        // Gate detailed telemetry/version/layer posture behind admin authentication (anti-reconnaissance)
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(200).json({
            ok: true,
            status: "OPERATIONAL"
          });
        }

        return res.status(200).json({
          service: "NEXCHAT Edge Defense Sentinel",
          version: cloudDefenseSentinel.version,
          layers: "1-66",
          status: "OPERATIONAL",
          client_ip: ip,
          jailed: isIpBanned(ip),
          telemetry: {
            incidentsRecorded: cloudDefenseSentinel.incidentLogs.length,
            trackedIps: cloudDefenseSentinel.trafficHistory.size,
            activeLoginsMonitored: cloudDefenseSentinel.loginAttempts.size
          },
          layers36To40: layers36To40Engine.getStatus(),
          layers59To66: layers59To66Engine.getStatus()
        });
      }

      default: {
        if (!isAuthorizedAdminRequest(req)) {
          return res.status(403).json({ error: "ADMIN_AUTHORIZATION_REQUIRED" });
        }
        return res.status(400).json({ error: "UNKNOWN_ACTION" });
      }
    }
  } catch (err) {
    return res.status(500).json({ error: "SENTINEL_EVALUATION_ERROR", message: err.message });
  }
}
