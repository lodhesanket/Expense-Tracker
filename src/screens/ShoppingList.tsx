// src/screens/ShoppingList.tsx
import { format } from 'date-fns';
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import {
  CheckIcon,
  ChevronLeftIcon,
  EditIcon,
  PlusCircleIcon,
  SearchIcon,
  ShoppingBagIcon,
  TrashIcon,
  XIcon,
} from '../components/Icons';
import { SideMenuButton } from '../components/SideDrawer';
import {
  type ShoppingCategory,
  type ShoppingItem,
  type ShoppingPriority,
  addShoppingItem,
  deleteShoppingItem,
  getShoppingItems,
  toggleShoppingItemStatus,
  updateShoppingItem,
} from '../db/queries';

const SHOPPING_CATEGORIES: ShoppingCategory[] = [
  'Groceries',
  'Electronics',
  'Clothing',
  'Shopping',
  'Home',
  'Personal',
  'Travel',
  'Other',
];

const PRIORITIES: ShoppingPriority[] = ['High', 'Medium', 'Low'];

const PRIORITY_RANK: Record<ShoppingPriority, number> = {
  High: 0,
  Medium: 1,
  Low: 2,
};

type StatusFilter = 'all' | 'pending' | 'purchased';
type SortMode = 'recent' | 'priority';

interface ShoppingListProps {
  dataVersion: number;
  onBackHome: () => void;
  onDataChanged: () => void;
  onAddToExpenses: (item: ShoppingItem) => void;
  onOpenNavigation: () => void;
}

function formatDisplayDate(dateStr: string): string {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return format(parsed, 'd MMM yyyy');
}

