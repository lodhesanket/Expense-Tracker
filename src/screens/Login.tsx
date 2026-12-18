// src/screens/Login.tsx
import { motion, useReducedMotion } from 'framer-motion';
import { type FormEvent, useState } from 'react';
import {
  type AuthSession,
  getStoredCredential,
  loginWithCredentials,
  setCustomPassword,
} from '../auth/authService';
import { EyeIcon, EyeOffIcon, WalletIcon } from '../components/Icons';

interface LoginProps {
  onAuthenticated: (session: AuthSession) => void;
}

export default function Login({ onAuthenticated }: LoginProps) {
  const prefersReduced = useReducedMotion();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // First-time production password change gate and forgot-password reset mode
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [resetMode, setResetMode] = useState(false);
  const [resetUsername, setResetUsername] = useState(
    () => getStoredCredential()?.username ?? 'user'
  );
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  async function handleLoginSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    if (!username.trim()) {
      setError('Enter your username');
      return;
    }
    if (!password) {
      setError('Enter your password');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const result = await loginWithCredentials(username, password, rememberMe);
      if (result.status === 'must_change_password') {
        setPendingUser(result.username);
        setPassword('');
      } else {
        onAuthenticated(result.session);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleChangeDefaultPassword(event: FormEvent) {
    event.preventDefault();
    if (submitting || !pendingUser) return;

    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const session = await setCustomPassword(pendingUser, newPassword, rememberMe);
      onAuthenticated(session);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update password');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    const cleanUser = resetUsername.trim();
    if (!cleanUser) {
      setError('Enter a username');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const session = await setCustomPassword(cleanUser, newPassword, rememberMe);
      onAuthenticated(session);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reset password');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <motion.div
        className="auth-container"
        initial={prefersReduced ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22 }}
      >
        {/* Brand Header */}
        <div className="auth-brand">
          <div className="auth-logo" aria-hidden="true">
            <WalletIcon size={28} />
          </div>
          <span className="auth-app-name">Expense Tracker</span>
        </div>

        {pendingUser ? (
          <section className="card auth-card">
            <div className="auth-heading-block">
              <h1 className="auth-title">Update Default Password</h1>
              <p className="muted">
                Set a personal password before accessing your account.
              </p>
            </div>

            <form className="form-stack" onSubmit={handleChangeDefaultPassword} noValidate>
              <label className="field">
                New Password
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Minimum 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </label>

              <label className="field">
                Confirm New Password
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </label>

              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="primary" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Password & Continue'}
              </button>

              <button
                type="button"
                className="secondary"
                disabled={submitting}
                onClick={() => {
                  setPendingUser(null);
                  setNewPassword('');
                  setConfirmPassword('');
                  setError('');
                }}
              >
                Back to Login
              </button>
            </form>
          </section>
        ) : resetMode ? (
          <section className="card auth-card">
            <div className="auth-heading-block">
              <h1 className="auth-title">Reset Password</h1>
              <p className="muted">
                Set a new local password. Your saved expenses and data stay intact.
              </p>
            </div>

            <form className="form-stack" onSubmit={handleResetPassword} noValidate>
              <label className="field">
                Username
                <input
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  placeholder="Enter username"
                  value={resetUsername}
                  onChange={(e) => setResetUsername(e.target.value)}
                />
              </label>

              <label className="field">
                New Password
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Minimum 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </label>

              <label className="field">
                Confirm New Password
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>Remember Me</span>
              </label>

              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="primary" disabled={submitting}>
                {submitting ? 'Saving...' : 'Reset Password & Continue'}
              </button>

              <button
                type="button"
                className="secondary"
                disabled={submitting}
                onClick={() => {
                  setResetMode(false);
                  setNewPassword('');
                  setConfirmPassword('');
                  setError('');
                }}
              >
                Back to Login
              </button>
            </form>
          </section>
        ) : (
          <section className="card auth-card">
            <div className="auth-heading-block">
              <h1 className="auth-title">Welcome Back</h1>
              <p className="muted">Login to manage your daily expenses.</p>
            </div>

            <form className="form-stack" onSubmit={handleLoginSubmit} noValidate>
              <label className="field">
                Username
                <input
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  placeholder="Enter username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </label>

              <label className="field">
                Password
                <div className="password-wrap">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
                  </button>
                </div>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>Remember Me</span>
              </label>

              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="primary" disabled={submitting}>
                {submitting ? 'Signing in...' : 'Login'}
              </button>

              <button
                type="button"
                className="link-btn"
                disabled={submitting}
                onClick={() => {
                  setResetUsername(
                    username.trim() || getStoredCredential()?.username || 'user'
                  );
                  setNewPassword('');
                  setConfirmPassword('');
                  setError('');
                  setResetMode(true);
                }}
              >
                Forgot / Reset Password
              </button>
            </form>
          </section>
        )}
      </motion.div>
    </div>
  );
}
