/**
 * NEXCHAT API Client Bridge
 * Routes backend requests through same-origin proxy or configured gateway.
 */

export const API_BASE =
  (typeof globalThis !== 'undefined' && globalThis.__NEX_API_PROXY_BASE__) || '/api';

/**
 * Universal Proxy Fetch Wrapper
 * @param {string} endpoint - Path relative to backend (e.g. '/api/auth/login')
 * @param {RequestInit} [options={}] - Fetch configuration
 * @returns {Promise<Response>}
 */
export async function apiFetch(endpoint, options = {}) {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = `${API_BASE}${cleanEndpoint}`;

  const headers = {
    'Accept': 'application/json',
    ...(options.headers || {})
  };

  return fetch(url, {
    ...options,
    headers
  });
}

/**
 * Convenience GET method
 */
export async function apiGet(endpoint, options = {}) {
  return apiFetch(endpoint, { ...options, method: 'GET' });
}

/**
 * Convenience POST method
 */
export async function apiPost(endpoint, body = {}, options = {}) {
  return apiFetch(endpoint, {
    ...options,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}

export default {
  API_BASE,
  apiFetch,
  apiGet,
  apiPost
};
