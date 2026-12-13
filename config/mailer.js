import nodemailer from 'nodemailer';
import dotenv from 'dotenv';

dotenv.config();

const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false, // 587 ke liye false (STARTTLS use hoga)
  requireTLS: true,
  family: 4, // IPv4 force karne ke liye
  connectionTimeout: 10000,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

export async function sendOtpEmail(toEmail, shopName, otp) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    throw new Error('EMAIL_USER or EMAIL_PASS missing in .env');
  }

  await transporter.sendMail({
    from: `"Munafa Mitra" <${process.env.EMAIL_USER}>`,
    to: toEmail,
    subject: `${otp} is your Munafa Mitra verification code`,
    html: `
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
  });
}