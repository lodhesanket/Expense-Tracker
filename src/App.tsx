// src/App.tsx
import { MotionConfig, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import {
  type AuthSession,
  getActiveSession,
  logoutSession,
} from './auth/authService';
import { getUserProfile, type UserProfile } from './db/queries';
import {
  HistoryIcon,
  HomeIcon,
  PlusCircleIcon,
  UtensilsIcon,
} from './components/Icons';
import SideDrawer, { type AppRoute } from './components/SideDrawer';
import SettingsSheet from './components/SettingsSheet';
import { type Expense, type ShoppingItem } from './db/queries';
import AddExpense from './screens/AddExpense';
import History, { type HistoryViewMode } from './screens/History';
import Home from './screens/Home';
import Login from './screens/Login';
import Reports, { type ReportsSubTab } from './screens/Reports';
import ShoppingList from './screens/ShoppingList';
import TiffinTracker, { type TiffinBillPrefill } from './screens/TiffinTracker';
import Notes from './screens/Notes';

type ProtectedRoute = AppRoute;

const TAB_SPRING = { type: 'spring' as const, stiffness: 450, damping: 34 };
const VALID_ROUTES = new Set<ProtectedRoute>([
  'home',
  'add',
  'history',
  'reports',
  'shopping',
  'tiffin',
  'notes',
]);

function currentMonthAnchor(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

// Parse protected route from URL hash, defaulting to 'home'
function parseHashRoute(): ProtectedRoute | 'login' {
  const clean = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (clean === 'login') return 'login';
  if (VALID_ROUTES.has(clean as ProtectedRoute)) {
    return clean as ProtectedRoute;
  }
  return 'home';
}

export default function App() {
  // Authentication session hydrated from sessionStorage / localStorage
  const [session, setSession] = useState<AuthSession | null>(() => getActiveSession());
  const [profile, setProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    if (!session) {
      setProfile(null);
      return;
    }
    void getUserProfile()
      .then(setProfile)
      .catch(() => setProfile(null));
  }, [session]);

  // Protected route state synchronized with URL hash
  const [route, setRoute] = useState<ProtectedRoute>(() => {
    const initial = parseHashRoute();
    return initial === 'login' ? 'home' : initial;
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [budgetsUnlocked, setBudgetsUnlocked] = useState(false);

  // Shared anchors across Home, History, and Reports
  const [monthAnchor, setMonthAnchor] = useState<Date>(currentMonthAnchor);
  const [historyViewMode, setHistoryViewMode] = useState<HistoryViewMode>('daily');
  const [historyDayAnchor, setHistoryDayAnchor] = useState<Date>(() => new Date());
  const [yearAnchor, setYearAnchor] = useState<number>(() => new Date().getFullYear());
  const [reportsSubTab, setReportsSubTab] = useState<ReportsSubTab>('monthly');

  // Expense editing, shopping-item, or tiffin-bill prefill state
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [shoppingPrefill, setShoppingPrefill] = useState<ShoppingItem | null>(null);
  const [tiffinBillPrefill, setTiffinBillPrefill] = useState<TiffinBillPrefill | null>(
    null
  );

  // Incremented after any write so all screens and charts stay consistent
  const [dataVersion, setDataVersion] = useState(0);

  function bumpDataVersion() {
    setDataVersion((v) => v + 1);
  }

  // Auto-lock monthly budgets whenever the app moves to the background
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        setBudgetsUnlocked(false);
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Enforce protected routes on mount and whenever hash changes
  useEffect(() => {
    function syncFromHash() {
      const currentSession = getActiveSession();
      if (!currentSession) {
        setSession(null);
        if (window.location.hash !== '#/login') {
          window.location.hash = '#/login';
        }
        return;
      }

      const target = parseHashRoute();
      if (target === 'login') {
        window.location.hash = '#/home';
        setRoute('home');
      } else {
        setRoute(target);
      }
    }

    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, [session]);

  function navigateTo(nextRoute: ProtectedRoute) {
    if (!getActiveSession()) {
      setSession(null);
      window.location.hash = '#/login';
      return;
    }

    if (nextRoute !== 'add') {
      if (editingExpense !== null) setEditingExpense(null);
      if (shoppingPrefill !== null) setShoppingPrefill(null);
      if (tiffinBillPrefill !== null) setTiffinBillPrefill(null);
    }

    setRoute(nextRoute);
    const targetHash = `#/${nextRoute}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }

  function handleAuthenticated(nextSession: AuthSession) {
    setSession(nextSession);
    setRoute('home');
    window.location.hash = '#/home';
  }

  function handleLogout() {
    logoutSession();
    setSession(null);
    setSidebarOpen(false);
    setSettingsOpen(false);
    setEditingExpense(null);
    setShoppingPrefill(null);
    setTiffinBillPrefill(null);
    window.location.hash = '#/login';
  }

  function handleEditExpense(expense: Expense) {
    setShoppingPrefill(null);
    setTiffinBillPrefill(null);
    setEditingExpense(expense);
    navigateTo('add');
  }

  function handleAddToExpensesFromShopping(item: ShoppingItem) {
    setEditingExpense(null);
    setTiffinBillPrefill(null);
    setShoppingPrefill(item);
    navigateTo('add');
  }

  function handleAddTiffinBillToExpenses(prefill: TiffinBillPrefill) {
    setEditingExpense(null);
    setShoppingPrefill(null);
    setTiffinBillPrefill(prefill);
    navigateTo('add');
  }

  function handleSaved() {
    bumpDataVersion();
    if (editingExpense !== null) {
      setEditingExpense(null);
      navigateTo('history');
    } else if (shoppingPrefill !== null) {
      setShoppingPrefill(null);
      navigateTo('shopping');
    } else if (tiffinBillPrefill !== null) {
      setTiffinBillPrefill(null);
      navigateTo('tiffin');
    } else {
      navigateTo('home');
    }
  }

  function handleCancelAddFlow() {
    if (editingExpense !== null) {
      setEditingExpense(null);
      navigateTo('history');
    } else if (shoppingPrefill !== null) {
      setShoppingPrefill(null);
      navigateTo('shopping');
    } else if (tiffinBillPrefill !== null) {
      setTiffinBillPrefill(null);
      navigateTo('tiffin');
    }
  }

  function handleViewAllToday() {
    setHistoryViewMode('daily');
    setHistoryDayAnchor(new Date());
    navigateTo('history');
  }

  function handleOpenBudgets() {
    setReportsSubTab('budgets');
    navigateTo('reports');
  }

  // Unauthenticated gate: render only Login screen and block all protected routes
  if (!session) {
    return (
      <MotionConfig reducedMotion="user">
        <Login onAuthenticated={handleAuthenticated} />
      </MotionConfig>
    );
  }

  const activeBottomTab =
    route === 'shopping' || route === 'reports' || route === 'notes' ? 'home' : route;

  return (
    <MotionConfig reducedMotion="user">
      <main className="app">
        {route === 'home' && (
          <Home
            monthAnchor={monthAnchor}
            dataVersion={dataVersion}
            budgetsUnlocked={budgetsUnlocked}
            onUnlockBudgets={() => setBudgetsUnlocked(true)}
            onLockBudgets={() => setBudgetsUnlocked(false)}
            onMonthChange={setMonthAnchor}
            onDataChanged={bumpDataVersion}
            onAddExpense={() => navigateTo('add')}
            onEditExpense={handleEditExpense}
            onViewAllToday={handleViewAllToday}
            onOpenBudgets={handleOpenBudgets}
            onOpenTiffinTracker={() => navigateTo('tiffin')}
            onOpenNavigation={() => setSidebarOpen(true)}
          />
        )}

        {route === 'add' && (
          <AddExpense
            key={
              editingExpense
                ? `edit-${editingExpense.id}`
                : shoppingPrefill
                  ? `shop-${shoppingPrefill.id}`
                  : tiffinBillPrefill
                    ? `tiffin-${tiffinBillPrefill.note}`
                    : 'new'
            }
            editingExpense={editingExpense}
            shoppingPrefill={shoppingPrefill}
            tiffinBillPrefill={tiffinBillPrefill}
            onSaved={handleSaved}
            onCancelEdit={handleCancelAddFlow}
            onOpenNavigation={() => setSidebarOpen(true)}
          />
        )}

        {route === 'history' && (
          <History
            viewMode={historyViewMode}
            dayAnchor={historyDayAnchor}
            monthAnchor={monthAnchor}
            yearAnchor={yearAnchor}
            dataVersion={dataVersion}
            onViewModeChange={setHistoryViewMode}
            onDayChange={setHistoryDayAnchor}
            onMonthChange={setMonthAnchor}
            onYearChange={setYearAnchor}
            onEditExpense={handleEditExpense}
            onDataChanged={bumpDataVersion}
            onOpenNavigation={() => setSidebarOpen(true)}
          />
        )}

        {route === 'reports' && (
          <Reports
            subTab={reportsSubTab}
            monthAnchor={monthAnchor}
            yearAnchor={yearAnchor}
            dataVersion={dataVersion}
            budgetsUnlocked={budgetsUnlocked}
            onUnlockBudgets={() => setBudgetsUnlocked(true)}
            onLockBudgets={() => setBudgetsUnlocked(false)}
            onSubTabChange={setReportsSubTab}
            onMonthChange={setMonthAnchor}
            onYearChange={setYearAnchor}
            onDataChanged={bumpDataVersion}
            onOpenNavigation={() => setSidebarOpen(true)}
          />
        )}

        {route === 'shopping' && (
          <ShoppingList
            dataVersion={dataVersion}
            onBackHome={() => navigateTo('home')}
            onDataChanged={bumpDataVersion}
            onAddToExpenses={handleAddToExpensesFromShopping}
            onOpenNavigation={() => setSidebarOpen(true)}
          />
        )}

        {route === 'tiffin' && (
          <TiffinTracker
            monthAnchor={monthAnchor}
            dataVersion={dataVersion}
            onMonthChange={setMonthAnchor}
            onBackHome={() => navigateTo('home')}
            onDataChanged={bumpDataVersion}
            onAddBillToExpenses={handleAddTiffinBillToExpenses}
            onOpenNavigation={() => setSidebarOpen(true)}
          />
        )}

        {route === 'notes' && (
          <Notes onOpenNavigation={() => setSidebarOpen(true)} />
        )}
      </main>

      <SideDrawer
        open={sidebarOpen}
        activeRoute={route}
        username={profile?.username || session.username}
        photo={profile?.photo || ''}
        onClose={() => setSidebarOpen(false)}
        onNavigate={(target) => {
          setSidebarOpen(false);
          navigateTo(target);
        }}
        onOpenSettings={() => {
          setSidebarOpen(false);
          setSettingsOpen(true);
        }}
        onLogout={() => {
          setSidebarOpen(false);
          handleLogout();
        }}
      />

      <SettingsSheet
        open={settingsOpen}
        username={profile?.username || session.username}
        onClose={() => setSettingsOpen(false)}
        onDataChanged={bumpDataVersion}
        onProfileChanged={(nextProfile) => {
          setProfile(nextProfile);
          setSession(getActiveSession());
        }}
      />

      {/* Fixed 4-item Bottom Navigation */}
      <nav className="bottom-nav" aria-label="Main navigation">
        {(
          [
            { id: 'home', label: 'Home', Icon: HomeIcon },
            { id: 'add', label: 'Add', Icon: PlusCircleIcon },
            { id: 'history', label: 'History', Icon: HistoryIcon },
            { id: 'tiffin', label: 'Tiffin', Icon: UtensilsIcon },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = activeBottomTab === id;
          return (
            <button
              key={id}
              type="button"
              className={active ? 'nav-btn on' : 'nav-btn'}
              aria-current={active ? 'page' : undefined}
              onClick={() => navigateTo(id)}
            >
              {active && (
                <motion.span
                  className="nav-pill"
                  layoutId="nav-active-pill"
                  transition={TAB_SPRING}
                />
              )}
              <span className="nav-icon">
                <Icon size={20} />
              </span>
              <span className="nav-label">{label}</span>
            </button>
          );
        })}
      </nav>
    </MotionConfig>
  );
}
