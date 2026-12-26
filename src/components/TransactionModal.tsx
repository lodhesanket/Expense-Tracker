// src/components/TransactionModal.tsx
import { format } from 'date-fns';
import { useState } from 'react';
import { type Expense } from '../db/queries';
import { formatRupees, getCategoryAccent } from '../db/ranges';
import { CategoryIcon, XIcon } from './Icons';

interface TransactionModalProps {
  expense: Expense | null;
  onClose: () => void;
  onEdit: (expense: Expense) => void;
  onConfirmDelete: (expense: Expense) => Promise<void>;
}

// Detail, edit, and confirmed-delete bottom sheet for any transaction
export default function TransactionModal({
  expense,
  onClose,
  onEdit,
  onConfirmDelete,
}: TransactionModalProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!expense) return null;

  const accent = getCategoryAccent(expense.category_name, expense.category_color);
  const dateObj = new Date(expense.spent_at);
  const dateStr = format(dateObj, 'EEE, d MMM yyyy');
  const timeStr = dateObj.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });

  async function handleDelete() {
    if (!expense || deleting) return;
    setDeleting(true);
    try {
      await onConfirmDelete(expense);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="sheet-backdrop"
      onClick={() => !deleting && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Transaction details"
    >
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top">
          <div className="sheet-title-wrap">
            <span
              className="cat-icon-badge"
              style={{ backgroundColor: `${accent}1A`, color: accent }}
            >
              <CategoryIcon name={expense.category_name} size={20} />
            </span>
            <div>
              <h2>{expense.note}</h2>
              <p className="muted">
                {expense.category_name} - {expense.payment_mode ?? 'UPI'} - {dateStr} at {timeStr}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            onClick={onClose}
            disabled={deleting}
          >
            <XIcon size={18} />
          </button>
        </div>

        <div className="sheet-amount-box">
          <span className="muted">Amount</span>
          <strong className="sheet-amount">{formatRupees(expense.amount)}</strong>
        </div>

        {expense.details && (
          <div className="sheet-notes">
            <span className="muted">Notes</span>
            <p className="notes-body">{expense.details}</p>
          </div>
        )}

        {confirmingDelete ? (
          <div className="confirm-box">
            <p className="confirm-title">Delete this transaction?</p>
            <p className="muted">
              You can undo this from the notification bar right after deleting.
            </p>
            <div className="sheet-actions">
              <button
                type="button"
                className="danger"
                onClick={handleDelete}
                disabled={deleting}
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setConfirmingDelete(false)}
                disabled={deleting}
              >
                Keep Transaction
              </button>
            </div>
          </div>
        ) : (
          <div className="sheet-actions">
            <button
              type="button"
              className="primary"
              onClick={() => onEdit(expense)}
            >
              Edit Transaction
            </button>
            <button
              type="button"
              className="danger"
              onClick={() => setConfirmingDelete(true)}
            >
              Delete Transaction
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
