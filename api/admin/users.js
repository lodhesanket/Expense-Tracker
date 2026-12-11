import { getSql } from '../../server/db.js';
import { applyCors, readJsonBody, sendJson } from '../../server/http.js';
import { getSessionUser } from '../../server/sessions.js';

export default async function adminUsers(req, res) {
  if (!applyCors(req, res)) return;
  if (!['GET', 'PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH, OPTIONS');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  try {
    const actor = await getSessionUser(req);
    if (!actor) {
      return sendJson(res, 401, { error: 'Sign in to continue.' });
    }
    if (actor.role !== 'admin') {
      return sendJson(res, 403, { error: 'Admin access is required.' });
    }

    const sql = getSql();
    if (req.method === 'GET') {
      const users = await sql`
        SELECT id, email, role, email_verified_at, created_at
          FROM users
         ORDER BY created_at DESC
      `;
      return sendJson(res, 200, { users });
    }

    const body = readJsonBody(req, res);
    if (!body) return;
    const targetUserId = typeof body.userId === 'string' ? body.userId : '';
    const role = body.role;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        targetUserId
      ) ||
      !['user', 'admin'].includes(role)
    ) {
      return sendJson(res, 400, { error: 'Provide a valid user ID and role.' });
    }
    if (targetUserId === actor.id) {
      return sendJson(res, 400, { error: 'You cannot change your own role.' });
    }

    const changed = await sql`
      WITH role_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(1685349482)
      ),
      updated AS (
        UPDATE users
           SET role = ${role}, updated_at = NOW()
          FROM role_lock
         WHERE id = ${targetUserId}
           AND (
             ${role} = 'admin'
             OR (SELECT COUNT(*) FROM users WHERE role = 'admin') > 1
           )
        RETURNING id, email, role
      ),
      audited AS (
        INSERT INTO admin_audit_logs (actor_user_id, action, target_user_id, details)
        SELECT ${actor.id}, 'user_role_changed', id, jsonb_build_object('role', role)
          FROM updated
        RETURNING target_user_id
      )
      SELECT updated.id, updated.email, updated.role
        FROM updated
        JOIN audited ON audited.target_user_id = updated.id
    `;
    if (!changed[0]) {
      return sendJson(res, 404, {
        error: 'User was not found or the last admin cannot be demoted.',
      });
    }
    return sendJson(res, 200, { user: changed[0] });
  } catch (error) {
    console.error('Admin user operation failed:', error.message);
    return sendJson(res, 500, { error: 'Could not complete the admin operation.' });
  }
}
