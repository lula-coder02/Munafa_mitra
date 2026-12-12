import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { getUserDb } from './config/db.js';
import { sendOtpEmail } from './config/mailer.js';
import { isTempEmail } from './config/emailGuard.js';
import { createCatalogRouter } from './routes/catalog.js';
import { logEvent, logError, maskEmail } from './config/logger.js';
import {
  botCheck,
  clearSessionCookie,
  clientIp,
  generateOtp,
  getSessionSecret,
  isProduction,
  nosqlGuard,
  requireSession,
  safeEqual,
  setSessionCookie
} from './config/security.js';
import {
  isEmail,
  isOtp,
  isPin,
  normalizeBills,
  normalizeEmail,
  normalizeItems,
  sanitizeText
} from './config/validation.js';

dotenv.config();

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pendingOtps = new Map();
const pendingResetOtps = new Map();

const MAX_TRIES = 5;
const LOCK_DURATION_MS = 5 * 60 * 60 * 1000; // 5 hours
const OTP_TTL_MS = 5 * 60 * 1000;
const RESET_OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

// Fail fast in the logs if production is running without a session secret.
getSessionSecret();

function formatRemainingLock(lockUntil) {
  const diffMs = Math.max(0, lockUntil - Date.now());
  const hrs = Math.floor(diffMs / (60 * 60 * 1000));
  const mins = Math.ceil((diffMs % (60 * 60 * 1000)) / (60 * 1000));
  if (hrs > 0) return `${hrs} hr ${mins} min`;
  return `${mins} min`;
}

async function recordFailedAttempt(db, existingMeta, email = '') {
  const attempts = (existingMeta?.failedAttempts || 0) + 1;
  if (attempts >= MAX_TRIES) {
    const lockUntil = Date.now() + LOCK_DURATION_MS;
    await db.collection('meta').updateOne(
      { _id: 'shop_profile' },
      { $set: { failedAttempts: 0, lockUntil, updatedAt: new Date() } }
    );
    logEvent('auth.account_locked', {
      email: maskEmail(email),
      attempts,
      lockUntil: new Date(lockUntil).toISOString()
    });
    return { locked: true, lockUntil, left: 0 };
  }
  await db.collection('meta').updateOne(
    { _id: 'shop_profile' },
    { $set: { failedAttempts: attempts, updatedAt: new Date() } }
  );
  logEvent('auth.failed_attempt', { email: maskEmail(email), attempts, triesLeft: MAX_TRIES - attempts });
  return { locked: false, lockUntil: 0, left: MAX_TRIES - attempts };
}

/* ---------- Security headers ---------- */
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'base-uri': ["'self'"],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        'form-action': ["'self'"],
        // 'unsafe-inline' is required: the partials use inline onclick handlers
        // and inline style attributes for the existing layout.
        'script-src': ["'self'", "'unsafe-inline'", 'https://unpkg.com', 'https://cdn.jsdelivr.net'],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'media-src': ["'self'", 'blob:', 'mediastream:'],
        'worker-src': ["'self'", 'blob:'],
        'manifest-src': ["'self'"],
        'connect-src': ["'self'", 'https://world.openfoodfacts.org', 'https://www.googleapis.com'],
        ...(isProduction() ? { 'upgrade-insecure-requests': [] } : {})
      }
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProduction() ? { maxAge: 15552000, includeSubDomains: true, preload: false } : false,
    xFrameOptions: { action: 'deny' }
  })
);

/* ---------- Force HTTPS in production (behind Render/Railway style proxies) ---------- */
if (isProduction()) {
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const host = String(req.headers.host || '');
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) return next();

    const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if ((forwarded || req.protocol) === 'https') return next();

    const configured = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const base = /^https:\/\//i.test(configured)
      ? configured
      : /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)
        ? `https://${host}`
        : '';
    if (!base) return next();

    logEvent('security.https_redirect', { host, path: req.originalUrl, ip: clientIp(req) });
    return res.redirect(301, `${base}${req.originalUrl}`);
  });
}

/* ---------- Strict CORS: same-origin plus an explicit allow-list ---------- */
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
      if (!isProduction() && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return callback(null, true);
      }
      logEvent('security.cors_blocked', { origin });
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    maxAge: 600
  })
);

