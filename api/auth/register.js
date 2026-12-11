import { getSql } from '../../server/db.js';
import { sendAppEmail } from '../../server/mailer.js';
import { hashPassword, createOpaqueToken, verifyPassword } from '../../server/passwords.js';
import { applyCors, readJsonBody, requireMethod, sendJson } from '../../server/http.js';
import { hashToken } from '../../server/sessions.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_CATEGORIES = [
  ['Food', '#C2410C'],
  ['Shopping', '#7138C5'],
  ['Travel', '#1D4ED8'],
  ['Bills', '#54249C'],
  ['Other', '#6B7280'],
];

export default async function register(req, res) {
  if (!applyCors(req, res)) return;
  if (!requireMethod(req, res, 'POST')) return;
  const body = readJsonBody(req, res);
  if (!body) return;

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return sendJson(res, 400, { error: 'Enter a valid email address.' });
  }
  if (password.length < 10 || password.length > 128) {
    return sendJson(res, 400, { error: 'Password must be between 10 and 128 characters.' });
  }

  const appBaseUrl = process.env.APP_BASE_URL?.replace(/\/+$/, '');
  if (!appBaseUrl) {
    return sendJson(res, 503, { error: 'Account verification email is not configured.' });
  }

  try {
    const sql = getSql();
    const matches = await sql`
      SELECT id, password_salt, password_hash, email_verified_at
        FROM users
       WHERE email = ${email}
       LIMIT 1
    `;
    let userId;

    if (matches[0]) {
      const existing = matches[0];
      if (existing.email_verified_at) {
        return sendJson(res, 409, { error: 'An account already uses this email.' });
      }
      const passwordMatches = await verifyPassword(
        password,
        existing.password_salt,
        existing.password_hash
      );
      if (!passwordMatches) {
        return sendJson(res, 409, {
          error: 'An unverified account exists. Use its original password to resend verification.',
        });
      }
      userId = existing.id;
    } else {
      const { salt, hash } = await hashPassword(password);
      const inserted = await sql`
        INSERT INTO users (id, email, password_salt, password_hash)
        VALUES (gen_random_uuid(), ${email}, ${salt}, ${hash})
        RETURNING id
      `;
      userId = inserted[0].id;
    }

    for (const [name, color] of DEFAULT_CATEGORIES) {
      await sql`
        INSERT INTO categories (user_id, name, color)
        VALUES (${userId}, ${name}, ${color})
        ON CONFLICT (user_id, name) DO NOTHING
      `;
    }

    const recentTokens = await sql`
      SELECT COUNT(*) AS count
        FROM email_verification_tokens
       WHERE user_id = ${userId}
         AND created_at > NOW() - INTERVAL '1 hour'
    `;
    if (Number(recentTokens[0]?.count ?? 0) >= 3) {
      return sendJson(res, 429, {
        error: 'Too many verification emails were requested. Try again later.',
      });
    }

    await sql`
      UPDATE email_verification_tokens
         SET used_at = NOW()
       WHERE user_id = ${userId} AND used_at IS NULL
    `;
    const verificationToken = createOpaqueToken();
    await sql`
      INSERT INTO email_verification_tokens (token_hash, user_id, expires_at)
      VALUES (${hashToken(verificationToken)}, ${userId}, NOW() + INTERVAL '24 hours')
    `;

    const verifyUrl = `${appBaseUrl}/api/auth/verify-email?token=${encodeURIComponent(verificationToken)}`;
    try {
      await sendAppEmail({
        to: email,
        subject: 'Verify your Expense Tracker account',
        text: `Verify your account using this link: ${verifyUrl}`,
        html: `<p>Verify your Expense Tracker account:</p><p><a href="${verifyUrl}">Verify email address</a></p><p>This link expires in 24 hours.</p>`,
      });
    } catch (error) {
      console.error('Could not send account verification email:', error.message);
      return sendJson(res, 503, {
        error: 'Account created, but verification email could not be sent. Check SMTP settings and retry.',
      });
    }

    return sendJson(res, 201, {
      message: 'Account created. Check your email to verify it before signing in.',
    });
  } catch (error) {
    console.error('Account registration failed:', error.message);
    return sendJson(res, 500, { error: 'Could not create the account.' });
  }
}
