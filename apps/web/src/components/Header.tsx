import React from 'react';
import { UserProfile } from '@abbas-colab-gpu/shared';
import { LogOut, CheckCircle2, AlertCircle } from 'lucide-react';

interface HeaderProps {
  user?: UserProfile;
  authenticated: boolean;
  hasColabScope: boolean;
  onLogin: () => void;
  onLogout: () => void;
  isLoading: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  user,
  authenticated,
  hasColabScope,
  onLogin,
  onLogout,
  isLoading,
}) => {
  return (
    <header className="glass-header sticky top-0 z-50 px-4 md:px-6 py-3.5">
      <div className="header-inner max-w-7xl mx-auto flex items-center justify-between gap-3">
        {/* Brand */}
        <div className="header-brand flex items-center gap-3 min-w-0">
          <img
            src="/logo.png"
            alt="Abbas Colab GPU"
            className="w-12 h-12 md:w-14 md:h-14 rounded-xl object-contain shrink-0 drop-shadow-[0_4px_12px_rgba(34,211,238,0.18)]"
          />
          <div>
            <h1 className="text-lg md:text-xl font-bold text-white flex items-center gap-2 flex-wrap">
              Abbas Colab GPU
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono">
                v1beta
              </span>
            </h1>
            <p className="text-[11px] text-slate-400 hidden sm:inline">لوحة تحكم وتخصيص بيئة عمل NVIDIA T4 عبر Google Colab API</p>
          </div>
        </div>

        {/* Auth / Account */}
        <div className="header-auth flex items-center gap-4 shrink-0">
          {authenticated && user ? (
            <div className="header-account flex items-center gap-3 bg-slate-800/80 border border-slate-700/60 rounded-xl px-3 py-1.5">
              {user.picture ? (
                <img
                  src={user.picture}
                  alt={user.name || user.email}
                  className="header-avatar w-8 h-8 rounded-full border border-slate-600 object-cover"
                />
              ) : (
                <div className="header-avatar w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-xs font-semibold">
                  {user.email.substring(0, 2).toUpperCase()}
                </div>
              )}
              <div className="header-account-details hidden sm:flex flex-col items-end text-right">
                <div className="text-sm font-medium text-slate-200">{user.name || user.email}</div>
                <div className="flex items-center gap-1 text-[11px] hidden sm:flex">
                  {hasColabScope ? (
                    <span className="text-emerald-400 flex items-center gap-0.5">
                      <CheckCircle2 className="w-3 h-3" /> تم منح صلاحية Colab
                    </span>
                  ) : (
                    <span className="text-amber-400 flex items-center gap-0.5">
                      <AlertCircle className="w-3 h-3" /> صلاحية Colab مفقودة
                    </span>
                  )}
                </div>
              </div>
              <button
                onClick={onLogout}
                disabled={isLoading}
                title="تسجيل الخروج"
                className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer mr-2"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={onLogin}
              disabled={isLoading}
              className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium px-4 py-2 rounded-xl text-sm transition-all shadow-md shadow-emerald-950/40 cursor-pointer disabled:opacity-50"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                <path d="M12.24 10.285V13.4h6.887C18.2 16.14 15.645 18 12.24 18c-3.315 0-6-2.685-6-6s2.685-6 6-6c1.47 0 2.815.535 3.86 1.415l2.42-2.42C16.92 3.51 14.74 2.5 12.24 2.5 6.99 2.5 2.74 6.75 2.74 12s4.25 9.5 9.5 9.5c5.49 0 9.135-3.86 9.135-9.295 0-.645-.07-1.275-.195-1.92H12.24z" />
              </svg>
              <span>ربط حساب Google</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
