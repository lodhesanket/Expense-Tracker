import { getSql } from '../../server/db.js';
import { applyCors, readJsonBody, requireMethod, sendJson } from '../../server/http.js';
import { verifyPassword } from '../../server/passwords.js';
import { createSession } from '../../server/sessions.js';

export default async function login(req, res) {
  if (!applyCors(req, res)) return;
  if (!requireMethod(req, res, 'POST')) return;
  const body = readJsonBody(req, res);
  if (!body) return;

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) {
    return sendJson(res, 400, { error: 'Enter your email and password.' });
  }

  try {
    const sql = getSql();
    const rows = await sql`
      SELECT id, email, role, password_salt, password_hash, email_verified_at
        FROM users
       WHERE email = ${email}
       LIMIT 1
    `;
    const user = rows[0];
    if (!user || !(await verifyPassword(password, user.password_salt, user.password_hash))) {
      return sendJson(res, 401, { error: 'Email or password is incorrect.' });
    }
    if (!user.email_verified_at) {
      return sendJson(res, 403, { error: 'Verify your email before signing in.' });
    }

    await createSession(user.id, res);
    return sendJson(res, 200, {
      user: { id: user.id, email: user.email, role: user.role },
    });
  } catch (error) {
    console.error('Sign-in failed:', error.message);
    return sendJson(res, 500, { error: 'Could not sign in.' });
  }
}
