// src/auth/authService.ts
// Local authentication service separating demo credentials from hashed local production credentials.
// Never stores plaintext passwords in localStorage or sessionStorage.

const CREDENTIAL_KEY = 'expense_tracker_auth_cred_v1';
const SESSION_KEY = 'expense_tracker_auth_session_v1';

// Demo verifier only active when running in Vite dev/demo mode or before first production setup
const DEMO_USERNAME = 'user';
const DEMO_SALT = 'expense-demo-salt-v1';
const DEMO_DIGEST = 'c374b291bab771e29dce70b0fffa653494f31a15e8e1782def514b6e346b9dcc';

const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days when Remember Me is checked

export interface StoredCredential {
  username: string;
  salt: string;
  hash: string;
  mode: 'local';
  updatedAt: string;
}

export interface AuthSession {
  token: string;
  username: string;
  mode: 'demo' | 'local';
  issuedAt: string;
  expiresAt: string;
}

export type LoginResult =
  | { status: 'authenticated'; session: AuthSession }
  | { status: 'must_change_password'; username: string };

// Check whether demo authentication is allowed in the current build environment
export function isDemoAuthMode(): boolean {
  return Boolean(import.meta.env?.DEV) || import.meta.env?.VITE_DEMO_AUTH === 'true';
}

// Generate cryptographically random hex string for salts and opaque session tokens
function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Hash salt + password using Web Crypto SHA-256
export async function hashPassword(salt: string, password: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Constant-time string comparison to avoid timing leaks on hash comparison
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Read custom hashed credentials if the user has configured a local password
export function getStoredCredential(): StoredCredential | null {
  try {
    const raw = globalThis.localStorage.getItem(CREDENTIAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCredential>;
    if (
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string'
    ) {
      return parsed as StoredCredential;
    }
    return null;
  } catch {
    return null;
  }
}

// Validate stored session token from sessionStorage (tab) or localStorage (remembered)
export function getActiveSession(): AuthSession | null {
  const stores: Storage[] = [globalThis.sessionStorage, globalThis.localStorage];
  for (const store of stores) {
    try {
      const raw = store.getItem(SESSION_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<AuthSession>;
      if (
        typeof parsed.token !== 'string' ||
        parsed.token.length < 16 ||
        typeof parsed.username !== 'string' ||
        typeof parsed.expiresAt !== 'string'
      ) {
        continue;
      }
      if (Date.now() >= Date.parse(parsed.expiresAt)) {
        store.removeItem(SESSION_KEY);
        continue;
      }
      return parsed as AuthSession;
    } catch {
      continue;
    }
  }
  return null;
}

function createAndPersistSession(
  username: string,
  mode: 'demo' | 'local',
  rememberMe: boolean
): AuthSession {
  const now = Date.now();
  const session: AuthSession = {
    token: randomHex(24),
    username,
    mode,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_DURATION_MS).toISOString(),
  };

  // Clear previous session in both stores before writing the new one
  globalThis.sessionStorage.removeItem(SESSION_KEY);
  globalThis.localStorage.removeItem(SESSION_KEY);

  const targetStore = rememberMe ? globalThis.localStorage : globalThis.sessionStorage;
  targetStore.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

// Authenticate username + password against either custom hashed credentials or demo verifier
export async function loginWithCredentials(
  rawUsername: string,
  password: string,
  rememberMe: boolean
): Promise<LoginResult> {
  const username = rawUsername.trim();
  if (!username) {
    throw new Error('Enter your username');
  }
  if (!password) {
    throw new Error('Enter your password');
  }

  const stored = getStoredCredential();
  if (stored) {
    if (username !== stored.username) {
      throw new Error('Invalid username or password');
    }
    const candidateHash = await hashPassword(stored.salt, password);
    if (!timingSafeEqual(candidateHash, stored.hash)) {
      throw new Error('Invalid username or password');
    }
    const session = createAndPersistSession(stored.username, 'local', rememberMe);
    return { status: 'authenticated', session };
  }

  // No custom password configured yet: verify against the demo digest
  if (username !== DEMO_USERNAME) {
    throw new Error('Invalid username or password');
  }
  const candidateDemoHash = await hashPassword(DEMO_SALT, password);
  if (!timingSafeEqual(candidateDemoHash, DEMO_DIGEST)) {
    throw new Error('Invalid username or password');
  }

  // In production builds, require replacing the default password before granting access
  if (!isDemoAuthMode()) {
    return { status: 'must_change_password', username: DEMO_USERNAME };
  }

  const session = createAndPersistSession(DEMO_USERNAME, 'demo', rememberMe);
  return { status: 'authenticated', session };
}

// Replace the default or current password with a newly salted SHA-256 credential
export async function setCustomPassword(
  username: string,
  newPassword: string,
  rememberMe: boolean
): Promise<AuthSession> {
  const cleanUser = username.trim() || DEMO_USERNAME;
  if (newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters');
  }
  const demoCandidate = await hashPassword(DEMO_SALT, newPassword);
  if (timingSafeEqual(demoCandidate, DEMO_DIGEST)) {
    throw new Error('Choose a password different from the default password');
  }

  const salt = randomHex(16);
  const hash = await hashPassword(salt, newPassword);
  const record: StoredCredential = {
    username: cleanUser,
    salt,
    hash,
    mode: 'local',
    updatedAt: new Date().toISOString(),
  };
  globalThis.localStorage.setItem(CREDENTIAL_KEY, JSON.stringify(record));
  return createAndPersistSession(cleanUser, 'local', rememberMe);
}

// Verify current password and update to a new hashed password from Settings
export async function updatePassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const session = getActiveSession();
  const stored = getStoredCredential();
  const targetUser = stored?.username ?? session?.username ?? DEMO_USERNAME;

  if (stored) {
    const currentHash = await hashPassword(stored.salt, currentPassword);
    if (!timingSafeEqual(currentHash, stored.hash)) {
      throw new Error('Current password is incorrect');
    }
  } else {
    const demoHash = await hashPassword(DEMO_SALT, currentPassword);
    if (!timingSafeEqual(demoHash, DEMO_DIGEST)) {
      throw new Error('Current password is incorrect');
    }
  }

  const rememberMe = Boolean(globalThis.localStorage.getItem(SESSION_KEY));
  await setCustomPassword(targetUser, newPassword, rememberMe);
}

// Update the login identity and active session after a profile username change.
export function updateProfileUsername(username: string): AuthSession | null {
  const cleanUser = username.trim();
  if (!cleanUser) throw new Error('Username cannot be empty');

  const stored = getStoredCredential();
  if (stored) {
    globalThis.localStorage.setItem(
      CREDENTIAL_KEY,
      JSON.stringify({ ...stored, username: cleanUser, updatedAt: new Date().toISOString() })
    );
  }

  const session = getActiveSession();
  if (!session) return null;

  const updated = { ...session, username: cleanUser };
  const raw = globalThis.localStorage.getItem(SESSION_KEY);
  const targetStore = raw ? globalThis.localStorage : globalThis.sessionStorage;
  targetStore.setItem(SESSION_KEY, JSON.stringify(updated));
  return updated;
}

// Clear the authentication session while preserving all SQLite financial and shopping data
export function logoutSession(): void {
  globalThis.sessionStorage.removeItem(SESSION_KEY);
  globalThis.localStorage.removeItem(SESSION_KEY);
}
