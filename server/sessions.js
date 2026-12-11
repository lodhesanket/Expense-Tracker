import { createHash } from 'node:crypto';
import { getSql } from './db.js';
import { createOpaqueToken } from './passwords.js';

const COOKIE_NAME = 'expense_session';
const SESSION_DAYS = 30;

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function getCookieValue(req, name) {
  const cookieHeader = req.headers.cookie ?? '';
  for (const pair of cookieHeader.split(';')) {
    const [key, ...parts] = pair.trim().split('=');
    if (key === name) {
      return parts.join('=');
    }
  }
  return '';
}

export async function createSession(userId, res) {
  const token = createOpaqueToken();
  const tokenHash = hashToken(token);
  const sql = getSql();

  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${tokenHash}, ${userId}, NOW() + INTERVAL '30 days')
  `;
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${SESSION_DAYS * 86400}`
  );
}

export async function getSessionUser(req) {
  const token = getCookieValue(req, COOKIE_NAME);
  if (!token) {
    return null;
  }

  const sql = getSql();
  const rows = await sql`
    SELECT u.id, u.email, u.role
      FROM sessions s
      JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ${hashToken(token)}
       AND s.expires_at > NOW()
       AND u.email_verified_at IS NOT NULL
     LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function destroySession(req, res) {
  const token = getCookieValue(req, COOKIE_NAME);
  if (token) {
    const sql = getSql();
    await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
  }
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`
  );
}

