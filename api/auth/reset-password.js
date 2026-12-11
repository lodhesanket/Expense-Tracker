import { getSql } from '../../server/db.js';
import { hashPassword } from '../../server/passwords.js';
import { applyCors, readJsonBody, requireMethod, sendJson } from '../../server/http.js';
import { hashToken } from '../../server/sessions.js';

export default async function resetPassword(req, res) {
  if (!applyCors(req, res)) return;
  if (!requireMethod(req, res, 'POST')) return;
  const body = readJsonBody(req, res);
  if (!body) return;

  const token = typeof body.token === 'string' ? body.token : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!token || token.length > 256) {
    return sendJson(res, 400, { error: 'Password reset link is invalid or expired.' });
  }
  if (password.length < 10 || password.length > 128) {
    return sendJson(res, 400, { error: 'Password must be between 10 and 128 characters.' });
  }

  try {
    const { salt, hash } = await hashPassword(password);
    const sql = getSql();
    const changed = await sql`
      WITH valid_token AS (
        UPDATE password_reset_tokens
           SET used_at = NOW()
         WHERE token_hash = ${hashToken(token)}
           AND used_at IS NULL
           AND expires_at > NOW()
        RETURNING user_id
      ),
      password_changed AS (
        UPDATE users AS u
           SET password_salt = ${salt},
               password_hash = ${hash},
               updated_at = NOW()
          FROM valid_token
         WHERE u.id = valid_token.user_id
        RETURNING u.id
      )
      DELETE FROM sessions
       WHERE user_id IN (SELECT id FROM password_changed)
      RETURNING user_id
    `;

    if (changed.length === 0) {
      return sendJson(res, 400, { error: 'Password reset link is invalid or expired.' });
    }
    return sendJson(res, 200, { message: 'Password updated. Sign in with your new password.' });
  } catch (error) {
    console.error('Password reset failed:', error.message);
    return sendJson(res, 500, { error: 'Could not reset the password.' });
  }
}
