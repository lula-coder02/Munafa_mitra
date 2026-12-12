import { store } from './state.js';
import { renderAll } from './inventory.js';

const SESSION_KEY = 'mm_session';
let otpSent = false;
let authFormOpenedAt = Date.now();

// Honeypot + timing fields for the server-side bot check on OTP requests.
function botFields() {
  const trap = document.getElementById('auth-hp');
  return { hp: trap ? trap.value : '', formTs: authFormOpenedAt };
}

function setSessionCookie(value, days = 30) {
  const maxAge = days * 24 * 60 * 60;
  document.cookie = `${SESSION_KEY}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

function getSessionCookie() {
  const prefix = `${SESSION_KEY}=`;
  const parts = document.cookie.split(';');
  for (let p of parts) {
    p = p.trim();
    if (p.startsWith(prefix)) return decodeURIComponent(p.slice(prefix.length));
  }
  return '';
}

function clearSessionStorage() {
  try { localStorage.removeItem(SESSION_KEY); } catch {}
  document.cookie = `${SESSION_KEY}=; path=/; max-age=0; SameSite=Lax`;
}

function saveSession(email, pin) {
  const payload = JSON.stringify({ email, pin: pin || '' });
  try { localStorage.setItem(SESSION_KEY, payload); } catch {}
  setSessionCookie(payload, 30);
}

function readSession() {
  let raw = '';
  try { raw = localStorage.getItem(SESSION_KEY) || ''; } catch {}
  if (!raw) raw = getSessionCookie();
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export async function initConfig() {
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeAuthModal();
      document.getElementById('wa-modal')?.classList.remove('open');
      document.getElementById('receipt-modal')?.classList.remove('open');
    }
  });

  try {
    const res = await fetch('/api/config');
    const cfg = await res.json();
    if (cfg.contacts) {
      const ig = cfg.contacts.instagram.replace(/^@/, '');
      const tg = cfg.contacts.telegram.replace(/^@/, '');
      const xh = cfg.contacts.x.replace(/^@/, '');
      const waDigits = cfg.contacts.whatsapp.replace(/\D/g, '');

      document.getElementById('txt-instagram').textContent = cfg.contacts.instagram;
      document.getElementById('link-instagram').href = `https://instagram.com/${ig}`;
      document.getElementById('txt-telegram').textContent = cfg.contacts.telegram;
      document.getElementById('link-telegram').href = `https://t.me/${tg}`;
      document.getElementById('txt-x').textContent = cfg.contacts.x;
      document.getElementById('link-x').href = `https://x.com/${xh}`;
      document.getElementById('txt-whatsapp').textContent = cfg.contacts.whatsapp;
      document.getElementById('link-whatsapp').href = `https://wa.me/${waDigits}`;
    }
  } catch (e) {
    console.warn('Config load skipped', e);
  }

  await restoreSession();
}

async function restoreSession() {
  const saved = readSession();
  if (!saved?.email) return;

  try {
    const res = await fetch('/api/workspace/load', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: saved.email, pin: saved.pin || '' })
    });

    if (res.status === 401 || res.status === 404) {
      clearSessionStorage();
      return;
    }
    if (!res.ok) return;

    const data = await res.json();
    await openWorkspace(saved.email, data);
  } catch (e) {
    console.warn('Session restore failed:', e);
  }
}

export function togglePinVisibility() {
  const input = document.getElementById('login-pin');
  const useEl = document.querySelector('#pin-eye-icon use');
  const isPass = input.type === 'password';
  input.type = isPass ? 'text' : 'password';
  useEl.setAttribute('href', isPass ? '#ic-eye' : '#ic-eye-off');
}

function setStatus(msg, isError = false) {
  const el = document.getElementById('auth-status-msg');
  if (!el) return;
  el.textContent = msg || '';
  el.style.color = isError ? '#fda4af' : '#fde68a';
  el.classList.toggle('hidden', !msg);
}

