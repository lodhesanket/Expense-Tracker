// src/components/SettingsSheet.tsx
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { updatePassword, updateProfileUsername } from '../auth/authService';
import {
  hasBudgetPin,
  setBudgetPin,
  updateBudgetPin,
} from '../auth/budgetLock';
import {
  exportBackupAndEmail,
  parseAndValidateBackup,
  readBackupFile,
} from '../db/backup';
import {
  type ActivityLogRow,
  type BackupPayload,
  type Category,
  type ImportMode,
  addActivityLog,
  addCategory,
  clearActivityLogs,
  deleteCategory,
  getActivityLogs,
  getCategories,
  importBackupData,
  getUserProfile,
  saveUserProfile,
  updateCategory,
  type UserProfile,
} from '../db/queries';
import { getCategoryAccent } from '../db/ranges';
import {
  APP_THEMES,
  type AppAppearance,
  type AppThemeId,
  getSavedAppearance,
  getSavedTheme,
  setAppAppearance,
  setAppTheme,
} from '../theme/themeService';
import { CheckIcon, EditIcon, TrashIcon, XIcon } from './Icons';

const CATEGORY_COLOR_SWATCHES = [
  '#7138C5',
  '#8C2F4B',
  '#C2410C',
  '#1D4ED8',
  '#0284C7',
  '#0D9488',
  '#269B70',
  '#65A30D',
  '#EC4899',
  '#D97706',
  '#E11D48',
  '#6B7280',
];

interface SettingsSheetProps {
  open: boolean;
  username?: string;
  onClose: () => void;
  onDataChanged: () => void;
  onProfileChanged: (profile: UserProfile) => void;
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

function resizeProfilePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected photo.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('The selected file is not a valid image.'));
      image.onload = () => {
        const maxSize = 256;
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Photo processing is not supported.'));
          return;
        }
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

