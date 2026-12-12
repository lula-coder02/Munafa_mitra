/**
 * Security primitives: signed HTTP-only sessions, NoSQL-injection guard,
 * bot heuristics and OTP helpers.
 *
 * Nothing here changes the shape of any API response that the frontend
 * already depends on.
 */
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { logEvent } from './logger.js';

dotenv.config();

export const SESSION_COOKIE = 'mm_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, matches the "Remember me" session
const MIN_FORM_FILL_MS = 500;

export function isProduction() {
  return process.env.NODE_ENV === 'production';
}

/** True when the request reached us over TLS (directly or via a trusted proxy). */
export function isSecureRequest(req) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwarded === 'https' || req.secure === true;
}

export function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
}

/** Returns an error message safe to expose; hides internals in production. */
export function publicMessage(err, fallback) {
  if (isProduction()) return fallback;
  return err?.message || fallback;
}

let cachedSecret = '';

/**
 * HMAC key for session tokens. In production this must come from
 * SESSION_SECRET; if it is missing we fall back to a random per-boot secret
 * so the app keeps running (sessions just reset on restart) and log a warning.
 */
export function getSessionSecret() {
  if (cachedSecret) return cachedSecret;
  const fromEnv = String(process.env.SESSION_SECRET || '').trim();
  if (fromEnv.length >= 32) {
    cachedSecret = fromEnv;
    return cachedSecret;
  }
  cachedSecret = crypto.randomBytes(48).toString('hex');
  console.warn(
    '[security] SESSION_SECRET is missing or shorter than 32 characters. Using an ephemeral secret - sessions reset on every restart. Set SESSION_SECRET in .env for production.'
  );
  return cachedSecret;
}

export function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''), 'utf8');
  const right = Buffer.from(String(b ?? ''), 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

export function signSessionToken(email, ttlMs = SESSION_TTL_MS) {
  const payload = Buffer.from(
    JSON.stringify({ e: String(email || '').toLowerCase(), x: Date.now() + ttlMs }),
    'utf8'
  ).toString('base64url');
  const signature = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

/** Returns { email, expiresAt } for a valid token, otherwise null. */
export function verifySessionToken(token) {
  if (typeof token !== 'string' || token.length < 16 || token.length > 4096) return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;

  const payload = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  if (!safeEqual(signature, expected)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof data?.e !== 'string' || !data.e) return null;
    if (!Number.isFinite(data.x) || data.x < Date.now()) return null;
    return { email: data.e.toLowerCase(), expiresAt: data.x };
  } catch {
    return null;
  }
}

export function setSessionCookie(req, res, email) {
  res.cookie(SESSION_COOKIE, signSessionToken(email), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction() && isSecureRequest(req),
    path: '/',
    maxAge: SESSION_TTL_MS
  });
}

export function clearSessionCookie(req, res) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction() && isSecureRequest(req),
    path: '/'
  });
}

/**
 * Guards every authenticated workspace write. The signed token is bound to the
 * merchant email, which is what stops a caller from swapping the email in the
 * request body and writing into another shop's database.
 */
export function requireSession(req, res, next) {
  const session = verifySessionToken(req.cookies?.[SESSION_COOKIE]);
  if (!session) {
    return res.status(401).json({ error: 'Session expire ho gaya. Kripya dobara Sign In karein.' });
  }
  req.session = session;
  return next();
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_SCAN_DEPTH = 8;

function hasOperatorKeys(value, depth = 0) {
  if (depth > MAX_SCAN_DEPTH || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    if (value.length > 20000) return true;
    return value.some((entry) => hasOperatorKeys(entry, depth + 1));
  }
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || FORBIDDEN_KEYS.has(key)) return true;
    if (hasOperatorKeys(value[key], depth + 1)) return true;
  }
  return false;
}

/** Rejects Mongo operators ($gt, $ne, ...), dotted keys and prototype-pollution keys. */
export function nosqlGuard(req, res, next) {
  if (hasOperatorKeys(req.body) || hasOperatorKeys(req.query) || hasOperatorKeys(req.params)) {
    logEvent('security.nosql_blocked', { path: req.path, method: req.method, ip: clientIp(req) });
    return res.status(400).json({ error: 'Invalid request payload.' });
  }
  return next();
}

/**
 * Lightweight bot protection for the public auth forms: a honeypot field that
 * humans never see, plus a "filled the form too fast" timing check. Both are
 * optional in the payload, so older clients keep working.
 */
export function botCheck(body) {
  const trap = body?.hp;
  if (trap !== undefined && trap !== null && String(trap).trim() !== '') {
    return { ok: false, reason: 'honeypot' };
  }
  const openedAt = Number(body?.formTs);
  if (Number.isFinite(openedAt) && openedAt > 0) {
    const elapsed = Date.now() - openedAt;
    if (elapsed >= 0 && elapsed < MIN_FORM_FILL_MS) {
      return { ok: false, reason: 'submitted_too_fast' };
    }
  }
  return { ok: true };
}