export function setAuthMode(mode) {
  store.authMode = mode;
  otpSent = false;
  authFormOpenedAt = Date.now();
  const isSignUp = mode === 'signup';
  const isForgot = mode === 'forgot';

  document.getElementById('tab-signin').classList.toggle('active', mode === 'signin');
  document.getElementById('tab-signup').classList.toggle('active', isSignUp);

  document.getElementById('auth-modal-title').textContent = isForgot
    ? 'Reset Shop PIN'
    : isSignUp ? 'Create Account' : 'Welcome back!';

  document.getElementById('auth-modal-desc').textContent = isForgot
    ? 'Apna registered email daalein — 6-digit OTP se naya PIN set karein.'
    : isSignUp
      ? 'Apni dukan register karein — email par 6-digit OTP aayega.'
      : 'Sign in to access your shop billing, stock & khata.';

  document.getElementById('shop-field-wrap').classList.toggle('hidden', !isSignUp);
  document.getElementById('otp-field-wrap').classList.add('hidden');
  document.getElementById('login-otp').value = '';

  const pinField = document.getElementById('login-pin')?.closest('.field') || document.getElementById('login-pin')?.parentElement;
  if (pinField) pinField.classList.toggle('hidden', isForgot);

  const forgotLink = document.getElementById('forgot-pin-link');
  if (forgotLink) forgotLink.classList.toggle('hidden', mode !== 'signin');

  document.getElementById('pin-label').textContent = isForgot
    ? 'New Shop PIN'
    : isSignUp ? 'Create Shop PIN' : 'Shop PIN';

  document.getElementById('auth-submit-text').textContent = isForgot
    ? 'Send Reset OTP'
    : isSignUp ? 'Send Verification OTP' : 'Sign In';

  setStatus('');

  const promptEl = document.getElementById('auth-switch-prompt');
  const actionEl = document.getElementById('auth-switch-action');
  if (isForgot) {
    promptEl.textContent = 'PIN yaad aa gaya?';
    actionEl.textContent = 'Back to Sign In';
    actionEl.onclick = () => setAuthMode('signin');
  } else {
    promptEl.textContent = isSignUp ? 'Already have an account?' : "Don't have an account?";
    actionEl.textContent = isSignUp ? 'Sign In' : 'Sign Up';
    actionEl.onclick = () => setAuthMode(isSignUp ? 'signin' : 'signup');
  }
}

export function openAuthModal(mode = 'signin') {
  setAuthMode(mode);
  document.getElementById('auth-modal').classList.add('open');
  const firstInput = mode === 'signup' ? document.getElementById('login-shop') : document.getElementById('login-email');
  setTimeout(() => firstInput?.focus(), 60);
}

export function closeAuthModal() {
  document.getElementById('auth-modal')?.classList.remove('open');
}

async function openWorkspace(email, data) {
  store.user = { email, shopName: data.shopName, dbName: data.dbName };
  store.items = data.items || [];
  store.bills = data.bills || [];
  store.cart = [];
  store.lastBill = store.bills[0] || null;

  closeAuthModal();
  document.body.classList.add('authenticated');
  document.getElementById('landing-view').classList.add('hidden');
  document.getElementById('workspace-view').classList.remove('hidden');
  document.getElementById('public-nav-links').classList.add('hidden');
  document.getElementById('nav-signin-btn').classList.add('hidden');
  document.getElementById('nav-signup-btn').classList.add('hidden');
  document.getElementById('nav-logout-btn').classList.remove('hidden');
  document.getElementById('db-pill').classList.remove('hidden');

  document.getElementById('db-pill-text').textContent = store.user.shopName;
  document.getElementById('ws-shop-title').textContent = store.user.shopName;
  document.getElementById('ws-user-meta').textContent = `Logged in: ${store.user.email}`;

  renderAll();
}