// Settings sheet for backup, import, categories, password, and Budget PIN management
export default function SettingsSheet({
  open,
  username,
  onClose,
  onDataChanged,
  onProfileChanged,
}: SettingsSheetProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const profilePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState('');

  // User profile section state
  const [showProfileForm, setShowProfileForm] = useState(false);
  const [profileUsername, setProfileUsername] = useState(username ?? '');
  const [profilePhoto, setProfilePhoto] = useState('');

  useEffect(() => {
    if (!open) return;
    void getUserProfile()
      .then((profile) => {
        setProfileUsername(profile?.username || username || '');
        setProfilePhoto(profile?.photo || '');
      })
      .catch(() => {
        setProfileUsername(username ?? '');
        setProfilePhoto('');
      });
  }, [open, username]);

  // Change password section state
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Budget PIN section state
  const [showPinForm, setShowPinForm] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');

  // Custom categories manager state
  const [showCategories, setShowCategories] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catNameDraft, setCatNameDraft] = useState('');
  const [catColorDraft, setCatColorDraft] = useState(CATEGORY_COLOR_SWATCHES[0]);
  const [catParentDraft, setCatParentDraft] = useState<number | null>(null);

  // Activity logs viewer state
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState<ActivityLogRow[]>([]);

  // Active color theme & appearance state
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [activeTheme, setActiveTheme] = useState<AppThemeId>(() => getSavedTheme());
  const [appearance, setAppearance] = useState<AppAppearance>(() =>
    getSavedAppearance()
  );
  const currentThemeOption =
    APP_THEMES.find((t) => t.id === activeTheme) ?? APP_THEMES[0];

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
      const res = await exportBackupAndEmail(recipient);
      setShowEmailForm(false);
      setRecipientEmail('');
      if (res.status === 'sent') {
        setMessage(
          `Emailed ${res.expenseCount} expenses and ${res.incomeCount} income entries (${res.fileName}).`
        );
      } else if (res.status === 'canceled') {
        setError('Backup file was saved to cache, but sending the email was canceled.');
      } else {
        setMessage(
          `Prepared ${res.fileName} with ${res.expenseCount} expenses and ${res.incomeCount} income entries in your email app.`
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

  async function handleProfilePhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setProfilePhoto(await resizeProfilePhoto(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not process the photo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleProfileSave() {
    const cleanUsername = profileUsername.trim();
    if (!cleanUsername) {
      setError('Enter a username.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const profile = await saveUserProfile(cleanUsername, profilePhoto);
      updateProfileUsername(cleanUsername);
      onProfileChanged(profile);
      setMessage('Profile updated.');
      setShowProfileForm(false);
      await addActivityLog('Settings', 'Updated user profile');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update profile.');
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
      await addActivityLog('Settings', 'Updated password');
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

  async function handleBudgetPinSave() {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      if (hasBudgetPin()) {
        await updateBudgetPin(currentPin, newPin);
      } else {
        await setBudgetPin(newPin);
      }
      await addActivityLog('Settings', 'Updated Budget PIN');
      setCurrentPin('');
      setNewPin('');
      setShowPinForm(false);
      setMessage('Budget PIN updated.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function openCategoriesManager() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const list = await getCategories();
      setCategories(list);
      setEditingCat(null);
      setCatNameDraft('');
      setCatColorDraft(CATEGORY_COLOR_SWATCHES[0]);
      setCatParentDraft(null);
      setShowCategories(true);
    } catch (e) {
      setError('Could not load categories: ' + String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCategory() {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (editingCat) {
        await updateCategory(
          editingCat.id,
          catNameDraft,
          catColorDraft,
          catParentDraft
        );
        setMessage('Category updated.');
      } else {
        await addCategory(catNameDraft, catColorDraft, catParentDraft);
        setMessage('Category added.');
      }
      const list = await getCategories();
      setCategories(list);
      setEditingCat(null);
      setCatNameDraft('');
      setCatColorDraft(CATEGORY_COLOR_SWATCHES[0]);
      setCatParentDraft(null);
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCategory(cat: Category) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await deleteCategory(cat.id);
      const list = await getCategories();
      setCategories(list);
      if (editingCat?.id === cat.id) {
        setEditingCat(null);
        setCatNameDraft('');
      }
      setMessage(`Deleted "${cat.name}".`);
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function openActivityLogs() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const list = await getActivityLogs(100);
      setLogs(list);
      setShowLogs(true);
    } catch (e) {
      setError('Could not load activity logs: ' + String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleClearLogs() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await clearActivityLogs();
      setLogs([]);
      setMessage('Activity logs cleared.');
    } catch (e) {
      setError('Could not clear logs: ' + String(e));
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
        ) : showProfileForm ? (
          <div className="confirm-box">
            <p className="confirm-title">User Profile</p>
            <div className="profile-editor">
              {profilePhoto ? (
                <img
                  className="profile-photo-preview"
                  src={profilePhoto}
                  alt="Profile preview"
                />
              ) : (
                <span className="profile-photo-preview profile-photo-placeholder" aria-hidden="true">
                  {profileUsername.slice(0, 1).toUpperCase() || 'U'}
                </span>
              )}
              <button
                type="button"
                className="secondary"
                onClick={() => profilePhotoInputRef.current?.click()}
                disabled={busy}
              >
                {profilePhoto ? 'Change Photo' : 'Choose Photo'}
              </button>
              <input
                ref={profilePhotoInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleProfilePhotoSelected}
              />
            </div>
            <label className="field">
              Username
              <input
                type="text"
                autoComplete="username"
                value={profileUsername}
                maxLength={40}
                onChange={(event) => setProfileUsername(event.target.value)}
              />
            </label>
            {profilePhoto && (
              <button
                type="button"
                className="link-btn"
                style={{ color: 'var(--expense)', alignSelf: 'flex-start' }}
                onClick={() => setProfilePhoto('')}
                disabled={busy}
              >
                Remove Photo
              </button>
            )}
            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={handleProfileSave}
                disabled={busy}
              >
                Save Profile
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setShowProfileForm(false);
                  setError('');
                }}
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
        ) : showPinForm ? (
          <div className="confirm-box">
            <p className="confirm-title">
              {hasBudgetPin() ? 'Change Budget PIN' : 'Set Budget PIN'}
            </p>
            {hasBudgetPin() && (
              <label className="field">
                Current 4-Digit PIN
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  autoComplete="off"
                  value={currentPin}
                  onChange={(e) =>
                    setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                />
              </label>
            )}
            <label className="field">
              New 4-Digit PIN
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                autoComplete="off"
                value={newPin}
                onChange={(e) =>
                  setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                }
              />
            </label>
            <div className="sheet-actions">
              <button
                type="button"
                className="primary"
                onClick={handleBudgetPinSave}
                disabled={busy}
              >
                Save Budget PIN
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setShowPinForm(false);
                  setError('');
                }}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : showCategories ? (
          <div className="form-stack">
            <div className="confirm-box">
              <p className="confirm-title">
                {editingCat ? `Edit "${editingCat.name}"` : 'Add Custom Category'}
              </p>
              <label className="field">
                Category Name
                <input
                  type="text"
                  placeholder="Breakfast, Lunch, Mess, Fuel..."
                  value={catNameDraft}
                  onChange={(e) => setCatNameDraft(e.target.value)}
                />
              </label>

              <label className="field">
                Under Main Category (optional)
                <select
                  className="field-select"
                  value={catParentDraft ?? ''}
                  onChange={(e) =>
                    setCatParentDraft(e.target.value ? Number(e.target.value) : null)
                  }
                >
                  <option value="">None (Main Category)</option>
                  {categories
                    .filter(
                      (c) =>
                        (c.parent_id === null || c.parent_id === undefined) &&
                        c.id !== editingCat?.id
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>

              <div className="field">
                <span className="muted">Color</span>
                <div className="chips">
                  {CATEGORY_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      aria-label={`Select color ${swatch}`}
                      onClick={() => setCatColorDraft(swatch)}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        border:
                          catColorDraft === swatch
                            ? '3px solid var(--ink)'
                            : '2px solid #fff',
                        backgroundColor: swatch,
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>

              <div className="sheet-actions">
                <button
                  type="button"
                  className="primary"
                  onClick={handleSaveCategory}
                  disabled={busy}
                >
                  {editingCat ? 'Update Category' : 'Add Category'}
                </button>
                {editingCat && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setEditingCat(null);
                      setCatNameDraft('');
                      setCatColorDraft(CATEGORY_COLOR_SWATCHES[0]);
                      setCatParentDraft(null);
                    }}
                    disabled={busy}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </div>

            <div className="tx-list">
              {categories.map((cat) => {
                const accent = getCategoryAccent(cat.name, cat.color);
                const parentCat =
                  cat.parent_id != null
                    ? categories.find((p) => p.id === cat.parent_id)
                    : undefined;
                return (
                  <div className="tx-row" key={cat.id}>
                    <div className="tx-left">
                      <span
                        className="legend-dot"
                        style={{ backgroundColor: accent, width: 14, height: 14 }}
                      />
                      <div className="tx-text">
                        <span className="tx-note">{cat.name}</span>
                        {parentCat && (
                          <span className="tx-meta">Under {parentCat.name}</span>
                        )}
                      </div>
                    </div>
                    <div className="shopping-actions">
                      <button
                        type="button"
                        className="icon-btn-sm"
                        aria-label={`Edit ${cat.name}`}
                        disabled={busy}
                        onClick={() => {
                          setEditingCat(cat);
                          setCatNameDraft(cat.name);
                          setCatColorDraft(accent);
                          setCatParentDraft(cat.parent_id ?? null);
                          setError('');
                        }}
                      >
                        <EditIcon size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn-sm danger-icon"
                        aria-label={`Delete ${cat.name}`}
                        disabled={busy}
                        onClick={() => handleDeleteCategory(cat)}
                      >
                        <TrashIcon size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              className="secondary"
              onClick={() => {
                setShowCategories(false);
                setError('');
                setMessage('');
              }}
              disabled={busy}
            >
              Back to Settings
            </button>
          </div>
        ) : showLogs ? (
          <div className="form-stack">
            <div className="card-head">
              <p className="confirm-title">Activity Logs</p>
              {logs.length > 0 && (
                <button
                  type="button"
                  className="link-btn"
                  style={{ color: 'var(--expense)' }}
                  onClick={handleClearLogs}
                  disabled={busy}
                >
                  Clear All
                </button>
              )}
            </div>

            {logs.length === 0 ? (
              <p className="muted">No saved activity logs yet.</p>
            ) : (
              <div className="tx-list">
                {logs.map((entry) => (
                  <div className="tx-row" key={entry.id}>
                    <div className="tx-text">
                      <span className="tx-note">{entry.section}</span>
                      <span className="tx-meta">{entry.action}</span>
                    </div>
                    <span className="tx-meta tabular">
                      {formatBackupDate(entry.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              className="secondary"
              onClick={() => {
                setShowLogs(false);
                setError('');
                setMessage('');
              }}
              disabled={busy}
            >
              Back to Settings
            </button>
          </div>
        ) : showThemePicker ? (
          <div className="form-stack">
            <div className="card-head">
              <div>
                <p className="confirm-title">Appearance &amp; Theme</p>
                <p className="muted">Applies across headers, buttons, and tabs</p>
              </div>
            </div>

            <div className="segmented" role="radiogroup" aria-label="Appearance mode">
              <button
                type="button"
                role="radio"
                aria-checked={appearance === 'light'}
                className={appearance === 'light' ? 'seg-btn on' : 'seg-btn'}
                onClick={() => {
                  setAppAppearance('light');
                  setAppearance('light');
                  void addActivityLog('Settings', 'Switched appearance to Light');
                }}
              >
                Light
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={appearance === 'dark'}
                className={appearance === 'dark' ? 'seg-btn on' : 'seg-btn'}
                onClick={() => {
                  setAppAppearance('dark');
                  setAppearance('dark');
                  void addActivityLog('Settings', 'Switched appearance to Dark');
                }}
              >
                Dark
              </button>
            </div>

            <div className="theme-grid" role="radiogroup" aria-label="App color theme">
              {APP_THEMES.map((theme) => {
                const selected = activeTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={selected ? 'theme-card on' : 'theme-card'}
                    onClick={() => {
                      setAppTheme(theme.id);
                      setActiveTheme(theme.id);
                      void addActivityLog('Settings', `Changed theme to ${theme.label}`);
                    }}
                  >
                    <span
                      className="theme-swatch"
                      style={{
                        background: `linear-gradient(135deg, ${theme.primary} 0%, ${theme.dark} 100%)`,
                      }}
                      aria-hidden="true"
                    >
                      {selected && <CheckIcon size={14} />}
                    </span>
                    <span className="theme-card-label">{theme.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="secondary"
              onClick={() => {
                setShowThemePicker(false);
                setError('');
                setMessage('');
              }}
            >
              Back to Settings
            </button>
          </div>
        ) : (
          <div className="sheet-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setShowProfileForm(true);
                setError('');
                setMessage('');
              }}
              disabled={busy}
            >
              User Profile
            </button>

            <button
              type="button"
              className="secondary theme-entry-btn"
              onClick={() => {
                setShowThemePicker(true);
                setError('');
                setMessage('');
              }}
              disabled={busy}
            >
              <span className="theme-entry-left">
                <span
                  className="theme-swatch-sm"
                  style={{
                    background: `linear-gradient(135deg, ${currentThemeOption.primary} 0%, ${currentThemeOption.dark} 100%)`,
                  }}
                  aria-hidden="true"
                />
                <span>Color Theme</span>
              </span>
              <span className="muted">{currentThemeOption.label}</span>
            </button>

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
            <button
              type="button"
              className="secondary"
              onClick={openCategoriesManager}
              disabled={busy}
            >
              Manage Categories
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setCurrentPin('');
                setNewPin('');
                setShowPinForm(true);
                setError('');
                setMessage('');
              }}
            >
              {hasBudgetPin() ? 'Change Budget PIN' : 'Set Budget PIN'}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={openActivityLogs}
              disabled={busy}
            >
              Activity Logs
            </button>
          </div>
        )}

        {message && <p className="success">{message}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}
