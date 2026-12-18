// src/components/BudgetUnlockModal.tsx
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  authenticateWithBiometric,
  hasBudgetPin,
  isBiometricAvailable,
  setBudgetPin,
  verifyBudgetPin,
} from '../auth/budgetLock';
import { FingerprintIcon, LockIcon, XIcon } from './Icons';

interface BudgetUnlockModalProps {
  onClose: () => void;
  onUnlocked: () => void;
}

// Modal for setting up or verifying a 4-digit Budget PIN and optional Android biometric approval
export default function BudgetUnlockModal({
  onClose,
  onUnlocked,
}: BudgetUnlockModalProps) {
  const [pinConfigured, setPinConfigured] = useState(() => hasBudgetPin());
  const [biometricReady, setBiometricReady] = useState(false);

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const triggerBiometric = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      await authenticateWithBiometric();
      onUnlocked();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg) {
        setError('Biometric not approved. Enter your 4-digit PIN.');
      }
    } finally {
      setBusy(false);
    }
  }, [onUnlocked]);

  useEffect(() => {
    let cancelled = false;
    isBiometricAvailable().then((available) => {
      if (cancelled) return;
      setBiometricReady(available);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreatePin(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{4}$/.test(pin)) {
      setError('Enter a 4-digit numeric PIN');
      return;
    }
    if (pin !== confirmPin) {
      setError('PINs do not match');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await setBudgetPin(pin);
      setPinConfigured(true);
      onUnlocked();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save Budget PIN');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyPin(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{4}$/.test(pin)) {
      setError('Enter your 4-digit Budget PIN');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const ok = await verifyBudgetPin(pin);
      if (!ok) {
        setError('Incorrect Budget PIN');
        return;
      }
      onUnlocked();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not verify PIN');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="sheet-backdrop"
      onClick={() => !busy && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={pinConfigured ? 'Unlock monthly budgets' : 'Set up budget lock PIN'}
    >
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top">
          <div className="sheet-title-wrap">
            <span
              className="cat-icon-badge"
              style={{
                backgroundColor: 'var(--purple-light)',
                color: 'var(--purple-dark)',
              }}
            >
              <LockIcon size={20} />
            </span>
            <div>
              <h2>{pinConfigured ? 'Unlock Budgets' : 'Protect Monthly Budgets'}</h2>
              <p className="muted">
                {pinConfigured
                  ? 'Approve with fingerprint or your 4-digit PIN'
                  : 'Create a 4-digit PIN to keep your monthly budgets private'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            onClick={onClose}
            disabled={busy}
          >
            <XIcon size={18} />
          </button>
        </div>

        {!pinConfigured ? (
          <form className="form-stack" onSubmit={handleCreatePin} noValidate>
            <label className="field">
              New 4-Digit PIN
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                autoComplete="off"
                placeholder="4 digits"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
            </label>

            <label className="field">
              Confirm 4-Digit PIN
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                autoComplete="off"
                placeholder="Re-enter 4 digits"
                value={confirmPin}
                onChange={(e) =>
                  setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                }
              />
            </label>

            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}

            <div className="sheet-actions">
              <button type="submit" className="primary" disabled={busy}>
                {busy ? 'Saving...' : 'Save PIN & Unlock'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={onClose}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="form-stack">
            {biometricReady && (
              <button
                type="button"
                className="primary"
                onClick={triggerBiometric}
                disabled={busy}
              >
                <FingerprintIcon size={18} />
                <span>{busy ? 'Checking...' : 'Unlock with Fingerprint / Device Lock'}</span>
              </button>
            )}

            <form className="form-stack" onSubmit={handleVerifyPin} noValidate>
              <label className="field">
                4-Digit Budget PIN
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  autoComplete="off"
                  placeholder="Enter 4-digit PIN"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
              </label>

              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}

              <div className="sheet-actions">
                <button
                  type="submit"
                  className={biometricReady ? 'secondary' : 'primary'}
                  disabled={busy}
                >
                  {busy ? 'Verifying...' : 'Unlock with PIN'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={onClose}
                  disabled={busy}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