app.use(express.json({ limit: '6mb' }));
app.use(cookieParser());

/* ---------- Rate limiting ---------- */
function rateLimitHandler(scope, message) {
  return (req, res) => {
    logEvent('security.rate_limited', { scope, path: req.path, ip: clientIp(req) });
    res.status(429).json({ error: message });
  };
}

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitHandler('api', 'Bahut zyada requests. Kripya kuch minute baad try karein.')
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 25,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitHandler('auth', 'Bahut zyada auth requests. Kripya 15 minute baad try karein.')
});

const workspaceLoadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: rateLimitHandler('workspace-load', 'Bahut zyada Sign In attempts. Kripya 15 minute baad try karein.')
});

app.use('/api', generalLimiter, nosqlGuard);
app.use('/api/auth', authLimiter);
app.use('/api/workspace/load', workspaceLoadLimiter);

/* ---------- Hide internal tooling outside development ---------- */
app.use((req, res, next) => {
  if (!isProduction()) return next();
  if (/^\/(test-[^/]*\.html|.*\.test\.html)$/i.test(req.path)) {
    return res.status(404).type('text/plain').send('Not found');
  }
  return next();
});

app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'ignore' }));

app.use(
  '/api/catalog',
  createCatalogRouter(
    async () => {
      const { db } = await getUserDb('mm_cat@a.co');
      return db;
    },
    { requireSession }
  )
);

app.get('/api/config', (_req, res) => {
  res.json({
    appName: process.env.APP_NAME || 'Munafa Mitra',
    defaultBgUrl: process.env.DEFAULT_BG_URL || '',
    contacts: {
      instagram: process.env.CONTACT_INSTAGRAM || '@mr_lulacoder',
      telegram: process.env.CONTACT_TELEGRAM || '@dr_nginx',
      x: process.env.CONTACT_X || 'alrin_here',
      whatsapp: process.env.CONTACT_WHATSAPP || '+14052559594'
    }
  });
});

// Step 1 of Sign Up
app.post('/api/auth/request-otp', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const shopName = sanitizeText(req.body?.shopName, 80) || 'My Kirana Shop';
    const pin = String(req.body?.pin ?? '').trim();

    if (!isEmail(email)) {
      return res.status(400).json({ error: 'Valid email is required' });
    }

    if (isTempEmail(email)) {
      return res.status(400).json({
        error: 'Sir, security reasons ki wajah se hum temporary mail (temp mail) use karne nahi de sakte. Kripya apna genuine personal ya business email use karein.'
      });
    }

    if (!isPin(pin)) {
      return res.status(400).json({ error: 'Shop PIN 4 se 6 digit ka numeric hona chahiye.' });
    }

    const bot = botCheck(req.body);
    if (!bot.ok) {
      logEvent('security.bot_blocked', { route: 'auth.request-otp', reason: bot.reason, ip: clientIp(req) });
      return res.status(400).json({ error: 'Request reject ho gayi. Page refresh karke dobara try karein.' });
    }

    const previous = pendingOtps.get(email);
    if (previous && Date.now() < previous.resendAfter) {
      const waitSec = Math.ceil((previous.resendAfter - Date.now()) / 1000);
      return res.status(429).json({
        error: `OTP abhi bheja gaya hai. Kripya ${waitSec} second baad dobara try karein.`
      });
    }

    const { db } = await getUserDb(email);
    const existingMeta = await db.collection('meta').findOne({ _id: 'shop_profile' });
    if (existingMeta?.verified) {
      return res.status(409).json({
        error: 'Yeh email pehle se registered hai. Kripya Sign In karein, ya PIN bhool gaye hain to "Forgot PIN?" use karein.'
      });
    }

    const otp = generateOtp();
    pendingOtps.set(email, {
      otp,
      shopName,
      pin,
      expiresAt: Date.now() + OTP_TTL_MS,
      resendAfter: Date.now() + OTP_RESEND_COOLDOWN_MS,
      attempts: 0
    });

    await sendOtpEmail(email, shopName, otp);
    logEvent('auth.otp_requested', { flow: 'signup', email: maskEmail(email), ip: clientIp(req) });
    res.json({
      ok: true,
      message: 'OTP bhej diya gaya hai! Kripya apna Inbox aur Spam / Junk folder dono check karein.'
    });
  } catch (err) {
    logError('auth.otp_request_failed', err, { flow: 'signup' });
    res.status(500).json({ error: 'Could not send OTP email. Check EMAIL_USER and EMAIL_PASS in .env' });
  }
});

