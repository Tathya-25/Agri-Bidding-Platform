import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Bell, Sprout, LogOut, HardHat } from 'lucide-react';
import toast from 'react-hot-toast';
import { homePathFor, useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationsContext';
import { errorMessage } from '../../services/api';
import { cn } from '../../utils/cn';
import { Button } from '../ui/Button';
import type { UserRole } from '@/shared/types';

const LINKS: Record<UserRole, { to: string; label: string }[]> = {
  producer: [
    { to: '/producer', label: 'Work orders' },
    { to: '/producer/orders/new', label: 'New order' },
  ],
  bidder: [
    { to: '/marketplace', label: 'Marketplace' },
    { to: '/my-bids', label: 'My bids' },
  ],
};

const NavLinks = ({ role, className }: { role: UserRole; className: string }) => (
  <div className={className}>
    {LINKS[role].map(({ to, label }) => (
      <NavLink
        key={to}
        to={to}
        end
        className={({ isActive }) =>
          cn(
            'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            isActive ? 'bg-emerald-50 text-emerald-700' : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900',
          )
        }
      >
        {label}
      </NavLink>
    ))}
  </div>
);

const NotificationBell = () => {
  const { unreadCount } = useNotifications();
  return (
    <NavLink
      to="/notifications"
      aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
      className={({ isActive }) =>
        cn(
          'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
          isActive ? 'bg-emerald-50 text-emerald-700' : 'text-neutral-600 hover:bg-neutral-100',
        )
      }
    >
      <Bell className="h-5 w-5" />
      {unreadCount > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </NavLink>
  );
};

export const Navbar = () => {
  const { user, activeContractCount, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await logout();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not sign out cleanly.'));
    }
    navigate('/login');
  };

  return (
    <nav className="sticky top-0 z-40 w-full border-b border-neutral-200 bg-white/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link to={user ? homePathFor(user) : '/login'} className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <Sprout className="h-5 w-5" />
            </div>
            <span className="text-xl font-bold text-neutral-900 tracking-tight">AgriBids</span>
          </Link>
          {user && <NavLinks role={user.role} className="hidden items-center gap-1 md:flex" />}
        </div>

        {user && (
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="hidden lg:flex flex-col items-end">
              <span className="text-sm font-medium text-neutral-900">{user.displayName}</span>
              <span className="text-xs text-neutral-500">{user.email}</span>
            </div>

            <div className="flex items-center gap-1.5">
              <span
                className={
                  user.role === 'producer'
                    ? 'rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800'
                    : 'rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900'
                }
              >
                {user.role === 'producer' ? 'Producer' : 'Bidder'}
              </span>
              {activeContractCount > 0 && (
                <Link
                  to="/my-bids?tab=approved"
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-900 hover:bg-sky-200"
                  title="You are the Contractor on these accepted jobs"
                  aria-label={`Contractor, ${activeContractCount} active`}
                >
                  <HardHat className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Contractor ·</span> {activeContractCount}
                  <span className="hidden sm:inline">active</span>
                </Link>
              )}
            </div>

            <NotificationBell />

            <Button variant="ghost" size="sm" onClick={handleLogout} aria-label="Logout" className="text-neutral-500 hover:text-red-600">
              <LogOut className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        )}
      </div>
      {user && <NavLinks role={user.role} className="flex items-center gap-1 border-t border-neutral-100 px-3 py-1.5 md:hidden" />}
    </nav>
  );
};
