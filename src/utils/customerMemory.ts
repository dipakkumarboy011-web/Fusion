import type {
  CookieConsentPreferences,
  DirectCustomerProfile,
} from '../types/fusion.ts';
import { isAdminRestaurantAddressPolluted } from './gpsLocation.ts';

export const CUSTOMER_MEMORY_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours (3 days)

export const EMPTY_DIRECT_CUSTOMER_PROFILE: DirectCustomerProfile = {
  name: '',
  phone: '',
  email: '',
  addressText: '',
  consentToSave: false,
};

export function createEmptyDirectCustomerProfile(
  consentToSave = false
): DirectCustomerProfile {
  return {
    name: '',
    phone: '',
    email: '',
    addressText: '',
    consentToSave,
  };
}

/**
 * Normalizes a customer mobile number input while preserving valid digits.
 * Strips non-digit characters (except optional leading +91 country prefix -> last 10 digits if 12 digits starting with 91).
 */
export function normalizeMobileNumberInput(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith('0')) {
    return digitsOnly.slice(1);
  }
  return digitsOnly.slice(0, 15);
}

/**
 * Validates an optional mobile number entered during checkout/profile edit.
 * Empty string is allowed (checkout stays frictionless unless customer types a number).
 * When entered, expects a valid 10-digit Indian mobile number starting with 6-9.
 */
export function validateOptionalMobileNumber(
  raw: string | undefined | null
): { valid: boolean; normalized: string; error?: string } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  const normalized = normalizeMobileNumberInput(trimmed);
  if (!/^[6-9]\d{9}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid 10-digit mobile number (starting with 6-9).',
    };
  }
  return { valid: true, normalized };
}

/**
 * Validates an optional email address. Empty string is allowed.
 */
export function validateOptionalEmail(
  raw: string | undefined | null
): { valid: boolean; normalized: string; error?: string } {
  const normalized = String(raw || '').trim().toLowerCase();
  if (!normalized) {
    return { valid: true, normalized: '' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address (e.g. name@gmail.com).',
    };
  }
  return { valid: true, normalized };
}

export function isCookiePreferenceExpired(
  prefs: Pick<CookieConsentPreferences, 'expiresAtMs' | 'updatedAt'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!prefs) return true;
  if (typeof prefs.expiresAtMs === 'number' && Number.isFinite(prefs.expiresAtMs)) {
    return nowMs >= prefs.expiresAtMs;
  }
  if (prefs.updatedAt) {
    const parsed = new Date(prefs.updatedAt).getTime();
    if (!Number.isNaN(parsed)) {
      return nowMs - parsed >= CUSTOMER_MEMORY_TTL_MS;
    }
  }
  return false;
}

export function isRememberedProfileExpired(
  profile: Pick<DirectCustomerProfile, 'expiresAtMs' | 'updatedAt'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!profile) return true;
  if (typeof profile.expiresAtMs === 'number' && Number.isFinite(profile.expiresAtMs)) {
    return nowMs >= profile.expiresAtMs;
  }
  if (profile.updatedAt) {
    const parsed = new Date(profile.updatedAt).getTime();
    if (!Number.isNaN(parsed)) {
      return nowMs - parsed >= CUSTOMER_MEMORY_TTL_MS;
    }
  }
  return false;
}

/**
 * Browser/cookie persistence is strictly permitted ONLY when:
 * 1) The customer accepted cookies AND opted into remembering checkout details, OR
 * 2) The customer is authenticated with a verified identity and did not turn off remembering.
 * Never persists when optional cookies were declined or unset for guest visitors.
 */
export function canPersistCheckoutMemory(options: {
  prefs: CookieConsentPreferences;
  isVerifiedUser: boolean;
  userConsentToRemember?: boolean;
  nowMs?: number;
}): boolean {
  const nowMs = options.nowMs ?? Date.now();
  if (options.isVerifiedUser) {
    return options.userConsentToRemember !== false;
  }
  if (isCookiePreferenceExpired(options.prefs, nowMs)) {
    return false;
  }
  return (
    options.prefs.status === 'accepted' &&
    options.prefs.rememberCheckoutDetails === true
  );
}

/**
 * Determines whether remembered checkout fields should autofill on load.
 */
export function canAutofillCheckoutMemory(options: {
  prefs: CookieConsentPreferences;
  profile: DirectCustomerProfile | null | undefined;
  isVerifiedUser: boolean;
  userConsentToRemember?: boolean;
  nowMs?: number;
}): boolean {
  const nowMs = options.nowMs ?? Date.now();
  if (!options.profile || options.profile.consentToSave === false) {
    return false;
  }
  if (isRememberedProfileExpired(options.profile, nowMs)) {
    return false;
  }
  return canPersistCheckoutMemory({
    prefs: options.prefs,
    isVerifiedUser: options.isVerifiedUser,
    userConsentToRemember: options.userConsentToRemember,
    nowMs,
  });
}