// Step 2 of Sign Up
app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const otp = String(req.body?.otp ?? '').trim();
    const record = pendingOtps.get(email);

    if (!isEmail(email)) return res.status(400).json({ error: 'Valid email is required' });
    if (!isOtp(otp)) return res.status(400).json({ error: '6-digit OTP enter karein.' });
    if (!record) return res.status(400).json({ error: 'OTP not requested or expired' });
    if (Date.now() > record.expiresAt) {
      pendingOtps.delete(email);
      return res.status(400).json({ error: 'OTP expired. Please request again.' });
    }
    if (!safeEqual(record.otp, otp)) {
      record.attempts = (record.attempts || 0) + 1;
      if (record.attempts >= OTP_MAX_ATTEMPTS) {
        pendingOtps.delete(email);
        logEvent('auth.otp_locked', { flow: 'signup', email: maskEmail(email), ip: clientIp(req) });
        return res.status(429).json({ error: 'Bahut zyada galat OTP tries. Kripya naya OTP request karein.' });
      }
      logEvent('auth.otp_failed', {
        flow: 'signup',
        email: maskEmail(email),
        attempts: record.attempts,
        ip: clientIp(req)
      });
      return res.status(400).json({ error: 'Invalid OTP. Please check your email.' });
    }

    pendingOtps.delete(email);
    const { dbName, db } = await getUserDb(email);

    await db.collection('meta').updateOne(
      { _id: 'shop_profile' },
      {
        $set: {
          email,
          shopName: record.shopName,
          pin: record.pin,
          verified: true,
          dbName,
          failedAttempts: 0,
          lockUntil: 0,
          updatedAt: new Date()
        }
      },
      { upsert: true }
    );

    const items = await db.collection('items').find({}).toArray();
    const bills = await db.collection('bills').find({}).sort({ createdAt: -1 }).toArray();

    setSessionCookie(req, res, email);
    logEvent('auth.otp_verified', { flow: 'signup', email: maskEmail(email), dbName, ip: clientIp(req) });
    res.json({ ok: true, dbName, shopName: record.shopName, items, bills });
  } catch (err) {
    logError('auth.verify_otp_failed', err, { flow: 'signup' });
    res.status(500).json({ error: 'Verification failed' });
  }
});

// Forgot PIN Step 1: Request Reset OTP
app.post('/api/auth/forgot-pin/request-otp', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!isEmail(email)) {
      return res.status(400).json({ error: 'Valid email is required' });
    }

    const bot = botCheck(req.body);
    if (!bot.ok) {
      logEvent('security.bot_blocked', {
        route: 'auth.forgot-pin.request-otp',
        reason: bot.reason,
        ip: clientIp(req)
      });
      return res.status(400).json({ error: 'Request reject ho gayi. Page refresh karke dobara try karein.' });
    }

    const { db } = await getUserDb(email);
    const existingMeta = await db.collection('meta').findOne({ _id: 'shop_profile' });
    if (!existingMeta) {
      return res.status(404).json({ error: 'Account not found. Please Sign Up first.' });
    }

    if (existingMeta.lockUntil && Date.now() < existingMeta.lockUntil) {
      logEvent('auth.reset_blocked_locked', { email: maskEmail(email), ip: clientIp(req) });
      return res.status(429).json({
        error: `Account 5 galat tries ki wajah se locked hai. ${formatRemainingLock(existingMeta.lockUntil)} baad try karein.`
      });
    }

    const previous = pendingResetOtps.get(email);
    if (previous && Date.now() < previous.resendAfter) {
      const waitSec = Math.ceil((previous.resendAfter - Date.now()) / 1000);
      return res.status(429).json({
        error: `Reset OTP abhi bheja gaya hai. Kripya ${waitSec} second baad dobara try karein.`
      });
    }

    const otp = generateOtp();
    pendingResetOtps.set(email, {
      otp,
      expiresAt: Date.now() + RESET_OTP_TTL_MS,
      resendAfter: Date.now() + OTP_RESEND_COOLDOWN_MS,
      attempts: 0
    });

    await sendOtpEmail(email, existingMeta.shopName || 'Munafa Mitra', otp);
    logEvent('auth.reset_otp_requested', { email: maskEmail(email), ip: clientIp(req) });
    res.json({
      ok: true,
      message: 'Reset OTP bhej diya gaya hai! Inbox aur Spam folder check karein.'
    });
  } catch (err) {
    logError('auth.reset_otp_failed', err);
    res.status(500).json({ error: 'Could not send reset OTP email.' });
  }
});

