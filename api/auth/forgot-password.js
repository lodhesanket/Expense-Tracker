import { getSql } from '../../server/db.js';
import { sendAppEmail } from '../../server/mailer.js';
import { createOpaqueToken } from '../../server/passwords.js';
import { applyCors, readJsonBody, requireMethod, sendJson } from '../../server/http.js';
import { hashToken } from '../../server/sessions.js';

const GENERIC_RESPONSE = {
  message: 'If a verified account uses that email, password reset instructions will be sent.',
};
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function forgotPassword(req, res) {
  if (!applyCors(req, res)) return;
  if (!requireMethod(req, res, 'POST')) return;
  const body = readJsonBody(req, res);
  if (!body) return;

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return sendJson(res, 400, { error: 'Enter a valid email address.' });
  }

  const appBaseUrl = process.env.APP_BASE_URL?.replace(/\/+$/, '');
  if (!appBaseUrl) {
    return sendJson(res, 503, { error: 'Password reset email is not configured.' });
  }

  try {
    const sql = getSql();
    const users = await sql`
      SELECT id
        FROM users
       WHERE email = ${email} AND email_verified_at IS NOT NULL
       LIMIT 1
    `;
    if (!users[0]) {
      return sendJson(res, 200, GENERIC_RESPONSE);
    }

    const token = createOpaqueToken();
    await sql`
      UPDATE password_reset_tokens
         SET used_at = NOW()
       WHERE user_id = ${users[0].id} AND used_at IS NULL
    `;
    await sql`
      INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
      VALUES (${hashToken(token)}, ${users[0].id}, NOW() + INTERVAL '30 minutes')
    `;

    const resetUrl = `${appBaseUrl}/?reset_token=${encodeURIComponent(token)}#/login`;
    try {
      await sendAppEmail({
        to: email,
        subject: 'Reset your Expense Tracker password',
        text: `Reset your password using this link: ${resetUrl}`,
        html: `<p>Use this link to reset your Expense Tracker password:</p><p><a href="${resetUrl}">Reset password</a></p><p>This link expires in 30 minutes.</p>`,
      });
    } catch (error) {
      console.error('Could not send password reset email:', error.message);
    }

    return sendJson(res, 200, GENERIC_RESPONSE);
  } catch (error) {
    console.error('Password reset request failed:', error.message);
    return sendJson(res, 500, { error: 'Could not process the password reset request.' });
  }
}
