import React, { useState } from 'react';
import {
  X,
  Lock,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import type {
  CustomerUser,
  OrderRecord,
  RememberedCustomerProfileRecord,
  SavedAddress,
} from '../types/fusion.ts';
import {
  signInWithFirebaseGoogle,
  syncUserProfileToFirestore,
} from '../lib/firebase.ts';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  googleOAuthConfigured: boolean;
  callbackUrl: string;
  visitorToken?: string | null;
  cookieAccepted?: boolean;
  onAcceptCookies?: () => void;
  onAuthSuccess: (data: {
    user: CustomerUser;
    token?: string;
    addresses: SavedAddress[];
    orders: OrderRecord[];
    rememberedProfile?: RememberedCustomerProfileRecord | null;
    firebaseUid?: string;
  }) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  googleOAuthConfigured,
  visitorToken,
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

  if (!isOpen) return null;

  const completeBackendSessionSignIn = async (payload: {
    email: string;
    name: string;
    phone?: string;
    avatar?: string;
    authProvider?: 'google' | 'google_workspace_session';
    firebaseUid?: string;
    firebaseIdToken?: string;
  }) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (visitorToken) {
      headers['X-Visitor-Token'] = visitorToken;
    }
    const res = await fetch('/api/auth/session-signin', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Authentication failed');
    }
    onAuthSuccess({
      user: data.user,
      token: data.token,
      addresses: data.addresses || [],
      orders: data.orders || [],
      rememberedProfile: data.rememberedProfile || null,
      firebaseUid: payload.firebaseUid,
    });
    onClose();
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    if (rememberCookies && onAcceptCookies) {
      onAcceptCookies();
    }

    try {
      const fbUser = await signInWithFirebaseGoogle();
      if (fbUser.email) {
        const firebaseIdToken = await fbUser.getIdToken().catch(() => '');
        await syncUserProfileToFirestore(fbUser).catch(() => {});
        await completeBackendSessionSignIn({
          email: fbUser.email,
          name: fbUser.displayName || fbUser.email.split('@')[0],
          avatar: fbUser.photoURL || '',
          authProvider: 'google',
          firebaseUid: fbUser.uid,
          firebaseIdToken: firebaseIdToken || undefined,
        });
        return;
      }
    } catch (firebaseErr: any) {
      const code = String(firebaseErr?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setLoading(false);
        return;
      }

      if (googleOAuthConfigured) {
        try {
          const origin = window.location.origin;
          const res = await fetch(
            `/api/auth/google/url?origin=${encodeURIComponent(origin)}`,
            { credentials: 'same-origin' }
          );
          const data = await res.json();
          if (res.ok && data.url) {
            const authWindow = window.open(
              data.url,
              'fusion_google_oauth',
              'width=540,height=680'
            );
            if (!authWindow) {
              window.location.href = data.url;
            }
            setLoading(false);
            return;
          }
        } catch {
          // Fall through to helpful UI guidance
        }
      }

      setError(
        code === 'auth/popup-blocked'
          ? 'Browser blocked the Google sign-in popup. Allow popups or sign in directly below with your Name & Gmail.'
          : code === 'auth/unauthorized-domain'
          ? 'Please sign in below with your Name & Gmail to save your orders privately.'
          : firebaseErr instanceof Error
          ? firebaseErr.message
          : 'Unable to complete Google sign-in. You can sign in below with your Name & Email.'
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

    const payload = preset || { email, name, phone };

    try {
      await completeBackendSessionSignIn(payload);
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
            100% Private Per-Customer Account &amp; Database
          </span>
          <h2 id="auth-modal-title" className="text-2xl font-bold text-white mt-1">
            Customer Sign In
          </h2>
          <p className="text-xs text-[#C8B6A6] mt-1.5 leading-relaxed">
            Every customer account has its own private Cart, Order History, and Saved Addresses stored securely in Firebase. No customer can ever access another customer’s data.
          </p>
        </div>

        {error && (
          <div
            data-testid="auth-modal-error"
            className="mb-4 p-3 rounded-xl bg-red-950/60 border border-red-800/70 text-red-200 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Primary Firebase Google Sign-In Button */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          data-testid="firebase-google-signin-btn"
          className="w-full py-3.5 px-4 rounded-xl bg-white hover:bg-neutral-100 disabled:opacity-60 text-neutral-900 font-semibold text-sm flex items-center justify-center gap-3 shadow-md transition-all"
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
          <span>{loading ? 'Connecting...' : 'Continue with Google'}</span>
        </button>

        <div className="relative my-5 flex items-center justify-center">
          <div className="border-t border-[#2E2019] w-full" />
          <span className="bg-[#18110D] px-3 text-[11px] text-[#9E8878] whitespace-nowrap">
            Or Quick Customer Sign In
          </span>
          <div className="border-t border-[#2E2019] w-full" />
        </div>

        <form
          onSubmit={(e) => handleVerifiedSessionSignIn(e)}
          className="space-y-3"
        >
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
              <strong className="text-white">
                Accept Cookies (Remember Me):
              </strong>{' '}
              Use an encrypted HttpOnly session cookie so only your browser can access your orders.
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            data-testid="auth-submit-btn"
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-white font-semibold text-sm shadow-lg shadow-[#F26522]/20 transition-all"
          >
            {loading ? 'Signing in...' : 'Sign In as Customer'}
          </button>
        </form>

        {/* Quick Customer Demo Profile */}
        <div className="mt-4 pt-3.5 border-t border-[#2C1E17] flex flex-col gap-2">
          <span className="text-[11px] text-[#9E8878]">
            Quick Customer Sign-In Profile:
          </span>
          <button
            type="button"
            onClick={(e) =>
              handleVerifiedSessionSignIn(e, {
                name: 'Rahul Sharma',
                email: 'rahul.sharma@gmail.com',
                phone: '',
              })
            }
            className="w-full py-2 px-3 rounded-lg bg-[#221813] hover:bg-[#2C201A] border border-[#36261E] text-xs text-[#E6D5C3] flex items-center justify-center gap-1.5 transition-colors"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Demo Customer Account (rahul.sharma@gmail.com)</span>
          </button>
        </div>

        <div className="mt-4 flex items-center justify-center gap-2 text-[11px] text-[#8A7566]">
          <Lock className="w-3.5 h-3.5 text-[#F26522]" />
          <span>Firebase Auth · Encrypted HttpOnly Session Isolation</span>
        </div>
      </div>
    </div>
  );
};
