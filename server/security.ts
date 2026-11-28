import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type {
  CustomerUser,
  StaffPermissions,
  UserRole,
} from '../src/types/fusion.ts';

export const DEFAULT_STAFF_PERMISSIONS: StaffPermissions = {
  canManageOrders: true,
  canVerifyPayments: false,
  canManageMenu: false,
};

export const OWNER_PERMISSIONS: StaffPermissions = {
  canManageOrders: true,
  canVerifyPayments: true,
  canManageMenu: true,
};

const EPHEMERAL_VISITOR_SECRET = crypto.randomBytes(32).toString('hex');

export function getSigningSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (
    configured &&
    configured !== 'fusion_super_secret_session_key_change_in_prod'
  ) {
    return configured;
  }
  return configured || EPHEMERAL_VISITOR_SECRET;
}

export function normalizeEmail(email: string | undefined | null): string {
  return String(email || '').trim().toLowerCase();
}

export function timingSafeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a), 'utf-8');
  const bufB = Buffer.from(String(b), 'utf-8');
  if (bufA.length !== bufB.length) {
    // Burn comparable time before returning false
    const dummy = Buffer.alloc(bufB.length);
    crypto.timingSafeEqual(dummy, bufB);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Hashes a password/passcode with per-record 16-byte random salt using scrypt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a plaintext password against a stored `scrypt$salt$hash` string.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;

  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexDigest, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Creates a signed anonymous visitor token bound via HMAC-SHA256.
 * Prevents unauthenticated callers from impersonating arbitrary `visitorId`s.
 */
export function createSignedVisitorToken(visitorId: string): string {
  const cleanId = visitorId.trim();
  const payload = Buffer.from(
    JSON.stringify({ vid: cleanId, iat: Date.now() }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`vis:${payload}`)
    .digest('base64url');
  return `fvis1.${payload}.${sig}`;
}

export function verifySignedVisitorToken(token: string): string | null {
  if (!token || !token.startsWith('fvis1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payload, providedSig] = parts;
  if (!payload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`vis:${payload}`)
    .digest('base64url');

  if (!timingSafeCompareStrings(providedSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf-8')
    ) as { vid?: string };
    const vid = typeof parsed.vid === 'string' ? parsed.vid.trim() : '';
    if (!vid || !/^vis_[a-zA-Z0-9_-]{8,64}$/.test(vid)) {
      return null;
    }
    return vid;
  } catch {
    return null;
  }
}

export function createOAuthStateToken(): string {
  const nonce = crypto.randomBytes(16).toString('hex');
  const ts = Date.now().toString(36);
  const body = `${nonce}.${ts}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`oauth:${body}`)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifyOAuthStateToken(token: string, maxAgeMs = 10 * 60 * 1000): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [nonce, tsStr, providedSig] = parts;
  if (!nonce || !tsStr || !providedSig) return false;
  const body = `${nonce}.${tsStr}`;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`oauth:${body}`)
    .digest('base64url');
  if (!timingSafeCompareStrings(providedSig, expectedSig)) return false;

  const issuedAt = parseInt(tsStr, 36);
  if (Number.isNaN(issuedAt) || Date.now() - issuedAt > maxAgeMs) {
    return false;
  }
  return true;
}

export function isHttpsRequest(req?: Request): boolean {
  if (!req) return true;
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(protoHeader)
    ? protoHeader[0]
    : protoHeader?.split(',')[0]?.trim().toLowerCase();
  if (proto === 'https') return true;
  if (req.secure) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
    return false;
  }
  return false;
}

export function appendSetCookieHeader(
  res: Response,
  name: string,
  value: string,
  options: {
    httpOnly: boolean;
    maxAgeMs: number;
    req?: Request;
    partitioned?: boolean;
  }
): void {
  const https = isHttpsRequest(options.req);
  const maxAgeSec = Math.max(0, Math.floor(options.maxAgeMs / 1000));
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
  ];
  if (options.httpOnly) parts.push('HttpOnly');
  if (https) {
    parts.push('Secure');
    parts.push('SameSite=None');
    if (options.partitioned !== false) {
      parts.push('Partitioned');
    }
  } else {
    parts.push('SameSite=Lax');
  }

  const existing = res.getHeader('Set-Cookie');
  const nextList = Array.isArray(existing)
    ? existing.map(String)
    : existing
    ? [String(existing)]
    : [];
  nextList.push(parts.join('; '));
  res.setHeader('Set-Cookie', nextList);
}

export function clearCookieHeader(
  res: Response,
  name: string,
  options: { httpOnly: boolean; req?: Request }
): void {
  appendSetCookieHeader(res, name, '', {
    httpOnly: options.httpOnly,
    maxAgeMs: 0,
    req: options.req,
  });
}

/**
 * Checks CSRF Origin / Referer on cookie-authenticated state-changing requests.
 * Exempts explicit Bearer or HMAC-signed X-Visitor-Token requests and Cron jobs.
 */
export function verifySameOriginMutation(req: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
    return true;
  }

  // Non-cookie header-authenticated requests aren't vulnerable to browser CSRF
  if (req.headers.authorization || req.headers['x-visitor-token']) {
    return true;
  }

  const hasSessionOrVisitorCookie = Boolean(
    req.cookies?.fusion_session_token || req.cookies?.fusion_visitor_token
  );
  if (!hasSessionOrVisitorCookie) {
    return true;
  }

  const hostHeader = String(
    req.headers['x-forwarded-host'] || req.headers.host || ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!hostHeader) return true;

  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';

  if (originHeader) {
    try {
      return new URL(originHeader).host.toLowerCase() === hostHeader;
    } catch {
      return false;
    }
  }

  if (refererHeader) {
    try {
      return new URL(refererHeader).host.toLowerCase() === hostHeader;
    } catch {
      return false;
    }
  }

  // If browser sends neither Origin nor Referer on a cookie-authenticated POST/PUT/DELETE
  return req.headers['sec-fetch-site'] === 'same-origin';
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  message?: string;
}

export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    // Periodically sweep expired buckets to avoid unbounded growth
    if (buckets.size > 2000) {
      for (const [key, entry] of buckets.entries()) {
        if (entry.resetAt <= now) buckets.delete(key);
      }
    }

    const forwarded = String(req.headers['x-forwarded-for'] || '')
      .split(',')[0]
      .trim();
    const ip = forwarded || req.ip || 'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error:
          options.message ||
          'Too many requests. Please wait a moment before trying again.',
        retryAfterSeconds: retrySec,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

export function getEffectivePermissions(
  user: Pick<CustomerUser, 'role' | 'permissions'> | null | undefined
): StaffPermissions {
  if (!user) {
    return {
      canManageOrders: false,
      canVerifyPayments: false,
      canManageMenu: false,
    };
  }
  if (user.role === 'owner') {
    return { ...OWNER_PERMISSIONS };
  }
  if (user.role === 'admin') {
    return {
      canManageOrders: Boolean(user.permissions?.canManageOrders ?? true),
      canVerifyPayments: Boolean(user.permissions?.canVerifyPayments ?? false),
      canManageMenu: Boolean(user.permissions?.canManageMenu ?? false),
    };
  }
  return {
    canManageOrders: false,
    canVerifyPayments: false,
    canManageMenu: false,
  };
}

export function hasOwnerRole(
  user: Pick<CustomerUser, 'role' | 'disabled'> | null | undefined
): boolean {
  return Boolean(user && !user.disabled && user.role === 'owner');
}

export function hasStaffOrOwnerAccess(
  user: Pick<CustomerUser, 'role' | 'permissions' | 'disabled'> | null | undefined,
  requiredPermission?: keyof StaffPermissions
): boolean {
  if (!user || user.disabled) return false;
  if (user.role === 'owner') return true;
  if (user.role !== 'admin') return false;
  if (!requiredPermission) return true;
  return Boolean(getEffectivePermissions(user)[requiredPermission]);
}

export function isValidUserRole(role: unknown): role is UserRole {
  return role === 'customer' || role === 'admin' || role === 'owner';
}

export function isSafeDishImageUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed.length > 1000) return false;
  // Allow relative assets inside app or explicit http/https image URLs only; block javascript:, data:, vbscript:
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !/[\r\n<>'"]/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeUserForClient(
  user: CustomerUser,
  sessionEmailVerified?: boolean
): CustomerUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    avatar: user.avatar,
    role: user.role,
    permissions:
      user.role === 'owner'
        ? { ...OWNER_PERMISSIONS }
        : user.role === 'admin'
        ? getEffectivePermissions(user)
        : undefined,
    authProvider: user.authProvider,
    emailVerified:
      typeof sessionEmailVerified === 'boolean'
        ? sessionEmailVerified
        : Boolean(user.emailVerified),
    rememberCheckoutDetails: user.rememberCheckoutDetails !== false,
    favouriteDishIds: Array.isArray(user.favouriteDishIds)
      ? user.favouriteDishIds
      : [],
    createdAt: user.createdAt,
    lastActiveAt: user.lastActiveAt,
    disabled: Boolean(user.disabled),
  };
}

let cachedFirebaseCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function fetchFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedFirebaseCerts && cachedFirebaseCerts.expiresAtMs > now) {
    return cachedFirebaseCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Google Firebase public keys (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  cachedFirebaseCerts = {
    certs,
    expiresAtMs: now + maxAgeMs,
  };
  return certs;
}

export async function verifyFirebaseGoogleIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
} | null> {
  if (!idToken || typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  if (!encodedHeader || !encodedPayload || !encodedSig) return null;

  try {
    const header = JSON.parse(
      Buffer.from(encodedHeader, 'base64url').toString('utf-8')
    ) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) {
      return null;
    }

    const certs = await fetchFirebasePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) {
      return null;
    }

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${encodedHeader}.${encodedPayload}`);
    verifier.end();
    const sigBuffer = Buffer.from(encodedSig, 'base64url');
    if (!verifier.verify(certPem, sigBuffer)) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== expectedProjectId ||
      payload.iss !== `https://securetoken.google.com/${expectedProjectId}` ||
      !payload.sub ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300
    ) {
      return null;
    }

    const cleanEmail = normalizeEmail(payload.email);
    if (!cleanEmail || payload.email_verified !== true) {
      return null;
    }

    return {
      uid: payload.sub,
      email: cleanEmail,
      emailVerified: true,
      name: typeof payload.name === 'string' ? payload.name.trim() : undefined,
      picture: typeof payload.picture === 'string' ? payload.picture.trim() : undefined,
    };
  } catch {
    return null;
  }
}
