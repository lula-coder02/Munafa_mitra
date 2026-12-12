/**
 * Structured server-side logging for auth, admin and security events.
 * Writes one JSON object per line so logs stay greppable on Render / Railway / PM2.
 * Never pass passwords, PINs or OTP codes into these helpers.
 */

function write(level, event, fields = {}) {
  const entry = { ts: new Date().toISOString(), level, event, ...fields };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else console.log(line);
}

/** Masks an email so audit logs stay useful without storing full PII. */
export function maskEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at < 1) return clean ? '***' : '';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const head = local.slice(0, 1);
  const tail = local.length > 2 ? local.slice(-1) : '';
  return `${head}***${tail}@${domain}`;
}

export function logEvent(event, fields = {}) {
  write('info', event, fields);
}

export function logWarn(event, fields = {}) {
  write('warn', event, fields);
}

/** Logs an error with its stack server-side only; never sent to the client. */
export function logError(event, err, fields = {}) {
  write('error', event, {
    ...fields,
    errorName: err?.name || 'Error',
    errorMessage: err?.message || String(err),
    stack: err?.stack
  });
}
