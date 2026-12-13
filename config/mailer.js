import dotenv from 'dotenv';

dotenv.config();

export async function sendOtpEmail(toEmail, shopName, otp) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.EMAIL_USER;

  if (!apiKey || !senderEmail) {
    throw new Error('BREVO_API_KEY or EMAIL_USER missing in environment');
  }

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      sender: { name: 'Munafa Mitra', email: senderEmail },
      to: [{ email: toEmail }],
      subject: `${otp} is your Munafa Mitra verification code`,
      htmlContent: `
        <div style="font-family:Inter,Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;background:#14192e;color:#ffffff;border-radius:16px;border:1px solid #2b345c;">
          <h2 style="margin:0 0 8px;color:#fde68a;">Munafa Mitra</h2>
          <p style="margin:0 0 18px;color:#cbd5e1;font-size:14px;">
            Welcome <strong>${shopName}</strong>! Use the 6-digit OTP below to verify your email and unlock your private shop workspace.
          </p>
          <div style="font-size:30px;font-weight:700;letter-spacing:8px;text-align:center;padding:14px;background:rgba(255,255,255,0.08);border-radius:12px;color:#ffffff;margin-bottom:18px;">
            ${otp}
          </div>
          <p style="margin:0;color:#94a3b8;font-size:12px;">
            This code expires in 5 minutes. If you did not request this, please ignore this email.
          </p>
        </div>
      `
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Brevo API error (${res.status}): ${errText}`);
  }
}