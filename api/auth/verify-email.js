import { getSql } from '../../server/db.js';
import { applyCors, sendHtml, sendJson } from '../../server/http.js';
import { hashToken } from '../../server/sessions.js';

const RESULT_PAGE = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Expense Tracker email verification</title>
<body style="font:16px system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:24px;color:#1d1d1b">
<h1>Email verified</h1><p>Your account is ready. Return to Expense Tracker and sign in.</p>
</body></html>`;

export default async function verifyEmail(req, res) {
  if (!applyCors(req, res)) return;
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  const url = new URL(req.url, 'https://expense-tracker.invalid');
  const token = url.searchParams.get('token') ?? '';
  if (!token || token.length > 256) {
    return sendHtml(res, 400, '<h1>Invalid verification link</h1>');
  }

  try {
    const sql = getSql();
    const initialAdminEmail = (process.env.INITIAL_ADMIN_EMAIL ?? '').trim().toLowerCase();
    const verified = await sql`
      WITH consumed AS (
        UPDATE email_verification_tokens
           SET used_at = NOW()
         WHERE token_hash = ${hashToken(token)}
           AND used_at IS NULL
           AND expires_at > NOW()
        RETURNING user_id
      )
      UPDATE users AS u
         SET email_verified_at = COALESCE(u.email_verified_at, NOW()),
             role = CASE
               WHEN lower(u.email) = ${initialAdminEmail}
                AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')
               THEN 'admin'
               ELSE u.role
             END,
             updated_at = NOW()
        FROM consumed
       WHERE u.id = consumed.user_id
      RETURNING u.id
    `;

    if (!verified[0]) {
      return sendHtml(res, 400, '<h1>This verification link is invalid or expired</h1>');
    }
    return sendHtml(res, 200, RESULT_PAGE);
  } catch (error) {
    console.error('Email verification failed:', error.message);
    return sendHtml(res, 500, '<h1>Could not verify email</h1><p>Please try again later.</p>');
  }
}
