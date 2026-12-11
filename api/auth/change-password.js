import { getSql } from '../../server/db.js';
import { hashPassword, verifyPassword } from '../../server/passwords.js';
import { applyCors, readJsonBody, requireMethod, sendJson } from '../../server/http.js';
import { createSession, getSessionUser } from '../../server/sessions.js';

export default async function changePassword(req, res) {
  if (!applyCors(req, res)) return;
  if (!requireMethod(req, res, 'POST')) return;
  const body = readJsonBody(req, res);
  if (!body) return;

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (newPassword.length < 10 || newPassword.length > 128) {
    return sendJson(res, 400, { error: 'New password must be between 10 and 128 characters.' });
  }

  try {
    const user = await getSessionUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Sign in to change your password.' });
    }

    const sql = getSql();
    const rows = await sql`
      SELECT password_salt, password_hash
        FROM users
       WHERE id = ${user.id}
       LIMIT 1
    `;
    if (!rows[0] || !(await verifyPassword(currentPassword, rows[0].password_salt, rows[0].password_hash))) {
      return sendJson(res, 403, { error: 'Current password is incorrect.' });
    }

    const { salt, hash } = await hashPassword(newPassword);
    await sql`UPDATE users SET password_salt = ${salt}, password_hash = ${hash}, updated_at = NOW() WHERE id = ${user.id}`;
    await sql`DELETE FROM sessions WHERE user_id = ${user.id}`;
    await createSession(user.id, res);
    return sendJson(res, 200, { message: 'Password updated.' });
  } catch (error) {
    console.error('Password change failed:', error.message);
    return sendJson(res, 500, { error: 'Could not update the password.' });
  }
}