export default function ShoppingList({
  dataVersion,
  onBackHome,
  onDataChanged,
  onAddToExpenses,
  onOpenNavigation,
}: ShoppingListProps) {
  const prefersReduced = useReducedMotion();

  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Search, filter, and sort state
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ShoppingCategory | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('recent');

  // Add / Edit modal state
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<ShoppingItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCategory, setItemCategory] = useState<ShoppingCategory>('Shopping');
  const [itemPriority, setItemPriority] = useState<ShoppingPriority>('Medium');
  const [expectedDate, setExpectedDate] = useState('');
  const [itemNotes, setItemNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  // Delete confirmation modal state
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<ShoppingItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Load shopping checklist items from SQLite
  useEffect(() => {
    let cancelled = false;
    getShoppingItems()
      .then((rows) => {
        if (cancelled) return;
        setItems(rows);
        setError('');
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setError('Could not load shopping list: ' + String(e));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dataVersion]);

  // Apply search, status, category filter, and sorting
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (categoryFilter !== null && item.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${item.category} ${item.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === 'priority') {
      return [...list].sort((a, b) => {
        const rankDiff =
          (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
        if (rankDiff !== 0) return rankDiff;
        return b.created_at.localeCompare(a.created_at);
      });
    }

    return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [items, statusFilter, categoryFilter, searchQuery, sortMode]);

  const pendingItems = useMemo(
    () => filteredItems.filter((i) => i.status === 'pending'),
    [filteredItems]
  );
  const purchasedItems = useMemo(
    () => filteredItems.filter((i) => i.status === 'purchased'),
    [filteredItems]
  );

  function openAddModal() {
    setEditingItem(null);
    setItemName('');
    setItemCategory('Shopping');
    setItemPriority('Medium');
    setExpectedDate('');
    setItemNotes('');
    setFormError('');
    setShowForm(true);
  }

  function openEditModal(item: ShoppingItem) {
    setEditingItem(item);
    setItemName(item.name);
    setItemCategory(item.category);
    setItemPriority(item.priority);
    setExpectedDate(item.expected_purchase_date ?? '');
    setItemNotes(item.notes ?? '');
    setFormError('');
    setShowForm(true);
  }

  async function handleSaveItem() {
    if (savingForm) return;

    const cleanName = itemName.trim();
    if (!cleanName) {
      setFormError('Enter an item name');
      return;
    }
    if (!itemCategory) {
      setFormError('Select a category');
      return;
    }

    setSavingForm(true);
    setFormError('');
    setFeedback('');

    try {
      if (editingItem) {
        await updateShoppingItem(editingItem.id, {
          name: cleanName,
          category: itemCategory,
          priority: itemPriority,
          expectedPurchaseDate: expectedDate || null,
          notes: itemNotes,
        });
        setFeedback('Item updated');
      } else {
        await addShoppingItem({
          name: cleanName,
          category: itemCategory,
          priority: itemPriority,
          expectedPurchaseDate: expectedDate || null,
          notes: itemNotes,
        });
        setFeedback('Item added to shopping list');
      }
      setShowForm(false);
      onDataChanged();
    } catch (e) {
      setFormError('Could not save item: ' + String(e));
    } finally {
      setSavingForm(false);
    }
  }

  async function handleToggleCheck(item: ShoppingItem) {
    const nextStatus = item.status === 'pending' ? 'purchased' : 'pending';
    setError('');
    setFeedback('');
    try {
      await toggleShoppingItemStatus(item.id, nextStatus);
      onDataChanged();
    } catch (e) {
      setError('Could not update item status: ' + String(e));
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteItem || deleting) return;
    setDeleting(true);
    setError('');
    try {
      await deleteShoppingItem(confirmDeleteItem.id);
      setConfirmDeleteItem(null);
      setFeedback('Item removed');
      onDataChanged();
    } catch (e) {
      setError('Could not delete item: ' + String(e));
    } finally {
      setDeleting(false);
    }
  }

  const showPendingSection =
    pendingItems.length > 0 && (statusFilter === 'all' || statusFilter === 'pending');
  const showPurchasedSection =
    purchasedItems.length > 0 &&
    (statusFilter === 'all' || statusFilter === 'purchased');
  const hasActiveFilters =
    statusFilter !== 'all' || categoryFilter !== null || searchQuery.trim() !== '';

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      {/* Header */}
      <header className="top-header">
        <div className="top-header-left">
          <SideMenuButton onClick={onOpenNavigation} />
          <button
            type="button"
            className="icon-btn"
            aria-label="Back to Home"
            onClick={onBackHome}
          >
            <ChevronLeftIcon size={18} />
          </button>
          <div>
            <h1 className="screen-title">Shopping List</h1>
            <p className="screen-subtitle">Keep track of what you need</p>
          </div>
        </div>

        <button
          type="button"
          className="pill-action shopping-add-button"
          onClick={openAddModal}
        >
          <PlusCircleIcon size={17} />
          <span>Add item</span>
        </button>
      </header>

      {feedback && (
        <p className="success" style={{ marginBottom: 10 }}>
          {feedback}
        </p>
      )}
      {error && (
        <p className="error" style={{ marginBottom: 10 }}>
          {error}
        </p>
      )}

      {/* Status Filter Tabs */}
      <div className="segmented" role="tablist" aria-label="Shopping status filter">
        {(['all', 'pending', 'purchased'] as const).map((status) => (
          <button
            key={status}
            type="button"
            role="tab"
            aria-selected={statusFilter === status}
            className={statusFilter === status ? 'seg-btn on' : 'seg-btn'}
            onClick={() => setStatusFilter(status)}
          >
            {statusFilter === status && (
              <motion.span className="seg-pill" layoutId="shopping-status-pill" />
            )}
            {status === 'all' ? 'All items' : status === 'pending' ? 'To buy' : 'Purchased'}
          </button>
        ))}
      </div>

      <section className="shopping-toolbar" aria-label="Filter shopping list">
        <div className="search-box shopping-search">
          <SearchIcon size={16} />
          <input
            type="text"
            aria-label="Search shopping items"
            placeholder="Search your list"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="link-btn"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
            >
              <XIcon size={16} />
            </button>
          )}
        </div>

        <label className="shopping-filter-field">
          <span>Category</span>
          <select
            className="shopping-select"
            aria-label="Filter by category"
            value={categoryFilter ?? ''}
            onChange={(e) =>
              setCategoryFilter(
                e.target.value ? (e.target.value as ShoppingCategory) : null
              )
            }
          >
            <option value="">All categories</option>
            {SHOPPING_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </label>

        <label className="shopping-filter-field">
          <span>Sort by</span>
          <select
            className="shopping-select"
            aria-label="Sort shopping items"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
          >
            <option value="recent">Recently added</option>
            <option value="priority">Priority</option>
          </select>
        </label>
      </section>

      {loading ? (
        <section className="card">
          <div className="skeleton-line skeleton-md" />
          <div className="skeleton-line skeleton-md" />
          <div className="skeleton-line skeleton-md" />
        </section>
      ) : (
        <div className="form-stack">
          {error && items.length === 0 ? null : filteredItems.length === 0 ? (
            <section className="card shopping-empty">
              <div className="shopping-empty-icon">
                <ShoppingBagIcon size={23} />
              </div>
              <h2>{items.length === 0 ? 'Your list is ready' : 'No items found'}</h2>
              <p className="muted">
                {items.length === 0
                  ? 'Add the things you need, then check them off as you shop.'
                  : 'Try another search or clear the filters to see your items.'}
              </p>
              {items.length === 0 ? (
                <button type="button" className="primary" onClick={openAddModal}>
                  <PlusCircleIcon size={17} />
                  <span>Add your first item</span>
                </button>
              ) : hasActiveFilters ? (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setSearchQuery('');
                    setCategoryFilter(null);
                    setStatusFilter('all');
                  }}
                >
                  Clear filters
                </button>
              ) : null}
            </section>
          ) : (
            <>
              {showPendingSection && (
                <section className="card">
                  <div className="card-head">
                    <h2 className="card-title">To buy</h2>
                  </div>

                  <div className="shopping-list">
                    {pendingItems.map((item) => (
                      <div className="shopping-row" key={item.id}>
                        <button
                          type="button"
                          className="check-btn"
                          aria-label={`Mark ${item.name} as purchased`}
                          onClick={() => handleToggleCheck(item)}
                        >
                          <span className="checkbox-box" />
                        </button>

                        <div className="shopping-body">
                          <div className="shopping-title-line">
                            <span className="shopping-name">{item.name}</span>
                            <span
                              className={`priority-badge priority-${item.priority.toLowerCase()}`}
                            >
                              {item.priority} Priority
                            </span>
                          </div>
                          <div className="shopping-meta">
                            <span className="shopping-category-tag">{item.category}</span>
                            {item.expected_purchase_date && (
                              <span>
                                Expected {formatDisplayDate(item.expected_purchase_date)}
                              </span>
                            )}
                          </div>
                          {item.notes && <p className="shopping-notes">{item.notes}</p>}
                        </div>

                        <div className="shopping-actions">
                          <button
                            type="button"
                            className="icon-btn-sm"
                            aria-label={`Edit ${item.name}`}
                            onClick={() => openEditModal(item)}
                          >
                            <EditIcon size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn-sm danger-icon"
                            aria-label={`Delete ${item.name}`}
                            onClick={() => setConfirmDeleteItem(item)}
                          >
                            <TrashIcon size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {showPurchasedSection && (
                <section className="card">
                  <div className="card-head">
                    <h2 className="card-title">Purchased</h2>
                  </div>

                  <div className="shopping-list">
                    {purchasedItems.map((item) => {
                      const alreadyAdded = item.linked_expense_id !== null;
                      return (
                        <div className="shopping-row purchased" key={item.id}>
                          <button
                            type="button"
                            className="check-btn"
                            aria-label={`Restore ${item.name} to pending`}
                            onClick={() => handleToggleCheck(item)}
                          >
                            <span className="checkbox-box checked">
                              <CheckIcon size={14} />
                            </span>
                          </button>

                          <div className="shopping-body">
                            <span className="shopping-name done">{item.name}</span>
                            <div className="shopping-meta">
                              <span className="shopping-category-tag">
                                {item.category}
                              </span>
                              {item.completed_at && (
                                <span>
                                  Purchased {formatDisplayDate(item.completed_at)}
                                </span>
                              )}
                            </div>
                            {item.notes && <p className="shopping-notes">{item.notes}</p>}

                            <div className="purchased-footer">
                              {alreadyAdded ? (
                                <span className="added-expense-pill">
                                  Added to Expenses
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="pill-action"
                                  onClick={() => onAddToExpenses(item)}
                                >
                                  Add to Expenses
                                </button>
                              )}

                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => handleToggleCheck(item)}
                              >
                                Restore
                              </button>
                            </div>
                          </div>

                          <div className="shopping-actions">
                            <button
                              type="button"
                              className="icon-btn-sm danger-icon"
                              aria-label={`Delete ${item.name}`}
                              onClick={() => setConfirmDeleteItem(item)}
                            >
                              <TrashIcon size={15} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* Add / Edit Shopping Item Modal */}
      {showForm && (
        <div
          className="sheet-backdrop"
          onClick={() => !savingForm && setShowForm(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editingItem ? 'Edit shopping item' : 'Add shopping item'}
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-top">
              <div>
                <h2>{editingItem ? 'Edit Shopping Item' : 'Add Shopping Item'}</h2>
                <p className="muted">Save an item to your checklist</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setShowForm(false)}
                disabled={savingForm}
              >
                <XIcon size={18} />
              </button>
            </div>

            <div className="form-stack">
              <label className="field">
                Item Name
                <input
                  type="text"
                  placeholder="Buy new shoes, Groceries, Headphones..."
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                />
              </label>

              <label className="field">
                Category
                <select
                  className="field-select"
                  value={itemCategory}
                  onChange={(e) => setItemCategory(e.target.value as ShoppingCategory)}
                >
                  {SHOPPING_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <div className="field">
                <span className="muted" style={{ fontWeight: 500 }}>
                  Priority (optional)
                </span>
                <div className="chips">
                  {PRIORITIES.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={itemPriority === p ? 'chip on' : 'chip'}
                      onClick={() => setItemPriority(p)}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <label className="field">
                Expected Purchase Date (optional)
                <input
                  type="date"
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                />
              </label>

              <label className="field">
                Notes (optional)
                <textarea
                  placeholder="Brand, size, or store reminder..."
                  value={itemNotes}
                  onChange={(e) => setItemNotes(e.target.value)}
                />
              </label>

              {formError && <p className="error">{formError}</p>}

              <div className="sheet-actions">
                <button
                  type="button"
                  className="primary"
                  onClick={handleSaveItem}
                  disabled={savingForm}
                >
                  {savingForm ? 'Saving...' : 'Save Item'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setShowForm(false)}
                  disabled={savingForm}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {confirmDeleteItem && (
        <div
          className="sheet-backdrop"
          onClick={() => !deleting && setConfirmDeleteItem(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete shopping item"
        >
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-box">
              <p className="confirm-title">
                Delete &quot;{confirmDeleteItem.name}&quot;?
              </p>
              <p className="muted">
                This will permanently remove the item from your shopping list.
              </p>
              <div className="sheet-actions">
                <button
                  type="button"
                  className="danger"
                  onClick={handleConfirmDelete}
                  disabled={deleting}
                >
                  {deleting ? 'Deleting...' : 'Delete Item'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setConfirmDeleteItem(null)}
                  disabled={deleting}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