/**
 * Sanitizes a stored DirectCustomerProfile (clears polluted restaurant address, enforces defaults).
 */
export function sanitizeStoredDirectProfile(
  raw: Partial<DirectCustomerProfile> | null | undefined,
  nowMs: number = Date.now()
): DirectCustomerProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  if (isRememberedProfileExpired(raw as DirectCustomerProfile, nowMs)) {
    return null;
  }
  const polluted = isAdminRestaurantAddressPolluted(
    raw.addressText,
    raw.lat,
    raw.lng
  );
  return {
    name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 100) : '',
    phone: normalizeMobileNumberInput(raw.phone),
    email: validateOptionalEmail(raw.email).normalized,
    addressText: polluted
      ? ''
      : typeof raw.addressText === 'string'
        ? raw.addressText.trim().slice(0, 500)
        : '',
    lat: polluted ? undefined : typeof raw.lat === 'number' ? raw.lat : undefined,
    lng: polluted ? undefined : typeof raw.lng === 'number' ? raw.lng : undefined,
    consentToSave: raw.consentToSave !== false,
    updatedAt: raw.updatedAt || new Date(nowMs).toISOString(),
    expiresAtMs:
      typeof raw.expiresAtMs === 'number' && Number.isFinite(raw.expiresAtMs)
        ? raw.expiresAtMs
        : nowMs + CUSTOMER_MEMORY_TTL_MS,
  };
}

/**
 * Decides whether placing an order or confirming a modified address should overwrite
 * the customer's previously saved default address.
 * Never silently overwrites an existing saved default address when editing for a single order.
 */
export function resolveAddressPersistenceDecision(params: {
  hadSavedDefaultAddress: boolean;
  addressChangedFromSaved: boolean;
  rememberDetails: boolean;
  updateSavedDefault: boolean;
}): {
  shouldPersistAny: boolean;
  shouldUpdateSavedDefaultAddress: boolean;
} {
  if (!params.rememberDetails) {
    return {
      shouldPersistAny: false,
      shouldUpdateSavedDefaultAddress: false,
    };
  }
  if (!params.hadSavedDefaultAddress) {
    return {
      shouldPersistAny: true,
      shouldUpdateSavedDefaultAddress: true,
    };
  }
  return {
    shouldPersistAny: true,
    shouldUpdateSavedDefaultAddress:
      !params.addressChangedFromSaved || params.updateSavedDefault === true,
  };
}

export function normalizeComparableAddress(addr: string | undefined | null): string {
  return String(addr || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function readCookieConsentPreferences(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null | undefined,
  storageKey: string,
  legacyKey?: string,
  nowMs: number = Date.now()
): CookieConsentPreferences {
  const defaultPrefs: CookieConsentPreferences = {
    status: 'unset',
    rememberCheckoutDetails: false,
    updatedAt: new Date(nowMs).toISOString(),
  };
  if (!storage) return defaultPrefs;

  try {
    const raw = storage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CookieConsentPreferences>;
      if (
        parsed &&
        (parsed.status === 'accepted' ||
          parsed.status === 'declined' ||
          parsed.status === 'unset')
      ) {
        if (
          parsed.status !== 'unset' &&
          isCookiePreferenceExpired(
            {
              expiresAtMs: parsed.expiresAtMs,
              updatedAt: parsed.updatedAt || new Date(nowMs).toISOString(),
            },
            nowMs
          )
        ) {
          storage.removeItem(storageKey);
          return defaultPrefs;
        }
        return {
          status: parsed.status,
          rememberCheckoutDetails:
            parsed.status === 'accepted' &&
            Boolean(parsed.rememberCheckoutDetails),
          updatedAt: parsed.updatedAt || new Date(nowMs).toISOString(),
          expiresAtMs: parsed.expiresAtMs,
        };
      }
    }
    if (legacyKey) {
      const legacy = storage.getItem(legacyKey);
      if (legacy === 'accepted') {
        return {
          status: 'accepted',
          rememberCheckoutDetails: true,
          updatedAt: new Date(nowMs).toISOString(),
          expiresAtMs: nowMs + CUSTOMER_MEMORY_TTL_MS,
        };
      }
      if (legacy === 'declined') {
        return {
          status: 'declined',
          rememberCheckoutDetails: false,
          updatedAt: new Date(nowMs).toISOString(),
          expiresAtMs: nowMs + CUSTOMER_MEMORY_TTL_MS,
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return defaultPrefs;
}