// Forgot PIN Step 2: Verify OTP & Update PIN
app.post('/api/auth/forgot-pin/reset', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const otp = String(req.body?.otp ?? '').trim();
    const newPin = String(req.body?.newPin ?? '').trim();

    if (!isEmail(email) || !otp || !newPin) {
      return res.status(400).json({ error: 'Email, OTP aur Naya PIN required hai.' });
    }
    if (!isOtp(otp)) {
      return res.status(400).json({ error: '6-digit OTP enter karein.' });
    }
    if (!isPin(newPin)) {
      return res.status(400).json({ error: 'Naya Shop PIN 4 se 6 digit ka numeric hona chahiye.' });
    }

    const { db } = await getUserDb(email);
    const existingMeta = await db.collection('meta').findOne({ _id: 'shop_profile' });
    if (!existingMeta) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    if (existingMeta.lockUntil && Date.now() < existingMeta.lockUntil) {
      return res.status(429).json({
        error: `Account locked hai. ${formatRemainingLock(existingMeta.lockUntil)} baad try karein.`
      });
    }

    const record = pendingResetOtps.get(email);
    if (!record) return res.status(400).json({ error: 'Reset OTP request karein ya expire ho gaya hai.' });
    if (Date.now() > record.expiresAt) {
      pendingResetOtps.delete(email);
      return res.status(400).json({ error: 'OTP expired. Dobara request karein.' });
    }

    if (!safeEqual(record.otp, otp)) {
      const status = await recordFailedAttempt(db, existingMeta, email);
      if (status.locked) {
        pendingResetOtps.delete(email);
        return res.status(429).json({
          error: '5 galat tries ho chuke hain. Yeh account ab 5 ghante ke liye lock ho gaya hai.'
        });
      }
      return res.status(400).json({
        error: `Galat OTP. Sirf ${status.left} tries bache hain.`
      });
    }

    pendingResetOtps.delete(email);
    await db.collection('meta').updateOne(
      { _id: 'shop_profile' },
      { $set: { pin: newPin, failedAttempts: 0, lockUntil: 0, updatedAt: new Date() } }
    );

    logEvent('auth.pin_reset', { email: maskEmail(email), ip: clientIp(req) });
    res.json({ ok: true, message: 'PIN successfully reset ho gaya! Ab naye PIN se Sign In karein.' });
  } catch (err) {
    logError('auth.pin_reset_failed', err);
    res.status(500).json({ error: 'PIN reset failed.' });
  }
});

