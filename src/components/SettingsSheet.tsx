// src/components/SettingsSheet.tsx
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { updatePassword } from '../auth/authService';
import {
  exportBackupAndEmail,
  parseAndValidateBackup,
  readBackupFile,
} from '../db/backup';
import {
  type BackupPayload,
  type ImportMode,
  importBackupData,
} from '../db/queries';
import { XIcon } from './Icons';

interface SettingsSheetProps {
  open: boolean;
  username?: string;
  onClose: () => void;
  onDataChanged: () => void;
}

interface PendingImport {
  fileName: string;
  payload: BackupPayload;
}

function formatBackupDate(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// Settings sheet for backup, import, and password management
export default function SettingsSheet({
  open,
  username,
  onClose,
  onDataChanged,
}: SettingsSheetProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState('');

  // Change password section state
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  if (!open) return null;

  async function handleEmailExport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const recipient = recipientEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      setError('Enter a valid email address.');
      return;
    }

    setBusy(true);
    setMessage('');
    setError('');

    try {
      const result = await exportBackupAndEmail(recipient);
      setShowEmailForm(false);
      if (result.status === 'sent') {
        setMessage(`Backup email sent to ${recipient}.`);
      } else if (result.status === 'saved') {
        setMessage(`Backup email draft saved for ${recipient}.`);
      } else if (result.status === 'canceled') {
        setError(`Email was canceled. The backup file ${result.fileName} remains in the app cache.`);
      } else {
        setMessage(
          `Email composer closed for ${recipient}. Check your mail app to confirm whether it was sent.`
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError('Could not prepare backup email: ' + msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusy(true);
    setMessage('');
    setError('');

    try {
      const text = await readBackupFile(file);
      const payload = parseAndValidateBackup(text);
      setPendingImport({ fileName: file.name, payload });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError('Invalid backup file: ' + msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmImport(importMode: ImportMode) {
    if (!pendingImport) return;
    setBusy(true);
    setMessage('');
    setError('');

    try {
      const result = await importBackupData(pendingImport.payload, importMode);
      setPendingImport(null);
      onDataChanged();

      if (importMode === 'replace') {
        setMessage(
          `Imported ${result.expensesImported} expenses, ${result.incomeImported} income entries, and ${result.notesImported} notes (replaced existing data).`
        );
      } else {
        setMessage(
          `Imported ${result.expensesImported} expenses, ${result.incomeImported} income entries, and ${result.notesImported} notes (${result.expensesSkipped} duplicate expenses skipped).`
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setPendingImport(null);
      setError('Import failed (no changes made): ' + msg);
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordSave() {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await updatePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setShowPasswordForm(false);
      setMessage('Password updated.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
      aria-label="Settings"
    >
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top">
          <div>
            <h2>Settings</h2>
            <p className="muted">
              {username ? `Signed in as ${username}` : 'Export on the 1st of each month.'}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close settings"
            onClick={onClose}
            disabled={busy}
          >
            <XIcon size={18} />
          </button>
        </div>

        {pendingImport ? (
          <div className="confirm-box">
            <p className="confirm-title">Import {pendingImport.fileName}?</p>
            <p className="muted">
              Contains {pendingImport.payload.expenses.length} expenses,{' '}
              {pendingImport.payload.income.length} income entries, and{' '}
              {pendingImport.payload.notes?.length ?? 0} notes (exported{' '}
              {formatBackupDate(pendingImport.payload.exportedAt)}).
            </p>
            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={() => handleConfirmImport('merge')}
                disabled={busy}
              >
                Merge (skip duplicates)
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => handleConfirmImport('replace')}
                disabled={busy}
              >
                Replace everything
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setPendingImport(null)}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : showEmailForm ? (
          <form className="confirm-box" onSubmit={handleEmailExport}>
            <p className="confirm-title">Email backup</p>
            <p className="muted">
              We&apos;ll attach a restorable JSON backup. Your mail app will open so you can review and send it.
            </p>
            <label className="field">
              Email address
              <input
                autoFocus
                type="email"
                autoComplete="email"
                required
                value={recipientEmail}
                placeholder="name@example.com"
                onChange={(event) => setRecipientEmail(event.target.value)}
              />
            </label>
            <div className="sheet-actions">
              <button type="submit" className="primary" disabled={busy}>
                {busy ? 'Preparing email...' : 'Open email draft'}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setShowEmailForm(false);
                  setError('');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : showPasswordForm ? (
          <div className="confirm-box">
            <p className="confirm-title">Change Password</p>
            <label className="field">
              Current Password
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </label>
            <label className="field">
              New Password (min 6 characters)
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </label>
            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={handlePasswordSave}
                disabled={busy}
              >
                Update Password
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setShowPasswordForm(false);
                  setError('');
                }}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="sheet-actions">
            <button
              type="button"
              className="primary"
              onClick={() => {
                setRecipientEmail('');
                setShowEmailForm(true);
                setError('');
                setMessage('');
              }}
              disabled={busy}
            >
              Email Backup JSON
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              Import Backup JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleFileSelected}
            />
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setShowPasswordForm(true);
                setError('');
                setMessage('');
              }}
            >
              Change Password
            </button>
          </div>
        )}

        {message && <p className="success">{message}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
