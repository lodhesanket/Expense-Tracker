// src/components/SettingsSheet.tsx
import { type ChangeEvent, useRef, useState } from 'react';
import { updatePassword } from '../auth/authService';
import {
  exportBackupAndShare,
  parseAndValidateBackup,
  readBackupFile,
} from '../db/backup';
import {
  type BackupPayload,
  type ImportMode,
  importBackupData,
} from '../db/queries';
import { LogOutIcon, ShoppingBagIcon, UtensilsIcon, XIcon } from './Icons';

interface SettingsSheetProps {
  open: boolean;
  username?: string;
  onClose: () => void;
  onDataChanged: () => void;
  onOpenBudgets: () => void;
  onOpenShoppingList: () => void;
  onOpenTiffin?: () => void;
  onLogout: () => void;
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

// Settings sheet holding shortcuts, monthly backup export/import, password change, and logout
export default function SettingsSheet({
  open,
  username,
  onClose,
  onDataChanged,
  onOpenBudgets,
  onOpenShoppingList,
  onOpenTiffin,
  onLogout,
}: SettingsSheetProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);

  // Change password section state
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  if (!open) return null;

  async function handleExport() {
    setBusy(true);
    setMessage('');
    setError('');

    try {
      const res = await exportBackupAndShare();
      setMessage(
        `Exported ${res.expenseCount} expenses and ${res.incomeCount} income entries (${res.fileName}).`
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.toLowerCase().includes('cancel')) {
        setError('Backup file was saved to cache, but sharing was canceled.');
      } else {
        setError('Could not export backup: ' + msg);
      }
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
      aria-label="Settings and backup"
    >
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top">
          <div>
            <h2>Settings &amp; More</h2>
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
              Contains {pendingImport.payload.expenses.length} expenses and{' '}
              {pendingImport.payload.income.length} income entries and{' '}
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
              className="secondary"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
              onClick={() => {
                onClose();
                onOpenShoppingList();
              }}
            >
              <ShoppingBagIcon size={16} />
              <span>My Shopping List</span>
            </button>
            {onOpenTiffin && (
              <button
                type="button"
                className="secondary"
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                onClick={() => {
                  onClose();
                  onOpenTiffin();
                }}
              >
                <UtensilsIcon size={16} />
                <span>Daily Tiffin Tracker</span>
              </button>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => {
                onClose();
                onOpenBudgets();
              }}
            >
              Manage Monthly Budgets
            </button>
            <button
              type="button"
              className="primary"
              onClick={handleExport}
              disabled={busy}
            >
              Export Backup JSON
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
            <button
              type="button"
              className="danger"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
              onClick={() => {
                onClose();
                onLogout();
              }}
            >
              <LogOutIcon size={16} />
              <span>Logout</span>
            </button>
          </div>
        )}

        {message && <p className="success">{message}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
