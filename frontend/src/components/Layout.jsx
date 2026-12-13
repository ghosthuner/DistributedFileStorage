import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, LogOut, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const ROLE_STYLES = {
  teacher: {
    label: 'Faculty / Teacher',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  student: {
    label: 'Student',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  admin: {
    label: 'System Administrator',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};

export default function Layout({ title, subtitle, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [confirmLogout, setConfirmLogout] = useState(false);

  const roleInfo = ROLE_STYLES[user?.role] || {
    label: user?.role || 'User',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  async function handleLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900 leading-tight">
                AcademicDFS
              </div>
              <div className="text-xs text-slate-500 leading-tight">
                Distributed Academic File Sharing
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-right">
              <div>
                <div className="text-sm font-medium text-slate-800 flex items-center justify-end gap-1.5">
                  {user?.role === 'admin' ? (
                    <ShieldCheck className="h-4 w-4 text-amber-600" />
                  ) : (
                    <User className="h-4 w-4 text-slate-500" />
                  )}
                  <span>{user?.fullName}</span>
                </div>
                <div className="text-xs text-slate-500">{user?.email}</div>
              </div>
              <span
                className={`text-xs font-medium px-2.5 py-0.5 rounded-full border ${roleInfo.badge}`}
              >
                {roleInfo.label}
              </span>
            </div>

            {!confirmLogout ? (
              <button
                type="button"
                onClick={() => setConfirmLogout(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 shrink-0"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLogout(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="sm:hidden border-t border-slate-100 px-4 py-2 bg-slate-50 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 truncate">{user?.fullName}</div>
            <div className="text-[11px] text-slate-500 truncate">{user?.email}</div>
          </div>
          <span
            className={`shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full border ${roleInfo.badge}`}
          >
            {roleInfo.label}
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8">
        <div className="mb-6">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}
