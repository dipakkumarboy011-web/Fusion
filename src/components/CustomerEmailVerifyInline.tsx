import React, { useState } from 'react';
import { CheckCircle2, Loader2, Mail, ShieldCheck } from 'lucide-react';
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
import { validateOptionalEmail } from '../utils/customerMemory.ts';

interface CustomerEmailVerifyInlineProps {
  email: string;
  theme?: 'light' | 'dark';
  visitorToken?: string | null;
  onVerifiedSuccess: (data: {
    user: CustomerUser;
    token?: string;
    addresses: SavedAddress[];
    orders: OrderRecord[];
    rememberedProfile?: RememberedCustomerProfileRecord | null;
    firebaseUid?: string;
  }) => void;
}

export const CustomerEmailVerifyInline: React.FC<CustomerEmailVerifyInlineProps> = ({
  email,
  theme = 'light',
  visitorToken,
  onVerifiedSuccess,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isLight = theme === 'light';
  const emailCheck = validateOptionalEmail(email);

  const handleGoogleVerify = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const fbUser = await signInWithFirebaseGoogle();
      if (!fbUser.email) {
        throw new Error('Google sign-in did not provide a verified email.');
      }
      const firebaseIdToken = await fbUser.getIdToken();
      await syncUserProfileToFirestore(fbUser).catch(() => {});

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (visitorToken) headers['X-Visitor-Token'] = visitorToken;

      const res = await fetch('/api/auth/session-signin', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          email: fbUser.email,
          name: fbUser.displayName || fbUser.email.split('@')[0],
          avatar: fbUser.photoURL || '',
          authProvider: 'google',
          firebaseUid: fbUser.uid,
          firebaseIdToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Verification failed.');
      }
      setStatusMsg(`Verified ${fbUser.email}.`);
      onVerifiedSuccess({
        user: data.user,
        token: data.token,
        addresses: data.addresses || [],
        orders: data.orders || [],
        rememberedProfile: data.rememberedProfile || null,
        firebaseUid: fbUser.uid,
      });
      setExpanded(false);
    } catch (err: any) {
      const code = String(err?.code || '');
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setLoading(false);
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Google verification failed. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!emailCheck.valid || !emailCheck.normalized) {
      setErrorMsg('Enter a valid email address above first.');
      return;
    }
    setLoading(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (visitorToken) headers['X-Visitor-Token'] = visitorToken;
      const res = await fetch('/api/customer/email-verify/request', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ email: emailCheck.normalized }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not start email verification.');
      }
      if (data.emailDeliveryConfigured) {
        setOtpRequested(true);
        setStatusMsg(data.message);
      } else {
        setErrorMsg(
          data.message ||
            'Email code delivery is unavailable; use "Continue with Google" to verify immediately.'
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to send verification code.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (!emailCheck.valid || !emailCheck.normalized) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    setLoading(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (visitorToken) headers['X-Visitor-Token'] = visitorToken;
      const res = await fetch('/api/customer/email-verify/confirm', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          email: emailCheck.normalized,
          code: otpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Invalid verification code.');
      }
      setStatusMsg(`Verified ${emailCheck.normalized}.`);
      onVerifiedSuccess({
        user: data.user,
        token: data.token,
        addresses: data.addresses || [],
        orders: data.orders || [],
        rememberedProfile: data.rememberedProfile || null,
      });
      setExpanded(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not verify code.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pt-1">
      {!expanded ? (
        <button
          type="button"
          data-testid="returning-customer-verify-toggle"
          onClick={() => setExpanded(true)}
          className={`text-[11px] font-semibold inline-flex items-center gap-1 hover:underline ${
            isLight ? 'text-[#C83E0B]' : 'text-[#FF8A4C]'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>Returning customer? Verify email to load saved details</span>
        </button>
      ) : (
        <div
          className={`mt-1.5 rounded-xl border p-3 space-y-2.5 text-xs ${
            isLight
              ? 'bg-[#FAF6F2] border-[#E6DCD3] text-[#18110D]'
              : 'bg-[#140D0A] border-[#38261C] text-[#F9F4EF]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>Verify Identity to Restore Saved Details</span>
            </span>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="text-[11px] opacity-70 hover:opacity-100 underline"
            >
              Close
            </button>
          </div>
          <p
            className={`text-[11px] leading-snug ${
              isLight ? 'text-[#6E5A4C]' : 'text-[#B5A090]'
            }`}
          >
            For your privacy, saved details only load after you verify your email via Google or a one-time code.
          </p>

          {errorMsg && (
            <p className="text-[11px] font-semibold text-red-500">{errorMsg}</p>
          )}
          {statusMsg && (
            <p className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{statusMsg}</span>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGoogleVerify()}
              className={`px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 border ${
                isLight
                  ? 'bg-white border-[#DFD3C8] text-[#18110D] hover:bg-[#F5EFE9]'
                  : 'bg-white text-neutral-900 border-neutral-200 hover:bg-neutral-100'
              }`}
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Continue with Google</span>
            </button>

            {!otpRequested && (
              <button
                type="button"
                disabled={loading || !emailCheck.normalized}
                onClick={() => void handleRequestOtp()}
                className={`px-3 py-1.5 rounded-lg font-semibold text-xs flex items-center gap-1.5 border disabled:opacity-50 ${
                  isLight
                    ? 'bg-white border-[#DFD3C8] text-[#5C493C] hover:border-[#F26522]'
                    : 'bg-[#241914] border-[#422D21] text-[#E6D5C3] hover:border-[#F26522]'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Send Email Code</span>
              </button>
            )}
          </div>

          {otpRequested && (
            <form onSubmit={handleConfirmOtp} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit code"
                className={`w-32 px-2.5 py-1.5 rounded-lg border text-xs font-mono ${
                  isLight
                    ? 'bg-white border-[#DFD3C8] text-[#18110D]'
                    : 'bg-[#120C09] border-[#422D21] text-white'
                }`}
              />
              <button
                type="submit"
                disabled={loading || otpCode.length !== 6}
                className="px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-[#E04F16] disabled:opacity-50 text-white font-bold text-xs"
              >
                Verify Code
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
