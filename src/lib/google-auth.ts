/**
 * Web Crypto–based Google Service Account OAuth2 and Firebase ID token verification.
 * Uses standard Web Crypto + fetch so it runs in both Cloudflare Workers (workerd) and Node.js
 * without pulling in googleapis, protobufjs, or @grpc/grpc-js.
 */

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface JsonWebKeyWithKid extends JsonWebKey {
  kid?: string;
}

interface TokenCacheEntry {
  accessToken: string;
  expiresAtMs: number;
}

interface JwksCacheEntry {
  keysByKid: Map<string, CryptoKey>;
  expiresAtMs: number;
}

export interface DecodedFirebaseIdToken {
  uid: string;
  sub: string;
  aud: string;
  iss: string;
  exp: number;
  iat: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  [key: string]: unknown;
}

const tokenCache = new Map<string, TokenCacheEntry>();
let jwksCache: JwksCacheEntry | null = null;

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeJsonBase64Url(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function decodeBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJsonBase64Url<T>(input: string): T {
  const text = new TextDecoder().decode(decodeBase64Url(input));
  return JSON.parse(text) as T;
}

export function normalizePrivateKey(rawKey: string): string {
  return rawKey
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');
}

async function importPkcs8PrivateKey(pem: string): Promise<CryptoKey> {
  const normalized = normalizePrivateKey(pem);
  const base64Body = normalized
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');

  if (!base64Body) {
    throw new Error('Invalid service account private key format');
  }

  const binary = atob(base64Body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  try {
    return await crypto.subtle.importKey(
      'pkcs8',
      bytes.buffer as ArrayBuffer,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign']
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid PKCS8 private key (b64Len=${base64Body.length}, bytes=${bytes.length}): ${message}`);
  }
}

/**
 * Mints and caches a short-lived Google OAuth2 access token using a service account private key.
 */
export async function getGoogleAccessToken(params: {
  clientEmail: string;
  privateKey: string;
  scopes: string[];
}): Promise<string> {
  const normalizedScopes = [...params.scopes].sort();
  const cacheKey = `${params.clientEmail}::${normalizedScopes.join(' ')}`;
  const nowMs = Date.now();
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAtMs - 60_000 > nowMs) {
    return cached.accessToken;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = encodeJsonBase64Url({ alg: 'RS256', typ: 'JWT' });
  const claimSet = encodeJsonBase64Url({
    iss: params.clientEmail,
    scope: normalizedScopes.join(' '),
    aud: TOKEN_ENDPOINT,
    iat: nowSec,
    exp: nowSec + 3600,
  });

  const unsignedJwt = `${header}.${claimSet}`;
  const signingKey = await importPkcs8PrivateKey(params.privateKey);
  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    signingKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const assertion = `${unsignedJwt}.${encodeBase64Url(new Uint8Array(signatureBuffer))}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const payload = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !payload.access_token) {
    throw new Error(
      `Google OAuth2 token exchange failed (${response.status}): ${payload.error_description || payload.error || 'Unknown error'}`
    );
  }

  const expiresInSec = typeof payload.expires_in === 'number' ? payload.expires_in : 3600;
  tokenCache.set(cacheKey, {
    accessToken: payload.access_token,
    expiresAtMs: nowMs + expiresInSec * 1000,
  });

  return payload.access_token;
}

function parseCacheControlMaxAge(header: string | null): number {
  if (!header) return 300;
  const match = /max-age=(\d+)/i.exec(header);
  return match ? Number(match[1]) : 300;
}

async function getFirebasePublicKey(kid: string): Promise<CryptoKey> {
  const nowMs = Date.now();
  if (jwksCache && jwksCache.expiresAtMs > nowMs) {
    const hit = jwksCache.keysByKid.get(kid);
    if (hit) return hit;
  }

  const response = await fetch(FIREBASE_JWKS_URL);
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase public JWKs (${response.status})`);
  }

  const data = (await response.json()) as { keys?: JsonWebKeyWithKid[] };
  if (!Array.isArray(data.keys) || data.keys.length === 0) {
    throw new Error('Firebase JWKS response did not contain any keys');
  }

  const keysByKid = new Map<string, CryptoKey>();
  for (const jwk of data.keys) {
    if (!jwk.kid) continue;
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    keysByKid.set(jwk.kid, cryptoKey);
  }

  const maxAgeSec = parseCacheControlMaxAge(response.headers.get('cache-control'));
  jwksCache = {
    keysByKid,
    expiresAtMs: Date.now() + maxAgeSec * 1000,
  };

  const imported = keysByKid.get(kid);
  if (!imported) {
    throw new Error('Firebase ID token references an unknown signing key');
  }
  return imported;
}

/**
 * Verifies a Firebase Auth ID token using Google's published JWK set and Web Crypto RS256.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string
): Promise<DecodedFirebaseIdToken> {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token');
  }
  if (!projectId) {
    throw new Error('FIREBASE_PROJECT_ID is required to verify ID tokens');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token');
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeJsonBase64Url<{ alg?: string; kid?: string }>(encodedHeader);
  const payload = decodeJsonBase64Url<Record<string, unknown>>(encodedPayload);

  if (header.alg !== 'RS256') {
    throw new Error(`Unsupported JWT algorithm: ${String(header.alg)}`);
  }
  if (!header.kid || typeof header.kid !== 'string') {
    throw new Error('Firebase ID token header missing key ID (kid)');
  }

  const publicKey = await getFirebasePublicKey(header.kid);
  const signatureBytes = decodeBase64Url(encodedSignature);
  const signedData = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);

  const signatureValid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    publicKey,
    signatureBytes.buffer as ArrayBuffer,
    signedData
  );
  if (!signatureValid) {
    throw new Error('Invalid Firebase ID token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (payload.aud !== projectId) {
    throw new Error('Firebase ID token audience mismatch');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Firebase ID token issuer mismatch');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Firebase ID token missing valid subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase ID token issued-at time is invalid');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Firebase ID token auth_time is invalid');
  }

  return {
    ...(payload as Record<string, unknown>),
    uid: payload.sub,
    sub: payload.sub,
    aud: payload.aud,
    iss: payload.iss,
    exp: payload.exp,
    iat: payload.iat,
    auth_time: typeof payload.auth_time === 'number' ? payload.auth_time : undefined,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: typeof payload.email_verified === 'boolean' ? payload.email_verified : undefined,
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}
