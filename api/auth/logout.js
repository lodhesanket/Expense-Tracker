import { applyCors, requireMethod, sendJson } from '../../server/http.js';
import { destroySession } from '../../server/sessions.js';

export default async function logout(req, res) {
  if (!applyCors(req, res)) return;
  if (!requireMethod(req, res, 'POST')) return;

  try {
    await destroySession(req, res);
    return sendJson(res, 200, { message: 'Signed out.' });
  } catch (error) {
    console.error('Sign-out failed:', error.message);
    return sendJson(res, 500, { error: 'Could not sign out.' });
  }
}