export async function loginUser() {
  const email = document.getElementById('login-email').value.trim().toLowerCase();
  const pin = document.getElementById('login-pin').value.trim();
  const shopName = document.getElementById('login-shop').value.trim() || 'My Kirana Shop';
  const btn = document.getElementById('auth-submit-btn');

  if (!email || !email.includes('@')) return setStatus('Valid email enter karein.', true);

  btn.disabled = true;
  try {
    if (store.authMode === 'forgot') {
      if (!otpSent) {
        setStatus('Sending 6-digit Reset OTP...');
        const res = await fetch('/api/auth/forgot-pin/request-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, ...botFields() })
        });
        const data = await res.json();
        if (!res.ok) return setStatus(data.error || 'Failed to send reset OTP', true);

        otpSent = true;
        document.getElementById('otp-field-wrap').classList.remove('hidden');
        const pinField = document.getElementById('login-pin')?.closest('.field') || document.getElementById('login-pin')?.parentElement;
        if (pinField) pinField.classList.remove('hidden');
        document.getElementById('login-pin').value = '';
        document.getElementById('auth-submit-text').textContent = 'Verify OTP & Reset PIN';
        setStatus(data.message || 'Reset OTP bhej diya gaya hai!');
        document.getElementById('login-otp').focus();
        return;
      }

      const otp = document.getElementById('login-otp').value.trim();
      if (otp.length !== 6) return setStatus('6-digit OTP enter karein.', true);
      if (!pin) return setStatus('Naya Shop PIN enter karein.', true);

      setStatus('Resetting Shop PIN...');
      const res = await fetch('/api/auth/forgot-pin/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp, newPin: pin })
      });
      const data = await res.json();
      if (!res.ok) return setStatus(data.error || 'PIN reset failed', true);

      setAuthMode('signin');
      document.getElementById('login-email').value = email;
      document.getElementById('login-pin').value = '';
      setStatus(data.message || 'PIN reset ho gaya! Ab Sign In karein.');
      return;
    }

    if (store.authMode === 'signup') {
      if (!otpSent) {
        setStatus('Sending 6-digit OTP to your email...');
        const res = await fetch('/api/auth/request-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, shopName, pin, ...botFields() })
        });
        const data = await res.json();
        if (!res.ok) return setStatus(data.error || 'Failed to send OTP', true);

        otpSent = true;
        document.getElementById('otp-field-wrap').classList.remove('hidden');
        document.getElementById('auth-submit-text').textContent = 'Verify OTP & Create Account';
        setStatus(data.message || 'OTP bhej diya gaya hai! Kripya apna Inbox aur Spam / Junk folder dono check karein.');
        document.getElementById('login-otp').focus();
        return;
      }

      const otp = document.getElementById('login-otp').value.trim();
      if (otp.length !== 6) return setStatus('6-digit OTP enter karein.', true);

      setStatus('Verifying OTP...');
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp })
      });
      const data = await res.json();
      if (!res.ok) return setStatus(data.error || 'OTP verification failed', true);

      saveSession(email, pin);
      await openWorkspace(email, data);
      return;
    }

    setStatus('Signing in...');
    const res = await fetch('/api/workspace/load', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, pin })
    });
    const data = await res.json();
    if (!res.ok) return setStatus(data.error || 'Sign in failed', true);

    saveSession(email, pin);
    await openWorkspace(email, data);
  } finally {
    btn.disabled = false;
  }
}

export function logoutUser() {
  clearSessionStorage();
  store.user = null;
  document.body.classList.remove('authenticated');
  document.getElementById('landing-view').classList.remove('hidden');
  document.getElementById('workspace-view').classList.add('hidden');
  document.getElementById('public-nav-links').classList.remove('hidden');
  document.getElementById('nav-signin-btn').classList.remove('hidden');
  document.getElementById('nav-signup-btn').classList.remove('hidden');
  document.getElementById('nav-logout-btn').classList.add('hidden');
  document.getElementById('db-pill').classList.add('hidden');
}
