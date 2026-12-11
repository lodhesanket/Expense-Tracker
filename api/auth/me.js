import { applyCors, sendJson, requireMethod } from '../../server/http.js';
import { getSessionUser } from '../../server/sessions.js';

export default async function currentUser(req, res) {
  if (!applyCors(req, res)) return;
  if (!requireMethod(req, res, 'GET')) return;

  try {
    const user = await getSessionUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Sign in to continue.' });
    }
    return sendJson(res, 200, {
      user: { id: user.id, email: user.email, role: user.role },
    });
  } catch (error) {
    console.error('Session lookup failed:', error.message);
    return sendJson(res, 500, { error: 'Could not verify the current session.' });
  }
}
