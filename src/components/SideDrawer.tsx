import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect } from 'react';
import {
  HistoryIcon,
  HomeIcon,
  LogOutIcon,
  NotesIcon,
  PlusCircleIcon,
  ReportsIcon,
  SettingsIcon,
  ShoppingBagIcon,
  UtensilsIcon,
  WalletIcon,
  XIcon,
} from './Icons';

export type AppRoute =
  | 'home'
  | 'add'
  | 'history'
  | 'reports'
  | 'shopping'
  | 'tiffin'
  | 'notes';

interface SideDrawerProps {
  open: boolean;
  activeRoute: AppRoute;
  username: string;
  photo?: string;
  onClose: () => void;
  onNavigate: (route: AppRoute) => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

const drawerLinks: {
  route: AppRoute;
  label: string;
  Icon: typeof HomeIcon;
}[] = [
  { route: 'home', label: 'Home', Icon: HomeIcon },
  { route: 'add', label: 'Add transaction', Icon: PlusCircleIcon },
  { route: 'history', label: 'History', Icon: HistoryIcon },
  { route: 'reports', label: 'Reports', Icon: ReportsIcon },
  { route: 'shopping', label: 'Shopping list', Icon: ShoppingBagIcon },
  { route: 'tiffin', label: 'Tiffin tracker', Icon: UtensilsIcon },
  { route: 'notes', label: 'Notes', Icon: NotesIcon },
];

export function SideMenuButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="side-menu-trigger"
      aria-label="Open navigation menu"
      aria-haspopup="dialog"
      onClick={onClick}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M4 6h16M4 12h16M4 18h16" />
      </svg>
    </button>
  );
}

export default function SideDrawer({
  open,
  activeRoute,
  username,
  photo,
  onClose,
  onNavigate,
  onOpenSettings,
  onLogout,
}: SideDrawerProps) {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const duration = prefersReduced ? 0 : 0.22;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="side-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration }}
          onClick={onClose}
        >
          <motion.aside
            id="app-navigation-drawer"
            className="side-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="App navigation"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ duration, ease: 'easeOut' }}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="side-drawer-heading">
              <span className="brand-mark" aria-hidden="true">
                <WalletIcon size={18} />
              </span>
              <div className="side-drawer-brand">
                <strong>Expense Tracker</strong>
                <span>Every rupee, in view</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close navigation menu"
                onClick={onClose}
              >
                <XIcon size={18} />
              </button>
            </div>

            <nav className="side-drawer-nav" aria-label="App sections">
              {drawerLinks.map(({ route, label, Icon }) => {
                const active = activeRoute === route;
                return (
                  <button
                    key={route}
                    type="button"
                    className={active ? 'side-drawer-link active' : 'side-drawer-link'}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onNavigate(route)}
                  >
                    <Icon size={19} />
                    <span>{label}</span>
                  </button>
                );
              })}
              <div className="side-drawer-divider" />
              <button
                type="button"
                className="side-drawer-link"
                onClick={onOpenSettings}
              >
                <SettingsIcon size={19} />
                <span>Settings</span>
              </button>
            </nav>

            <div className="side-drawer-footer">
              <button
                type="button"
                className="side-drawer-profile"
                onClick={onOpenSettings}
                aria-label={`Open profile settings for ${username}`}
              >
                {photo ? (
                  <img className="side-drawer-profile-photo" src={photo} alt="" />
                ) : (
                  <span className="side-drawer-profile-photo side-drawer-profile-placeholder" aria-hidden="true">
                    {username.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="side-drawer-profile-copy">
                  <strong>{username}</strong>
                  <span>View profile &amp; settings</span>
                </span>
              </button>
              <button type="button" className="side-drawer-logout" onClick={onLogout}>
                <LogOutIcon size={18} />
                <span>Log out</span>
              </button>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
