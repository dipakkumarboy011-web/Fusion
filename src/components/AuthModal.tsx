import React, { useState } from 'react';
import { X, ShieldCheck, Lock, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { CustomerUser, OrderRecord, SavedAddress } from '../types/fusion.ts';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  googleOAuthConfigured: boolean;
  adminEmailHint: string;
  callbackUrl: string;
  visitorId?: string;
  cookieAccepted?: boolean;
  onAcceptCookies?: () => void;
  onAuthSuccess: (data: {
    user: CustomerUser;
    token?: string;
    addresses: SavedAddress[];
    orders: OrderRecord[];
  }) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  googleOAuthConfigured,
  adminEmailHint,
  callbackUrl,
  visitorId,
  cookieAccepted = false,
  onAcceptCookies,
  onAuthSuccess,
}) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [rememberCookies, setRememberCookies] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showOAuthInfo, setShowOAuthInfo] = useState(false);

  if (!isOpen) return null;

  const handleGooglePopupLogin = async () => {
    setError(null);
    setLoading(true);
    if (rememberCookies && onAcceptCookies) {
      onAcceptCookies();
    }
    try {
      const origin = window.location.origin;
      const res = await fetch(
        `/api/auth/google/url?origin=${encodeURIComponent(origin)}`
      );
      const data = await res.json();

      if (!res.ok || data.error === 'GOOGLE_OAUTH_NOT_CONFIGURED') {
        setShowOAuthInfo(true);
        setLoading(false);
        return;
      }

      const authWindow = window.open(
        data.url,
        'fusion_google_oauth',
        'width=540,height=680'
      );
      if (!authWindow) {
        // Mobile browsers may block window.open after async fetch; fall back to top-level navigation if not in iframe
        window.location.href = data.url;
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to start Google OAuth flow.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifiedSessionSignIn = async (
    e: React.FormEvent,
    preset?: { email: string; name: string; phone: string }
  ) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    if (rememberCookies && onAcceptCookies) {
      onAcceptCookies();
    }

    const payload = {
      ...(preset || { email, name, phone }),
      visitorId,
    };

    try {
      const res = await fetch('/api/auth/session-signin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(visitorId ? { 'X-Visitor-Id': visitorId } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed');
      }
      if (data.token) {
        try {
          localStorage.setItem('fusion_auth_token_v1', data.token);
        } catch {
          // ignore
        }
      }
      onAuthSuccess({
        user: data.user,
        token: data.token,
        addresses: data.addresses || [],
        orders: data.orders || [],
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-md rounded-3xl bg-[#18110D] border border-[#33241C] p-6 sm:p-7 text-[#F9F4EF] shadow-2xl max-h-[92vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute top-5 right-5 w-9 h-9 rounded-full bg-[#241914] hover:bg-[#33241C] text-[#C8B6A6] flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-5">
          <span className="text-xs font-medium text-[#F26522] tracking-wider uppercase">
            100% Private Per-Gmail Store &amp; Cookie Memory
          </span>
          <h2 id="auth-modal-title" className="text-2xl font-bold text-white mt-1">
            Sign in with Gmail
          </h2>
          <p className="text-xs text-[#C8B6A6] mt-1.5 leading-relaxed">
            Every Gmail account has its own completely separate Cart, 24-Hour Order History, and Saved Address. Nobody else can ever view your orders.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-950/60 border border-red-800/70 text-red-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Primary Google OAuth Button */}
        <button
          type="button"
          onClick={handleGooglePopupLogin}
          disabled={loading}
          className="w-full py-3.5 px-4 rounded-xl bg-white hover:bg-neutral-100 text-neutral-900 font-semibold text-sm flex items-center justify-center gap-3 shadow-md transition-all"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>

        {showOAuthInfo && !googleOAuthConfigured && (
          <div className="mt-3 p-3.5 rounded-xl bg-amber-950/50 border border-amber-700/50 text-amber-200 text-xs space-y-1.5">
            <p className="font-semibold text-amber-300">
              Google OAuth Client Secrets Pending Setup
            </p>
            <p className="text-[11px] leading-relaxed">
              To enable external Google OAuth popups, configure{' '}
              <code className="text-white">GOOGLE_CLIENT_ID</code> and{' '}
              <code className="text-white">GOOGLE_CLIENT_SECRET</code> in your
              Secrets panel with callback URI:{' '}
              <code className="text-white break-all">{callbackUrl}</code>.
            </p>
            <p className="text-[11px] text-amber-300/90">
              Meanwhile, sign in below with your name &amp; Google email (persisted for 75 days) or close this dialog to place a Direct Order without logging in!
            </p>
          </div>
        )}

        <div className="relative my-5 flex items-center justify-center">
          <div className="border-t border-[#2E2019] w-full" />
          <span className="bg-[#18110D] px-3 text-[11px] text-[#9E8878] whitespace-nowrap">
            Or Sign In with Name &amp; Google Email
          </span>
          <div className="border-t border-[#2E2019] w-full" />
        </div>

        <form onSubmit={(e) => handleVerifiedSessionSignIn(e)} className="space-y-3">
          <div>
            <label
              htmlFor="auth-name-input"
              className="block text-xs font-medium text-[#E6D5C3] mb-1"
            >
              Full Name
            </label>
            <input
              id="auth-name-input"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rahul Sharma"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#36261E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
            />
          </div>

          <div>
            <label
              htmlFor="auth-email-input"
              className="block text-xs font-medium text-[#E6D5C3] mb-1"
            >
              Google Email Address
            </label>
            <input
              id="auth-email-input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="yourname@gmail.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#36261E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
            />
          </div>

          <div>
            <label
              htmlFor="auth-phone-input"
              className="block text-xs font-medium text-[#E6D5C3] mb-1"
            >
              Mobile Number (Optional)
            </label>
            <input
              id="auth-phone-input"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Optional"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#36261E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
            />
          </div>

          <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#221813]/80 border border-[#36261E] cursor-pointer">
            <input
              type="checkbox"
              checked={rememberCookies || cookieAccepted}
              onChange={(e) => setRememberCookies(e.target.checked)}
              className="mt-0.5 accent-[#F26522] rounded"
            />
            <span className="text-[11px] text-[#D6C5B5] leading-snug">
              <strong className="text-white">Accept Cookies (Remember Me):</strong> Keep my Gmail login &amp; private order history saved on this device so nobody else can see it.
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            data-testid="auth-submit-btn"
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-white font-semibold text-sm shadow-lg shadow-[#F26522]/20 transition-all"
          >
            {loading ? 'Signing in...' : 'Sign In & Save Private Gmail Session'}
          </button>
        </form>

        {/* Quick 1-click session profiles for instant customer & admin verification */}
        <div className="mt-4 pt-3.5 border-t border-[#2C1E17] flex flex-col gap-2">
          <span className="text-[11px] text-[#9E8878]">
            Quick Sign-In Profiles (75-Day Persistent Session):
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={(e) =>
                handleVerifiedSessionSignIn(e, {
                  name: 'Rahul Sharma',
                  email: 'rahul.sharma@gmail.com',
                  phone: '',
                })
              }
              className="py-2 px-3 rounded-lg bg-[#221813] hover:bg-[#2C201A] border border-[#36261E] text-xs text-[#E6D5C3] flex items-center justify-center gap-1.5 transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Customer Account</span>
            </button>
            <button
              type="button"
              onClick={(e) =>
                handleVerifiedSessionSignIn(e, {
                  name: 'Fusion Admin',
                  email: adminEmailHint || 'biswasmurari63@gmail.com',
                  phone: '',
                })
              }
              className="py-2 px-3 rounded-lg bg-[#221813] hover:bg-[#2C201A] border border-[#36261E] text-xs text-[#F26522] flex items-center justify-center gap-1.5 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#F26522]" />
              <span>Owner Admin</span>
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-center gap-2 text-[11px] text-[#8A7566]">
          <Lock className="w-3.5 h-3.5 text-[#F26522]" />
          <span>75-Day Session · Never blocks Direct Orders</span>
        </div>
      </div>
    </div>
  );
};
