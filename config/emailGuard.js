const ALLOWED_PROVIDERS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.in',
  'yahoo.co.in',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'zoho.com',
  'zohomail.in',
  'rediffmail.com',
  'proton.me',
  'protonmail.com',
  'aol.com'
]);

export function isTempEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const parts = clean.split('@');
  if (parts.length !== 2) return true;

  const [localPart, domain] = parts;

  // Sirf trusted email providers allow karo (saare rotating temp-mail domains block)
  if (!ALLOWED_PROVIDERS.has(domain)) return true;

  // Gmail "+" alias trick block karo
  if ((domain === 'gmail.com' || domain === 'googlemail.com') && localPart.includes('+')) {
    return true;
  }

  return false;
}
