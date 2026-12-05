import crypto from "node:crypto";
import { nativeCloudShield } from "./nativeCloudShield.js";

/**
 * Constant-time comparison of two secret values via SHA-256 digests so
 * neither prefix nor byte-length differences leak via timing side channels.
 * Delegates to bare-metal Layer 53 + x86_64 Assembly when native addon is active.
 *
 * @param {string|Buffer|undefined|null} provided
 * @param {string|Buffer|undefined|null} expected
 * @returns {boolean}
 */
export function constantTimeEqual(provided, expected) {
  return nativeCloudShield.constantTimeHashEqual(provided, expected);
}

/**
 * Derives a domain-separated key from the master vault secret so compromising
 * a single subsystem secret never exposes raw vault credentials.
 *
 * @param {string|undefined|null} masterSecret
 * @param {string} domainLabel
 * @param {string} processFallbackSecret
 * @returns {string}
 */
export function deriveDomainSecret(masterSecret, domainLabel, processFallbackSecret) {
  const ikm = masterSecret && masterSecret.length > 0 ? masterSecret : processFallbackSecret;
  return crypto
    .createHmac("sha256", `fortress-domain-kdf::${domainLabel}`)
    .update(String(ikm))
    .digest("hex");
}