// Sign In with 5-try / 5-hour lock
app.post('/api/workspace/load', async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const pin = String(req.body?.pin ?? '').trim();
    if (!isEmail(email)) {
      return res.status(400).json({ error: 'Valid email is required' });
    }
    if (pin.length > 64) {
      return res.status(400).json({ error: 'Invalid Shop PIN.' });
    }

    const { dbName, db } = await getUserDb(email);
    const existingMeta = await db.collection('meta').findOne({ _id: 'shop_profile' });

    if (!existingMeta) {
      return res.status(404).json({ error: 'Account not found. Please Sign Up first.' });
    }

    if (existingMeta.lockUntil && Date.now() < existingMeta.lockUntil) {
      logEvent('auth.login_blocked_locked', { email: maskEmail(email), ip: clientIp(req) });
      return res.status(429).json({
        error: `Account 5 galat tries ki wajah se locked hai. ${formatRemainingLock(existingMeta.lockUntil)} baad login hoga.`
      });
    }

    // An account with no stored PIN must set one through the OTP reset flow
    // instead of being open to anyone who knows the email address.
    if (!existingMeta.pin) {
      clearSessionCookie(req, res);
      logEvent('auth.login_no_pin', { email: maskEmail(email), ip: clientIp(req) });
      return res.status(401).json({
        error: 'Is account par Shop PIN set nahi hai. Kripya "Forgot PIN?" se naya PIN set karke Sign In karein.'
      });
    }

    if (!safeEqual(existingMeta.pin, pin)) {
      const status = await recordFailedAttempt(db, existingMeta, email);
      if (status.locked) {
        return res.status(429).json({
          error: '5 galat tries ho chuke hain. Yeh account ab 5 ghante ke liye lock ho gaya hai.'
        });
      }
      return res.status(401).json({
        error: `Incorrect Shop PIN. (${status.left} tries left)`
      });
    }

    if (existingMeta.failedAttempts || existingMeta.lockUntil) {
      await db.collection('meta').updateOne(
        { _id: 'shop_profile' },
        { $set: { failedAttempts: 0, lockUntil: 0 } }
      );
    }

    const items = await db.collection('items').find({}).toArray();
    const bills = await db.collection('bills').find({}).sort({ createdAt: -1 }).toArray();

    setSessionCookie(req, res, email);
    logEvent('auth.login_success', { email: maskEmail(email), dbName, ip: clientIp(req) });
    res.json({ ok: true, dbName, shopName: existingMeta.shopName || 'My Kirana Shop', items, bills });
  } catch (err) {
    logError('auth.login_failed', err);
    res.status(500).json({ error: 'Failed to load workspace' });
  }
});

// Writes are bound to the signed session cookie, so a caller cannot swap the
// email in the body and overwrite another merchant's database (IDOR).
app.post('/api/workspace/save', requireSession, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!isEmail(email)) return res.status(400).json({ error: 'Email required' });

    if (email !== req.session.email) {
      logEvent('security.idor_blocked', {
        sessionEmail: maskEmail(req.session.email),
        requestedEmail: maskEmail(email),
        ip: clientIp(req)
      });
      return res.status(403).json({
        error: 'Yeh shop workspace aapke session se match nahi karta. Kripya dobara Sign In karein.'
      });
    }

    const shopName = sanitizeText(req.body?.shopName, 80) || 'My Kirana Shop';
    const items = normalizeItems(req.body?.items);
    const bills = normalizeBills(req.body?.bills);

    const { dbName, db } = await getUserDb(email);

    await db.collection('meta').updateOne(
      { _id: 'shop_profile' },
      { $set: { email, shopName, dbName, updatedAt: new Date() } },
      { upsert: true }
    );

    if (items) {
      await db.collection('items').deleteMany({});
      if (items.length) await db.collection('items').insertMany(items);
    }

    if (bills) {
      await db.collection('bills').deleteMany({});
      if (bills.length) await db.collection('bills').insertMany(bills);
    }

    logEvent('workspace.saved', {
      email: maskEmail(email),
      dbName,
      items: items ? items.length : 0,
      bills: bills ? bills.length : 0,
      ip: clientIp(req)
    });

    res.json({ ok: true, dbName });
  } catch (err) {
    logError('workspace.save_failed', err, { email: maskEmail(normalizeEmail(req.body?.email)) });
    res.status(500).json({ error: 'Save failed' });
  }
});

// Unknown API routes answer with JSON instead of the static HTML 404 page.
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Central error handler: no stack traces or driver internals in production.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  const status = Number(err?.status || err?.statusCode) || 500;
  logError('api.error', err, { method: req.method, path: req.originalUrl, status, ip: clientIp(req) });

  const safeStatus = status >= 400 && status < 600 ? status : 500;
  const fallback =
    safeStatus === 400
      ? 'Invalid request.'
      : safeStatus === 413
        ? 'Request too large.'
        : 'Something went wrong. Please try again.';

  res.status(safeStatus).json({
    error: isProduction() ? fallback : err?.message || fallback
  });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Munafa Mitra running on http://localhost:${PORT}`));
