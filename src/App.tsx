import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ShoppingBag,
  Search,
  MapPin,
  Star,
  ArrowRight,
  Zap,
  Award,
  ShieldCheck,
  Flame,
  User,
  Menu as MenuIcon,
  X,
  MessageSquare,
  Phone,
  Mail,
  CheckCircle2,
  RotateCcw,
  History,
  Cookie,
  Lock,
} from 'lucide-react';
import type {
  CartItem,
  CategoryId,
  CustomerReview,
  CustomerUser,
  CustomizationSelection,
  Dish,
  FoodCategory,
  FusionSettings,
  OrderRecord,
  SavedAddress,
} from './types/fusion.ts';
import {
  BEST_SELLER_DISH_IDS,
  DEMO_CUSTOMER_REVIEWS,
  FOOD_CATEGORIES,
  INITIAL_DISHES,
  INITIAL_SETTINGS,
} from './data/initialData.ts';
import {
  HERO_FOOD_SLIDES,
  HERO_SLIDE_INTERVAL_MS,
  buildWhatsAppClickToChatUrl,
  calculateCartTotals,
  calculateItemUnitPrice,
  computeCustomerOrderStats,
  formatCustomizationSummary,
  formatDisplayWhatsAppNumber,
  getCartItemKey,
  getNextHeroSlideIndex,
  getUserStorageScopeKey,
  normalizeWhatsAppNumber,
  pruneExpired24HourOrders,
  validateDishAddToCartSelection,
} from './utils/ordering.ts';
import { playOrderFeedbackTone } from './utils/accessibilityAudio.ts';
import { searchMenuDishes } from './utils/menuSearch.ts';
import { formatDistanceKm } from './utils/deliveryRules.ts';
import { isAdminRestaurantAddressPolluted } from './utils/gpsLocation.ts';
import { MenuProductCard } from './components/MenuProductCard.tsx';
import { DishCustomizationModal } from './components/DishCustomizationModal.tsx';
import { CartDrawer, type CartDrawerTab } from './components/CartDrawer.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { RestaurantGallerySection } from './components/RestaurantGallerySection.tsx';
import { CheckoutModal } from './components/CheckoutModal.tsx';
import {
  DirectOrderModal,
  type DirectCustomerProfile,
} from './components/DirectOrderModal.tsx';
import { RestaurantClosedBanner } from './components/RestaurantClosedBanner.tsx';
import {
  getRestaurantOperatingStatus,
  parseSimulatedIstClockOffsetMs,
} from './utils/restaurantHours.ts';

// Lazy-load secondary views & heavy map modal for faster initial bundle load
const OrderTrackingView = React.lazy(() =>
  import('./components/OrderTrackingView.tsx').then((m) => ({
    default: m.OrderTrackingView,
  }))
);
const CustomerAccountView = React.lazy(() =>
  import('./components/CustomerAccountView.tsx').then((m) => ({
    default: m.CustomerAccountView,
  }))
);
const AdminDashboardView = React.lazy(() =>
  import('./components/AdminDashboardView.tsx').then((m) => ({
    default: m.AdminDashboardView,
  }))
);
const LocationAddressModal = React.lazy(() =>
  import('./components/LocationAddressModal.tsx').then((m) => ({
    default: m.LocationAddressModal,
  }))
);

type ActiveView = 'home' | 'restaurants' | 'menu' | 'track' | 'account' | 'admin';
type PolicyModalType = 'about' | 'contact' | 'privacy' | 'terms' | 'refund' | null;

const CART_STORAGE_KEY = 'fusion_cart_items_v1';
const ADDRESS_STORAGE_KEY = 'fusion_selected_address_v1';
const FAV_REST_STORAGE_KEY = 'fusion_fav_restaurants_v1';
const DIRECT_PROFILE_STORAGE_KEY = 'fusion_direct_customer_profile_v1';
const LOCAL_ORDERS_STORAGE_KEY = 'fusion_order_history_v1';
const DELETED_HISTORY_IDS_KEY = 'fusion_deleted_history_ids_v1';
const AUTH_TOKEN_STORAGE_KEY = 'fusion_auth_token_v1';
const VISITOR_ID_STORAGE_KEY = 'fusion_visitor_id_v1';
const COOKIE_CONSENT_STORAGE_KEY = 'fusion_cookie_consent_v1';
const LAST_ACTIVE_GMAIL_KEY = 'fusion_last_active_gmail_v1';

function getOrInitBrowserVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
    const created = `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
    document.cookie = `fusion_visitor_id=${encodeURIComponent(created)}; path=/; max-age=${90 * 24 * 60 * 60}; SameSite=Lax`;
    return created;
  } catch {
    return 'vis_local_fallback';
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeHeroSlide, setActiveHeroSlide] = useState<number>(0);

  // Automatic 2-second 4-image hero food slider (Sandwich -> Burger -> Chowmein -> Food Roll -> repeat)
  useEffect(() => {
    if (activeView !== 'home') return;
    const intervalId = window.setInterval(() => {
      setActiveHeroSlide((prev) =>
        getNextHeroSlideIndex(prev, HERO_FOOD_SLIDES.length)
      );
    }, HERO_SLIDE_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [activeView]);

  // Real-Time Automatic Restaurant Opening & Closing Clock (Asia/Kolkata IST)
  const [simulatedClockOffsetMs] = useState<number | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return parseSimulatedIstClockOffsetMs(params.get('simIstTime'), Date.now());
    } catch {
      return null;
    }
  });
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState<number>(0);
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const tickId = window.setInterval(() => {
      setLiveNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(tickId);
  }, []);

  // Periodic authoritative server IST clock calibration (graceful fallback if offline)
  useEffect(() => {
    if (simulatedClockOffsetMs !== null) return;
    const syncServerClock = async () => {
      try {
        const res = await fetch('/api/time', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (typeof data.serverNowMs === 'number' && Number.isFinite(data.serverNowMs)) {
          setServerClockOffsetMs(data.serverNowMs - Date.now());
        }
      } catch {
        // Fallback to local clock calculated in Asia/Kolkata
      }
    };
    const syncInterval = window.setInterval(() => {
      void syncServerClock();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(syncInterval);
  }, [simulatedClockOffsetMs]);

  const effectiveIstNowMs =
    liveNowMs +
    (simulatedClockOffsetMs !== null
      ? simulatedClockOffsetMs
      : serverClockOffsetMs);
  const restaurantStatus = useMemo(
    () => getRestaurantOperatingStatus(effectiveIstNowMs),
    [effectiveIstNowMs]
  );
  const isRestaurantOpen = restaurantStatus.isOpen;

  // Catalog & Settings State
  const [categories, setCategories] = useState<FoodCategory[]>(FOOD_CATEGORIES);
  const [dishes, setDishes] = useState<Dish[]>(INITIAL_DISHES);
  const [reviews, setReviews] =
    useState<CustomerReview[]>(DEMO_CUSTOMER_REVIEWS);
  const [settings, setSettings] = useState<FusionSettings>(() => {
    try {
      const localNum =
        localStorage.getItem('fusion_admin_whatsapp_number_v1') || '';
      const norm = normalizeWhatsAppNumber(localNum);
      if (norm) {
        return { ...INITIAL_SETTINGS, whatsappNumber: norm };
      }
    } catch {
      // ignore
    }
    return INITIAL_SETTINGS;
  });
  const [homeWhatsappInput, setHomeWhatsappInput] = useState<string>(() => {
    try {
      const localNum =
        localStorage.getItem('fusion_admin_whatsapp_number_v1') || '';
      const norm = normalizeWhatsAppNumber(localNum);
      return norm.length === 12 && norm.startsWith('91') ? norm.slice(2) : norm;
    } catch {
      return '';
    }
  });
  const [editingHomeWhatsapp, setEditingHomeWhatsapp] = useState<boolean>(false);

  // Per-Browser Visitor ID & Cookie Consent State
  const [visitorId, setVisitorId] = useState<string>(() =>
    getOrInitBrowserVisitorId()
  );
  const [cookieAccepted, setCookieAccepted] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY) === 'accepted' ||
        document.cookie.includes('fusion_cookie_consent=accepted')
      );
    } catch {
      return false;
    }
  });
  const [cookieBannerDismissed, setCookieBannerDismissed] =
    useState<boolean>(false);

  // Auth Token & User State
  const [authToken, setAuthToken] = useState<string | null>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const fromUrl = urlParams.get('auth_token');
      if (fromUrl) {
        localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, fromUrl);
        window.history.replaceState({}, '', window.location.pathname);
        return fromUrl;
      }
      return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<CustomerUser | null>(() => {
    try {
      const token = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
      const rawUser = localStorage.getItem('fusion_current_user_v1');
      if (token && rawUser) {
        return JSON.parse(rawUser) as CustomerUser;
      }
    } catch {
      // ignore
    }
    return null;
  });

  // Compute strict storage scope key: every Gmail account (or unauthenticated visitorId) gets its own isolated storage!
  const initialScopeKey = getUserStorageScopeKey(user?.email, visitorId);
  const storageScopeKey = useMemo(
    () => getUserStorageScopeKey(user?.email, visitorId),
    [user?.email, visitorId]
  );

  // Saved Direct Customer Profile (Scoped per Gmail / Visitor — auto-purges polluted Admin address)
  const [savedDirectProfile, setSavedDirectProfile] =
    useState<DirectCustomerProfile>(() => {
      try {
        const key = `${DIRECT_PROFILE_STORAGE_KEY}_${initialScopeKey}`;
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as DirectCustomerProfile;
          if (
            isAdminRestaurantAddressPolluted(
              parsed.addressText,
              parsed.lat,
              parsed.lng
            )
          ) {
            const cleaned: DirectCustomerProfile = {
              name: parsed.name || user?.name || '',
              addressText: '',
              consentToSave: parsed.consentToSave ?? true,
            };
            localStorage.setItem(key, JSON.stringify(cleaned));
            return cleaned;
          }
          return parsed;
        }
      } catch {
        // ignore
      }
      return { name: user?.name || '', addressText: '', consentToSave: true };
    });

  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<SavedAddress | null>(
    () => {
      try {
        const key = `${ADDRESS_STORAGE_KEY}_${initialScopeKey}`;
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as SavedAddress;
        if (
          isAdminRestaurantAddressPolluted(
            parsed.formattedAddress || parsed.streetLocality,
            parsed.lat,
            parsed.lng
          )
        ) {
          localStorage.removeItem(key);
          return null;
        }
        return parsed;
      } catch {
        return null;
      }
    }
  );

  const [deletedHistoryIds, setDeletedHistoryIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(
        `${DELETED_HISTORY_IDS_KEY}_${initialScopeKey}`
      );
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [orders, setOrders] = useState<OrderRecord[]>(() => {
    try {
      const raw = localStorage.getItem(
        `${LOCAL_ORDERS_STORAGE_KEY}_${initialScopeKey}`
      );
      const parsed = raw ? (JSON.parse(raw) as OrderRecord[]) : [];
      return pruneExpired24HourOrders(parsed, Date.now(), deletedHistoryIds);
    } catch {
      return [];
    }
  });
  const [activeTrackingOrder, setActiveTrackingOrder] =
    useState<OrderRecord | null>(null);

  // OAuth & Maps Config
  const [googleOAuthConfigured, setGoogleOAuthConfigured] = useState(false);
  const [adminEmailHint, setAdminEmailHint] = useState('biswasmurari63@gmail.com');
  const [callbackUrl, setCallbackUrl] = useState('');
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
  );
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Filter & Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchBox, setActiveSearchBox] = useState<
    'hero' | 'menu' | null
  >(null);
  const [selectedCategory, setSelectedCategory] = useState<CategoryId>('all');
  const [vegOnly, setVegOnly] = useState(false);

  // Framer Motion Pop Animation trigger key for Navbar Cart Icon
  const [cartPopKey, setCartPopKey] = useState<number>(0);

  // Persistent Cart State (Scoped per Gmail / Visitor)
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(
        `${CART_STORAGE_KEY}_${initialScopeKey}`
      );
      return raw ? (JSON.parse(raw) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  // Modals & Drawers
  const [directOrderState, setDirectOrderState] = useState<{
    isOpen: boolean;
    dish: Dish | null;
    contextDishes: Dish[];
    contextTitle?: string;
  }>({
    isOpen: false,
    dish: null,
    contextDishes: [],
  });
  const [customizingDish, setCustomizingDish] = useState<Dish | null>(null);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [cartDrawerTab, setCartDrawerTab] = useState<CartDrawerTab>('cart');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [policyModal, setPolicyModal] = useState<PolicyModalType>(null);

  // Newsletter & Toast Feedback
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubscribed, setNewsletterSubscribed] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const triggerToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2800);
  };

  // Deterministically switch/sync isolated storage scope for a Gmail user or Cookie visitorId
  const applyUserScope = (
    nextUser: CustomerUser | null,
    serverOrders?: OrderRecord[],
    serverAddresses?: SavedAddress[],
    nextVisitorId?: string
  ) => {
    const targetVisitor = nextVisitorId || visitorId;
    const targetScope = getUserStorageScopeKey(nextUser?.email, targetVisitor);

    try {
      if (nextUser) {
        localStorage.setItem('fusion_current_user_v1', JSON.stringify(nextUser));
        localStorage.setItem(LAST_ACTIVE_GMAIL_KEY, nextUser.email.toLowerCase());
      } else {
        localStorage.removeItem('fusion_current_user_v1');
        localStorage.removeItem(LAST_ACTIVE_GMAIL_KEY);
      }
    } catch {
      // ignore
    }

    let nextDel: string[] = [];
    try {
      const rawDel = localStorage.getItem(
        `${DELETED_HISTORY_IDS_KEY}_${targetScope}`
      );
      if (rawDel) {
        nextDel = JSON.parse(rawDel) as string[];
      }
    } catch {
      // ignore
    }
    setDeletedHistoryIds(nextDel);

    try {
      const rawCart = localStorage.getItem(
        `${CART_STORAGE_KEY}_${targetScope}`
      );
      setCartItems(rawCart ? (JSON.parse(rawCart) as CartItem[]) : []);
    } catch {
      setCartItems([]);
    }

    if (Array.isArray(serverAddresses)) {
      const cleanServerAddresses = serverAddresses.filter(
        (addr) =>
          !isAdminRestaurantAddressPolluted(
            addr.formattedAddress || addr.streetLocality,
            addr.lat,
            addr.lng
          )
      );
      setSavedAddresses(cleanServerAddresses);
      if (cleanServerAddresses.length > 0) {
        const def =
          cleanServerAddresses.find((a) => a.isDefault) || cleanServerAddresses[0];
        setSelectedAddress(def);
        try {
          localStorage.setItem(
            `${ADDRESS_STORAGE_KEY}_${targetScope}`,
            JSON.stringify(def)
          );
        } catch {
          // ignore
        }
      } else {
        try {
          const addrKey = `${ADDRESS_STORAGE_KEY}_${targetScope}`;
          const rawAddr = localStorage.getItem(addrKey);
          if (rawAddr) {
            const parsedAddr = JSON.parse(rawAddr) as SavedAddress;
            if (
              isAdminRestaurantAddressPolluted(
                parsedAddr.formattedAddress || parsedAddr.streetLocality,
                parsedAddr.lat,
                parsedAddr.lng
              )
            ) {
              localStorage.removeItem(addrKey);
              setSelectedAddress(null);
            } else {
              setSelectedAddress(parsedAddr);
            }
          } else {
            setSelectedAddress(null);
          }
        } catch {
          setSelectedAddress(null);
        }
      }
    }

    try {
      const profKey = `${DIRECT_PROFILE_STORAGE_KEY}_${targetScope}`;
      const rawProf = localStorage.getItem(profKey);
      if (rawProf) {
        const parsedProf = JSON.parse(rawProf) as DirectCustomerProfile;
        if (
          isAdminRestaurantAddressPolluted(
            parsedProf.addressText,
            parsedProf.lat,
            parsedProf.lng
          )
        ) {
          const cleanedProf: DirectCustomerProfile = {
            name: parsedProf.name || nextUser?.name || '',
            addressText: '',
            consentToSave: parsedProf.consentToSave ?? true,
          };
          localStorage.setItem(profKey, JSON.stringify(cleanedProf));
          setSavedDirectProfile(cleanedProf);
        } else {
          setSavedDirectProfile(parsedProf);
        }
      } else {
        setSavedDirectProfile({
          name: nextUser?.name || '',
          addressText: '',
          consentToSave: true,
        });
      }
    } catch {
      setSavedDirectProfile({
        name: nextUser?.name || '',
        addressText: '',
        consentToSave: true,
      });
    }

    let localScopedOrders: OrderRecord[] = [];
    try {
      const rawOrders = localStorage.getItem(
        `${LOCAL_ORDERS_STORAGE_KEY}_${targetScope}`
      );
      if (rawOrders) {
        localScopedOrders = JSON.parse(rawOrders) as OrderRecord[];
      }
    } catch {
      // ignore
    }

    const mergedMap = new Map<string, OrderRecord>();
    if (Array.isArray(serverOrders)) {
      for (const o of serverOrders) {
        mergedMap.set(o.id, o);
      }
    }
    for (const o of localScopedOrders) {
      if (!mergedMap.has(o.id)) {
        mergedMap.set(o.id, o);
      }
    }
    const prunedOrders = pruneExpired24HourOrders(
      Array.from(mergedMap.values()),
      Date.now(),
      nextDel
    );
    try {
      localStorage.setItem(
        `${LOCAL_ORDERS_STORAGE_KEY}_${targetScope}`,
        JSON.stringify(prunedOrders)
      );
    } catch {
      // ignore
    }
    setUser(nextUser);
    setOrders(prunedOrders);
    if (prunedOrders.length > 0) {
      setActiveTrackingOrder(prunedOrders[0]);
    } else if (!nextUser) {
      setActiveTrackingOrder(null);
    }
  };

  // Persist cart, selected address, direct profile, deleted history IDs, and local orders into the scoped keys
  useEffect(() => {
    try {
      localStorage.setItem(
        `${CART_STORAGE_KEY}_${storageScopeKey}`,
        JSON.stringify(cartItems)
      );
    } catch {
      // ignore storage errors
    }
  }, [cartItems, storageScopeKey]);

  useEffect(() => {
    try {
      const key = `${ADDRESS_STORAGE_KEY}_${storageScopeKey}`;
      if (
        selectedAddress &&
        !isAdminRestaurantAddressPolluted(
          selectedAddress.formattedAddress || selectedAddress.streetLocality,
          selectedAddress.lat,
          selectedAddress.lng
        )
      ) {
        localStorage.setItem(key, JSON.stringify(selectedAddress));
      } else {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore storage errors
    }
  }, [selectedAddress, storageScopeKey]);

  useEffect(() => {
    try {
      localStorage.setItem(
        `${DIRECT_PROFILE_STORAGE_KEY}_${storageScopeKey}`,
        JSON.stringify(savedDirectProfile)
      );
    } catch {
      // ignore
    }
  }, [savedDirectProfile, storageScopeKey]);

  useEffect(() => {
    try {
      localStorage.setItem(
        `${DELETED_HISTORY_IDS_KEY}_${storageScopeKey}`,
        JSON.stringify(deletedHistoryIds)
      );
    } catch {
      // ignore
    }
  }, [deletedHistoryIds, storageScopeKey]);

  useEffect(() => {
    try {
      localStorage.setItem(
        `${LOCAL_ORDERS_STORAGE_KEY}_${storageScopeKey}`,
        JSON.stringify(orders)
      );
    } catch {
      // ignore
    }
  }, [orders, storageScopeKey]);

  // Automatically delete any order from History once 24 hours have passed
  useEffect(() => {
    const pruneInterval = window.setInterval(() => {
      setOrders((prev) => {
        const valid = pruneExpired24HourOrders(
          prev,
          Date.now(),
          deletedHistoryIds
        );
        return valid.length === prev.length ? prev : valid;
      });
    }, 30000);
    return () => window.clearInterval(pruneInterval);
  }, [deletedHistoryIds]);

  // Listen for Google Maps Quota Exceeded Event
  useEffect(() => {
    const handleQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  // Accept Cookies handler (remembers visitor & Gmail session across visits)
  const handleAcceptCookies = async () => {
    playOrderFeedbackTone('add');
    setCookieAccepted(true);
    setCookieBannerDismissed(true);
    try {
      localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, 'accepted');
      document.cookie = `fusion_cookie_consent=accepted; path=/; max-age=${90 * 24 * 60 * 60}; SameSite=Lax`;
      document.cookie = `fusion_visitor_id=${encodeURIComponent(visitorId)}; path=/; max-age=${90 * 24 * 60 * 60}; SameSite=Lax`;
    } catch {
      // ignore
    }
    try {
      await fetch('/api/auth/cookie-consent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Visitor-Id': visitorId,
        },
        body: JSON.stringify({ visitorId, accepted: true }),
      });
    } catch {
      // ignore
    }
    triggerToast('Cookies accepted! Your login & private history will be remembered.');
  };

  // Permanent deletion of an order from History ONLY (keeps the actual order active in kitchen/delivery)
  const handleDeleteOrderFromHistory = async (orderId: string) => {
    playOrderFeedbackTone('tap');
    setDeletedHistoryIds((prev) =>
      prev.includes(orderId) ? prev : [...prev, orderId]
    );
    setOrders((prev) => prev.filter((o) => o.id !== orderId));

    try {
      const headers: Record<string, string> = {
        'X-Visitor-Id': visitorId,
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      await fetch(`/api/orders/${encodeURIComponent(orderId)}/history`, {
        method: 'DELETE',
        headers,
      });
    } catch {
      // ignore network error; local scoped deletion already applied
    }
    triggerToast(
      `Order #${orderId} permanently deleted from History (active order remains safe)`
    );
  };

  // Bootstrap initial backend data & session restoration
  const loadBootstrap = async (tokenOverride?: string | null) => {
    try {
      const activeToken =
        tokenOverride !== undefined ? tokenOverride : authToken;
      const headers: Record<string, string> = {
        'X-Visitor-Id': visitorId,
      };
      if (activeToken) {
        headers.Authorization = `Bearer ${activeToken}`;
      }
      const queryParams = new URLSearchParams();
      if (visitorId) {
        queryParams.set('visitorId', visitorId);
      }
      const qs = queryParams.toString() ? `?${queryParams.toString()}` : '';

      const res = await fetch(`/api/bootstrap${qs}`, { headers });
      if (!res.ok) return;
      const data = await res.json();
      if (
        simulatedClockOffsetMs === null &&
        typeof data.serverNowMs === 'number' &&
        Number.isFinite(data.serverNowMs)
      ) {
        setServerClockOffsetMs(data.serverNowMs - Date.now());
      }
      if (data.visitorId && typeof data.visitorId === 'string') {
        setVisitorId(data.visitorId);
        try {
          localStorage.setItem(VISITOR_ID_STORAGE_KEY, data.visitorId);
        } catch {
          // ignore
        }
      }
      if (data.cookieConsentAccepted) {
        setCookieAccepted(true);
      }
      if (data.categories) setCategories(data.categories);
      if (data.dishes) setDishes(data.dishes);
      if (data.reviews) setReviews(data.reviews);
      if (data.settings) {
        const serverNum = normalizeWhatsAppNumber(data.settings.whatsappNumber);
        let localNum = '';
        try {
          localNum = normalizeWhatsAppNumber(
            localStorage.getItem('fusion_admin_whatsapp_number_v1') || ''
          );
        } catch {
          // ignore
        }
        const finalWhatsappNumber =
          serverNum || localNum || data.settings.whatsappNumber;
        setSettings({
          ...data.settings,
          whatsappNumber: finalWhatsappNumber,
        });
        if (finalWhatsappNumber && finalWhatsappNumber !== 'YOUR_PRIVATE_NUMBER') {
          const tenDigit =
            finalWhatsappNumber.length === 12 &&
            finalWhatsappNumber.startsWith('91')
              ? finalWhatsappNumber.slice(2)
              : finalWhatsappNumber;
          setHomeWhatsappInput(tenDigit);
        }
        if (!serverNum && localNum) {
          void fetch('/api/settings/whatsapp-number', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ whatsappNumber: localNum }),
          });
        }
      }
      applyUserScope(
        data.user || null,
        Array.isArray(data.orders) ? data.orders : [],
        Array.isArray(data.addresses) ? data.addresses : [],
        data.visitorId || visitorId
      );
      if (data.authConfig) {
        setGoogleOAuthConfigured(Boolean(data.authConfig.googleOAuthConfigured));
        if (data.authConfig.adminEmailHint) {
          setAdminEmailHint(data.authConfig.adminEmailHint);
        }
        if (data.authConfig.callbackUrl) {
          setCallbackUrl(data.authConfig.callbackUrl);
        }
      }
      if (data.mapsConfig?.apiKey) {
        setMapsApiKey(data.mapsConfig.apiKey);
      }
    } catch (err) {
      console.error('Bootstrap fetch error:', err);
    }
  };

  useEffect(() => {
    void loadBootstrap();
  }, []);

  // Listen for OAuth popup postMessage success
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        const receivedToken = event.data?.token || null;
        if (receivedToken) {
          try {
            localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, receivedToken);
          } catch {
            // ignore
          }
          setAuthToken(receivedToken);
        }
        void loadBootstrap(receivedToken);
        setAuthModalOpen(false);
        triggerToast('Signed in with Google!');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  // Open Direct Order Modal from any food/product image
  const handleOpenDirectOrder = (
    dish: Dish,
    contextDishes: Dish[] = [],
    contextTitle?: string
  ) => {
    if (!isRestaurantOpen) {
      triggerToast(restaurantStatus.bannerSubtext);
      return;
    }
    playOrderFeedbackTone('tap');
    setDirectOrderState({
      isOpen: true,
      dish,
      contextDishes,
      contextTitle,
    });
  };

  // Cart Calculations
  const cartTotals = useMemo(
    () =>
      calculateCartTotals(
        cartItems,
        settings.defaultDeliveryFee,
        settings.freeDeliveryThreshold,
        settings.taxRatePercent,
        0
      ),
    [cartItems, settings]
  );

  // Customer Order History Statistics
  const customerOrderStats = useMemo(
    () => computeCustomerOrderStats(orders, dishes),
    [orders, dishes]
  );

  // Add item to cart + trigger Framer Motion 'pop' animation on navbar cart icon
  const handleAddToCart = (
    dish: Dish,
    quantity: number,
    customization: CustomizationSelection = {
      extraCheese: false,
      selectedAddons: [],
    }
  ) => {
    if (!isRestaurantOpen) {
      triggerToast(restaurantStatus.bannerSubtext);
      return;
    }
    const validation = validateDishAddToCartSelection(dish, customization);
    if (!validation.valid) {
      triggerToast(`Please select Half or Full for ${dish.name}`);
      return;
    }

    playOrderFeedbackTone('add');
    const unitPrice = calculateItemUnitPrice(dish, customization);
    const customKey = getCartItemKey(dish.id, customization);

    setCartItems((prev) => {
      const existingIndex = prev.findIndex((i) => i.cartItemId === customKey);
      if (existingIndex > -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: updated[existingIndex].quantity + quantity,
        };
        return updated;
      }
      return [
        ...prev,
        {
          cartItemId: customKey,
          dish,
          quantity,
          customization,
          unitPrice,
        },
      ];
    });

    // Trigger Framer Motion 'pop' animation on the navbar cart icon
    setCartPopKey((k) => k + 1);
    const summary = formatCustomizationSummary(customization);
    triggerToast(
      `Added ${quantity} × ${dish.name}${summary ? ` (${summary})` : ''} to cart`
    );
  };

  const handleUpdateCartQuantity = (cartItemId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) =>
          item.cartItemId === cartItemId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveCartItem = (cartItemId: string) => {
    setCartItems((prev) => prev.filter((i) => i.cartItemId !== cartItemId));
  };

  const handleToggleDishFavourite = async (dishId: string) => {
    playOrderFeedbackTone('tap');
    if (!user) {
      triggerToast('Sign in or place an order to save your favourite dishes!');
      return;
    }
    const exists = user.favouriteDishIds.includes(dishId);
    const nextFavs = exists
      ? user.favouriteDishIds.filter((id) => id !== dishId)
      : [...user.favouriteDishIds, dishId];

    const updatedUser = { ...user, favouriteDishIds: nextFavs };
    setUser(updatedUser);

    try {
      await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ favouriteDishIds: nextFavs }),
      });
    } catch {
      // ignore
    }
  };

  const handleReorder = (order: OrderRecord) => {
    if (!isRestaurantOpen) {
      triggerToast(restaurantStatus.bannerSubtext);
      return;
    }
    playOrderFeedbackTone('add');
    const firstItem = order.items[0];
    const matchedDish =
      dishes.find((d) => d.id === firstItem?.dishId) ||
      dishes.find((d) => d.name === firstItem?.dishName) ||
      dishes[0];

    if (order.items.length === 1 && matchedDish) {
      handleOpenDirectOrder(matchedDish);
      return;
    }

    const newItems: CartItem[] = order.items.map((item) => {
      const dish =
        dishes.find((d) => d.id === item.dishId) ||
        dishes.find((d) => d.name === item.dishName) ||
        dishes[0];
      return {
        cartItemId: `reorder_${item.dishId}_${Date.now()}_${Math.random()}`,
        dish,
        quantity: item.quantity,
        unitPrice: item.unitPrice || dish.price,
        customization: {
          selectedAddons: [],
          specialInstructions: item.customizationSummary,
        },
      };
    });
    setCartItems(newItems);
    setCartPopKey((k) => k + 1);
    setCheckoutModalOpen(true);
    triggerToast(`Loaded ${order.items.length} dishes from Order #${order.id}`);
  };

  const handleAddOrderToCart = (order: OrderRecord) => {
    if (!isRestaurantOpen) {
      triggerToast(restaurantStatus.bannerSubtext);
      return;
    }
    for (const item of order.items || []) {
      const matchedDish =
        dishes.find((d) => d.id === item.dishId) ||
        dishes.find((d) => d.name === item.dishName) ||
        dishes[0];
      if (matchedDish) {
        handleAddToCart(matchedDish, item.quantity);
      }
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
    } catch {
      // ignore
    }
    try {
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      localStorage.removeItem('fusion_current_user_v1');
      localStorage.removeItem(LAST_ACTIVE_GMAIL_KEY);
    } catch {
      // ignore
    }
    setAuthToken(null);
    applyUserScope(null, [], [], visitorId);
    setActiveView('home');
    triggerToast('Signed out');
  };

  // Canonical Best Sellers linked strictly to original dish records (no duplicates)
  const bestSellerDishes = useMemo(() => {
    return BEST_SELLER_DISH_IDS.map((id) =>
      dishes.find((d) => d.id === id && d.available)
    ).filter((d): d is Dish => Boolean(d));
  }, [dishes]);

  // Filtered Dishes across all 19 categories + Best Sellers + live search
  // Global YouTube-style fuzzy & phonetic search for instant autocomplete suggestions
  const globalSearchOutput = useMemo(() => {
    const baseAvailable = dishes.filter(
      (dish) => dish.available && (!vegOnly || dish.isVeg)
    );
    return searchMenuDishes(searchQuery, baseAvailable, categories);
  }, [dishes, categories, vegOnly, searchQuery]);

  // Filtered & Relevance-Ranked Dishes across all 19 categories + Best Sellers + typo-tolerant search
  const menuSearchOutput = useMemo(() => {
    const categoryPool = dishes.filter((dish) => {
      if (!dish.available) return false;
      if (vegOnly && !dish.isVeg) return false;
      if (selectedCategory === 'best-sellers') {
        if (!BEST_SELLER_DISH_IDS.includes(dish.id)) return false;
      } else if (
        selectedCategory !== 'all' &&
        dish.categoryId !== selectedCategory
      ) {
        return false;
      }
      return true;
    });

    if (!searchQuery.trim()) {
      return {
        results: categoryPool.map((dish) => ({
          dish,
          score: 0,
          isExactMatch: true,
          matchedTerms: [],
        })),
        normalizedQuery: '',
        didYouMean: null as string | null,
        keywordSuggestions: [] as string[],
      };
    }

    const inCategory = searchMenuDishes(searchQuery, categoryPool, categories);
    // If a specific category tab has 0 matches while searching, fall back to full menu matches so the user still finds their dish
    if (inCategory.results.length === 0 && selectedCategory !== 'all') {
      return globalSearchOutput;
    }
    return inCategory;
  }, [
    dishes,
    categories,
    vegOnly,
    selectedCategory,
    searchQuery,
    globalSearchOutput,
  ]);

  const filteredDishes = useMemo(
    () => menuSearchOutput.results.map((r) => r.dish),
    [menuSearchOutput]
  );

  const handleSelectSearchSuggestion = (
    nextQuery: string,
    scrollToMenu = true
  ) => {
    setSearchQuery(nextQuery);
    setSelectedCategory('all');
    setActiveSearchBox(null);
    if (scrollToMenu) {
      window.setTimeout(() => {
        const el = document.getElementById('featured-menu-section');
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    }
  };

  // Group filtered dishes cleanly by category when viewing All Items without a search query
  const groupedMenuSections = useMemo(() => {
    if (selectedCategory !== 'all' || searchQuery.trim()) {
      return [];
    }
    return categories
      .map((cat) => ({
        category: cat,
        items: filteredDishes.filter((d) => d.categoryId === cat.id),
      }))
      .filter((section) => section.items.length > 0);
  }, [categories, filteredDishes, selectedCategory, searchQuery]);

  const displayAddressLabel =
    savedDirectProfile.addressText ||
    selectedAddress?.formattedAddress ||
    selectedAddress?.streetLocality ||
    '';

  const activeUserLat =
    selectedAddress?.lat && Number.isFinite(selectedAddress.lat) && Math.abs(selectedAddress.lat) > 1e-6
      ? selectedAddress.lat
      : savedDirectProfile.lat && Number.isFinite(savedDirectProfile.lat) && Math.abs(savedDirectProfile.lat) > 1e-6
      ? savedDirectProfile.lat
      : null;
  const activeUserLng =
    selectedAddress?.lng && Number.isFinite(selectedAddress.lng) && Math.abs(selectedAddress.lng) > 1e-6
      ? selectedAddress.lng
      : savedDirectProfile.lng && Number.isFinite(savedDirectProfile.lng) && Math.abs(savedDirectProfile.lng) > 1e-6
      ? savedDirectProfile.lng
      : null;

  const [homeDistanceKm, setHomeDistanceKm] = useState<number | null>(null);

  useEffect(() => {
    if (activeUserLat === null || activeUserLng === null) {
      setHomeDistanceKm(null);
      return;
    }
    const controller = new AbortController();
    fetch('/api/delivery/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: activeUserLat,
        lng: activeUserLng,
        subtotal: Math.max(80, cartTotals.subtotal),
      }),
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.distanceKm === 'number') {
          setHomeDistanceKm(data.distanceKm);
        }
      })
      .catch(() => {
        // ignore abort/network error
      });
    return () => controller.abort();
  }, [activeUserLat, activeUserLng, cartTotals.subtotal]);

  return (
    <div
      data-restaurant-open={isRestaurantOpen ? 'true' : 'false'}
      className="min-h-screen flex flex-col bg-[#0D0907] text-[#F9F4EF] selection:bg-[#F26522] selection:text-white overflow-x-hidden"
    >
      {/* Automatic Restaurant Closed Notification Banner (IST 10:00 AM – 10:00 PM) */}
      <RestaurantClosedBanner status={restaurantStatus} />

      {/* Mandatory Google Maps Platform Quota Notice */}
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            key="fusion-toast"
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            role="status"
            aria-live="polite"
            className="fixed top-20 right-4 z-50 px-4 py-3 rounded-2xl glass-surface border border-[#F26522]/60 text-white text-xs font-semibold shadow-2xl flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 text-[#F26522] shrink-0" />
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* TOP NAVIGATION BAR */}
      <header className="sticky top-0 z-40 glass-surface border-b border-[#261A13]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-18 flex items-center justify-between gap-3 sm:gap-4">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveView('home');
              setSelectedCategory('all');
            }}
            className="flex items-center gap-2.5 text-left shrink-0 whitespace-nowrap group"
          >
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F26522] to-[#C83E0B] flex items-center justify-center shadow-md shadow-[#F26522]/25 group-hover:scale-105 transition-transform">
              <Flame className="w-5 h-5 text-white fill-white" />
            </span>
            <span className="font-serif-display text-2xl font-bold tracking-tight text-white">
              Fusion
            </span>
          </button>

          {/* Zone 2: Primary Single-Line Navigation Links */}
          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#D6C5B5]"
          >
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'restaurants', label: 'Restaurants' },
                { id: 'menu', label: 'Menu' },
                { id: 'track', label: 'Track Order' },
                { id: 'account', label: `My Orders (${orders.length})` },
                ...(user?.role === 'admin'
                  ? [{ id: 'admin', label: 'Admin' }]
                  : []),
              ] as { id: ActiveView; label: string }[]
            ).map((navItem) => {
              const isActive = activeView === navItem.id;
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => setActiveView(navItem.id)}
                  className={`relative py-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'text-[#F26522] font-semibold'
                      : navItem.id === 'admin'
                      ? 'text-amber-400 hover:text-amber-300'
                      : 'hover:text-white'
                  }`}
                >
                  <span>{navItem.label}</span>
                  {isActive && (
                    <motion.span
                      layoutId="activeNavUnderline"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-[#F26522]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Location Pill, Animated Cart Trigger, and Profile/Login CTA */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setLocationModalOpen(true)}
              aria-label="Select delivery location"
              className="hidden lg:flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#19110D] hover:bg-[#231813] border border-[#302119] text-xs text-[#E6D5C3] max-w-[260px] whitespace-nowrap transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
              <span className="truncate">
                {displayAddressLabel || 'Set Delivery Location'}
              </span>
              {homeDistanceKm !== null && (
                <span className="text-[10px] font-bold text-emerald-300 shrink-0 tabular-nums">
                  · {formatDistanceKm(homeDistanceKm)}
                </span>
              )}
            </button>

            {/* FRAMER MOTION 'POP' ANIMATION ON CART ICON WHEN NEW ITEM ADDED */}
            <motion.button
              key={cartPopKey}
              type="button"
              onClick={() => {
                setCartDrawerTab('cart');
                setCartDrawerOpen(true);
              }}
              aria-label={`Shopping cart with ${cartTotals.itemCount} items`}
              initial={cartPopKey > 0 ? { scale: 0.85 } : false}
              animate={
                cartPopKey > 0
                  ? {
                      scale: [1, 1.32, 0.92, 1.1, 1],
                      rotate: [0, -8, 8, -3, 0],
                    }
                  : { scale: 1 }
              }
              transition={{ duration: 0.4, ease: 'easeOut' }}
              className="relative w-10 h-10 rounded-full bg-[#19110D] hover:bg-[#251913] border border-[#302119] flex items-center justify-center text-white transition-colors"
            >
              <ShoppingBag className="w-4 h-4" />
              <motion.span
                key={`badge-${cartTotals.itemCount}`}
                initial={{ scale: 0.6 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#F26522] text-white text-[11px] font-bold flex items-center justify-center tabular-nums"
              >
                {cartTotals.itemCount}
              </motion.span>
            </motion.button>

            {/* 24-HOUR ORDER HISTORY BUTTON RIGHT BESIDE CART */}
            <button
              type="button"
              data-testid="navbar-history-btn"
              onClick={() => {
                setCartDrawerTab('history');
                setCartDrawerOpen(true);
              }}
              aria-label={`24-hour order history with ${orders.length} orders`}
              title="24-Hour Order History"
              className="relative h-10 px-3 rounded-full bg-[#19110D] hover:bg-[#251913] border border-[#302119] flex items-center gap-1.5 text-xs font-bold text-white transition-colors"
            >
              <History className="w-4 h-4 text-[#F26522] shrink-0" />
              <span className="hidden sm:inline">History</span>
              <span
                className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center tabular-nums ${
                  orders.length > 0
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#2C1E17] text-[#B5A090]'
                }`}
              >
                {orders.length}
              </span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => setActiveView('account')}
                className="px-3.5 py-2 rounded-full bg-[#241914] hover:bg-[#33241C] border border-[#3B2A21] text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <User className="w-3.5 h-3.5 text-[#F26522]" />
                <span className="max-w-[90px] truncate">
                  {user.name.split(' ')[0]}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-white text-xs font-semibold whitespace-nowrap shadow-md shadow-[#F26522]/25 transition-all"
              >
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden w-10 h-10 rounded-full bg-[#19110D] border border-[#302119] flex items-center justify-center text-white"
            >
              {mobileNavOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <MenuIcon className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileNavOpen && (
          <div className="md:hidden bg-[#140E0B] border-b border-[#2C1E17] px-4 py-4 space-y-3">
            <button
              type="button"
              onClick={() => {
                setLocationModalOpen(true);
                setMobileNavOpen(false);
              }}
              className="w-full p-3 rounded-xl bg-[#1F1510] border border-[#33241C] flex items-center justify-between text-xs text-white"
            >
              <span className="flex items-center gap-2 truncate">
                <MapPin className="w-4 h-4 text-[#F26522] shrink-0" />
                <span className="truncate">
                  {displayAddressLabel || 'Set Delivery Location'}
                </span>
              </span>
              <span className="text-[#F26522] font-semibold shrink-0 ml-2">
                Change
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setActiveView('home');
                  setMobileNavOpen(false);
                }}
                className="p-3 rounded-xl bg-[#1C1410] text-left text-white"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveView('menu');
                  setMobileNavOpen(false);
                }}
                className="p-3 rounded-xl bg-[#1C1410] text-left text-white"
              >
                Full Menu
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveView('restaurants');
                  setMobileNavOpen(false);
                }}
                className="p-3 rounded-xl bg-[#1C1410] text-left text-white"
              >
                Restaurants
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveView('account');
                  setMobileNavOpen(false);
                }}
                className="p-3 rounded-xl bg-[#1C1410] text-left text-white"
              >
                My Orders ({orders.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveView('track');
                  setMobileNavOpen(false);
                }}
                className="p-3 rounded-xl bg-[#1C1410] text-left text-white col-span-2"
              >
                Track Live Order
              </button>
              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('admin');
                    setMobileNavOpen(false);
                  }}
                  className="p-3 rounded-xl bg-[#F26522]/20 border border-[#F26522] text-left text-[#F26522] col-span-2"
                >
                  Open Kitchen Admin Dashboard
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* MAIN VIEW ROUTER */}
      <main className="flex-1 pb-24 md:pb-12">
        <Suspense
          fallback={
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[#B5A090]">
              Loading view...
            </div>
          }
        >
          {activeView === 'track' ? (
            <OrderTrackingView
              activeOrder={activeTrackingOrder}
              recentOrders={orders}
              onSelectOrder={(ord) => setActiveTrackingOrder(ord)}
              onBackHome={() => setActiveView('home')}
            />
          ) : activeView === 'account' ? (
            <CustomerAccountView
              user={user}
              savedProfile={savedDirectProfile}
              addresses={savedAddresses}
              orders={orders}
              dishes={dishes}
              selectedAddress={selectedAddress}
              onSelectAddress={(addr) => setSelectedAddress(addr)}
              onOpenAddressModal={() => setLocationModalOpen(true)}
              onUpdateUser={(u) => setUser(u)}
              onSaveDirectProfile={(prof) => setSavedDirectProfile(prof)}
              onReorder={handleReorder}
              onDeleteOrderFromHistory={handleDeleteOrderFromHistory}
              onDirectOrderDish={(d) => handleOpenDirectOrder(d)}
              onTrackOrder={(ord) => {
                setActiveTrackingOrder(ord);
                setActiveView('track');
              }}
              onQuickAddDish={(d) => handleAddToCart(d, 1)}
              onToggleFavourite={handleToggleDishFavourite}
              onOpenAdmin={() => setActiveView('admin')}
              onOpenLogin={() => setAuthModalOpen(true)}
              onLogout={handleLogout}
              onBackHome={() => setActiveView('home')}
            />
          ) : activeView === 'admin' ? (
            <AdminDashboardView
              user={user}
              mapsApiKey={mapsApiKey}
              onDishesUpdated={(nextDishes) => setDishes(nextDishes)}
              onSettingsUpdated={(nextSettings) => setSettings(nextSettings)}
              onOrdersUpdated={() => void loadBootstrap()}
              onBackHome={() => setActiveView('home')}
            />
          ) : (
            /* HOME / RESTAURANTS / MENU STOREFRONT */
            <div className="space-y-12 sm:space-y-16">
              {/* HERO SECTION — 4-IMAGE AUTOMATIC COMMERCIAL FOOD CAMPAIGN SLIDER */}
              {activeView === 'home' && (
                <section className="relative overflow-hidden bg-gradient-to-b from-[#160202] via-[#0E0202] to-[#0D0907] pt-0 pb-5 sm:py-8 border-b border-[#261510]">
                  {/* Ambient Deep Crimson & Warm Amber Studio Backlight on Wide Screens */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_36%,rgba(165,12,12,0.36),rgba(13,9,7,0)_68%)]"
                  />

                  <div className="max-w-7xl mx-auto px-0 sm:px-6 relative z-10">
                    {/* Responsive Aspect Ratios: Mobile Portrait (3:4), Tablet (4:3), PC/Desktop Widescreen (16:9) */}
                    <div
                      data-testid="fusion-hero-poster"
                      data-active-slide={HERO_FOOD_SLIDES[activeHeroSlide]?.id}
                      data-active-slide-index={activeHeroSlide}
                      className="relative w-full max-w-[540px] sm:max-w-[920px] lg:max-w-[1240px] mx-auto aspect-[3/4] sm:aspect-[4/3] lg:aspect-[16/9] overflow-hidden sm:rounded-3xl sm:border sm:border-[#421512]/90 shadow-[0_32px_80px_-12px_rgba(0,0,0,0.96),0_0_55px_-12px_rgba(180,18,18,0.28),inset_0_1px_0_0_rgba(255,190,150,0.14)] bg-[#090101] select-none"
                    >
                      {/* 4-Slide Automatic Studio Food Photography Plates (Sandwich -> Burger -> Chowmein -> Food Roll) */}
                      {HERO_FOOD_SLIDES.map((slide, idx) => {
                        const isActive = idx === activeHeroSlide;
                        return (
                          <picture
                            key={slide.id}
                            aria-hidden={!isActive}
                            data-slide-id={slide.id}
                            data-slide-active={isActive ? 'true' : 'false'}
                            className={`absolute inset-0 block w-full h-full pointer-events-none will-change-[opacity,transform] transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                              isActive
                                ? `opacity-100 z-[2] ${slide.activeScaleClass}`
                                : `opacity-0 z-[1] ${slide.inactiveScaleClass}`
                            }`}
                          >
                            <source
                              media="(min-width: 1024px)"
                              srcSet={slide.desktopImage}
                              width={1408}
                              height={792}
                            />
                            <source
                              media="(min-width: 640px)"
                              srcSet={slide.tabletImage}
                              width={1200}
                              height={896}
                            />
                            <img
                              src={slide.mobileImage}
                              alt={slide.alt}
                              width={896}
                              height={1152}
                              decoding="async"
                              loading="eager"
                              fetchPriority={idx === 0 ? 'high' : 'auto'}
                              referrerPolicy="no-referrer"
                              className={`w-full h-full object-cover ${slide.objectPositionClass}`}
                            />
                          </picture>
                        );
                      })}

                      {/* Subtle Top-Edge Blend for Studio Header Seam Only — Preserves 100% Vibrant Original Food Colors */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-[7%] bg-gradient-to-b from-[#080101]/70 to-transparent z-[5]"
                      />

                      {/* 1. TOP BAR: FUSION Brand Mark (Left) & NEW DROP Badge (Right) */}
                      <div className="absolute top-[4.4%] inset-x-[4.8%] flex items-start justify-between z-20">
                        {/* Fusion Brand Logo (Replaces Roya Bites) */}
                        <div className="inline-flex flex-col items-start">
                          <div className="inline-flex items-start leading-none">
                            <span className="font-serif-display italic font-bold text-white tracking-tight text-[clamp(1.65rem,6.4vw,2.35rem)] leading-none drop-shadow-[0_3px_12px_rgba(0,0,0,0.9)]">
                              Fusion
                            </span>
                            <span className="text-[clamp(0.6rem,2vw,0.8rem)] font-sans font-bold text-white/95 ml-0.5 mt-0.5 leading-none">
                              ®
                            </span>
                          </div>
                          {/* Golden-Amber Curved Swoosh Underline */}
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 140 14"
                            className="w-[84%] h-2.5 -mt-0.5 ml-0.5 drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]"
                            fill="none"
                          >
                            <path
                              d="M3 11C38 3.5 92 2.5 137 6.5"
                              stroke="url(#fusionGoldSwoosh)"
                              strokeWidth="2.6"
                              strokeLinecap="round"
                            />
                            <defs>
                              <linearGradient
                                id="fusionGoldSwoosh"
                                x1="0%"
                                y1="50%"
                                x2="100%"
                                y2="50%"
                              >
                                <stop offset="0%" stopColor="#D9821B" stopOpacity="0.4" />
                                <stop offset="50%" stopColor="#F5A623" stopOpacity="1" />
                                <stop offset="100%" stopColor="#D9821B" stopOpacity="0.25" />
                              </linearGradient>
                            </defs>
                          </svg>
                        </div>

                        {/* NEW DROP Badge (Kept from Reference) */}
                        <div className="px-4 sm:px-5 py-1.5 sm:py-2 rounded-full bg-gradient-to-b from-[#AD0E0E] via-[#6B0303] to-[#8E0909] border border-[#F87171]/55 shadow-[0_6px_18px_rgba(0,0,0,0.78),0_0_16px_rgba(220,38,38,0.38),inset_0_1px_1px_rgba(255,215,215,0.48)] flex items-center justify-center">
                          <span className="font-sans font-extrabold uppercase tracking-[0.06em] text-white text-[clamp(0.72rem,2.8vw,0.92rem)] leading-none whitespace-nowrap">
                            NEW DROP
                          </span>
                        </div>
                      </div>

                      {/* 2. MAIN DISPLAY HEADLINE: FUSION (Replaces STACKED in Giant Condensed Italic Dark Green) */}
                      <div className="absolute top-[11.5%] sm:top-[6.8%] lg:top-[5.8%] inset-x-[4.5%] z-10 flex items-center justify-center pointer-events-none">
                        <h1 className="sr-only">FUSION</h1>
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 780 220"
                          className="w-full sm:w-[66%] lg:w-[48%] h-auto overflow-visible drop-shadow-[0_6px_14px_rgba(0,0,0,0.46)]"
                        >
                          <g transform="translate(390, 184) scale(1.06, 1.32)">
                            <text
                              x="0"
                              y="0"
                              textAnchor="middle"
                              fill="#06230B"
                              stroke="rgba(255,190,140,0.06)"
                              strokeWidth="1.2"
                              className="font-hero-condensed italic font-black uppercase"
                              style={{
                                fontSize: '188px',
                                fontWeight: 900,
                                fontStyle: 'italic',
                                letterSpacing: '-0.02em',
                              }}
                            >
                              FUSION
                            </text>
                          </g>
                        </svg>
                      </div>

                      {/* 3. REBALANCED BOTTOM ROW: FUSION FOOD Badge (Left), Subtle Campaign Dots, & 5-Star 4.9 Rating Badge (Right) */}
                      <div className="absolute bottom-[5.8%] inset-x-[4.8%] flex items-center justify-between gap-2 z-20">
                        {/* Product Branding Badge: FUSION FOOD */}
                        <div className="px-4 sm:px-5 py-1.5 sm:py-2 rounded-full bg-[#120402]/85 backdrop-blur-sm border border-[#D4822A]/85 shadow-[0_8px_24px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,210,150,0.18)] flex items-center justify-center">
                          <span className="font-sans font-bold uppercase tracking-[0.05em] text-white text-[clamp(0.7rem,2.6vw,0.9rem)] leading-none whitespace-nowrap">
                            FUSION FOOD
                          </span>
                        </div>

                        {/* Subtle 4-Slide Campaign Progress Indicator */}
                        <div
                          aria-hidden="true"
                          className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/35 backdrop-blur-xs border border-white/10"
                        >
                          {HERO_FOOD_SLIDES.map((s, idx) => (
                            <span
                              key={s.id}
                              className={`h-1 rounded-full transition-all duration-500 ${
                                idx === activeHeroSlide
                                  ? 'w-4 bg-[#F26522]'
                                  : 'w-1.5 bg-white/25'
                              }`}
                            />
                          ))}
                        </div>

                        {/* Five-Star 4.9 Rating Badge */}
                        <div
                          aria-label="Rated 4.9 out of 5 stars"
                          className="px-3.5 sm:px-4.5 py-1.5 sm:py-2 rounded-full bg-[#120402]/85 backdrop-blur-sm border border-[#B86B1F]/85 shadow-[0_8px_24px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,210,150,0.18)] flex items-center gap-1.5 sm:gap-2 whitespace-nowrap"
                        >
                          <div
                            aria-hidden="true"
                            className="flex items-center gap-0.5 sm:gap-1 text-[#FBBF24]"
                          >
                            <Star className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-[#FBBF24] text-[#FBBF24]" />
                            <Star className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-[#FBBF24] text-[#FBBF24]" />
                            <Star className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-[#FBBF24] text-[#FBBF24]" />
                            <Star className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-[#FBBF24] text-[#FBBF24]" />
                            <Star className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-[#FBBF24] text-[#FBBF24]" />
                          </div>
                          <span className="font-sans font-bold text-white tabular-nums text-[clamp(0.75rem,2.7vw,0.94rem)] leading-none">
                            4.9
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Compact Integrated Dark Translucent Glass Location & Search Bar (Replaces Old White Box) */}
                    <div className="relative z-40 mt-3.5 sm:mt-4 px-3 sm:px-0 max-w-[540px] sm:max-w-[680px] lg:max-w-[780px] mx-auto">
                      <div className="flex items-center gap-1.5 p-1.5 rounded-full bg-[#140705]/85 backdrop-blur-xl border border-[#3D1810]/85 shadow-[0_16px_38px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,185,140,0.1)]">
                        <button
                          type="button"
                          onClick={() => setLocationModalOpen(true)}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#240D09]/90 hover:bg-[#31120D] border border-[#4E2015]/80 text-[11px] sm:text-xs font-semibold text-[#F5E6D8] shrink-0 transition-colors"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
                          <span className="truncate max-w-[115px] sm:max-w-[165px]">
                            {displayAddressLabel || 'Set Location'}
                          </span>
                          {homeDistanceKm !== null && (
                            <span className="text-[10px] font-bold text-emerald-300 shrink-0 tabular-nums">
                              · {formatDistanceKm(homeDistanceKm)}
                            </span>
                          )}
                        </button>

                        <div className="flex-1 flex items-center gap-1.5 pl-2 pr-0.5 min-w-0">
                          <Search className="w-3.5 h-3.5 text-[#9E8274] shrink-0" />
                          <input
                            type="text"
                            value={searchQuery}
                            onFocus={() => setActiveSearchBox('hero')}
                            onBlur={() =>
                              window.setTimeout(
                                () =>
                                  setActiveSearchBox((prev) =>
                                    prev === 'hero' ? null : prev
                                  ),
                                140
                              )
                            }
                            onChange={(e) => {
                              setSearchQuery(e.target.value);
                              setSelectedCategory('all');
                              setActiveSearchBox('hero');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                setActiveSearchBox(null);
                                const el = document.getElementById(
                                  'featured-menu-section'
                                );
                                el?.scrollIntoView({ behavior: 'smooth' });
                              } else if (e.key === 'Escape') {
                                setActiveSearchBox(null);
                              }
                            }}
                            placeholder="Search dishes, biryani, rolls..."
                            aria-label="Search for restaurants, dishes, cuisines"
                            className="w-full bg-transparent text-xs sm:text-sm text-[#F9F4EF] placeholder-[#8E7264] focus:outline-none min-w-0"
                          />
                          {searchQuery && (
                            <button
                              type="button"
                              onClick={() => setSearchQuery('')}
                              aria-label="Clear search query"
                              className="text-[11px] text-[#B59B8D] hover:text-white px-1.5 shrink-0"
                            >
                              Clear
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSearchBox(null);
                              const el =
                                document.getElementById('featured-menu-section');
                              el?.scrollIntoView({ behavior: 'smooth' });
                            }}
                            aria-label="Search menu"
                            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-br from-[#F26522] to-[#B91C1C] hover:from-[#FF7433] hover:to-[#DC2626] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(242,101,34,0.35)] transition-transform active:scale-95"
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* YouTube-Style Live Typo-Tolerant Search Suggestions Dropdown */}
                      {activeSearchBox === 'hero' &&
                        searchQuery.trim().length > 0 &&
                        globalSearchOutput.results.length > 0 && (
                          <div
                            data-testid="hero-search-suggestions"
                            role="listbox"
                            aria-label="Matching dish suggestions"
                            className="absolute left-3 right-3 sm:left-0 sm:right-0 top-full mt-2 rounded-2xl bg-[#160D09]/98 backdrop-blur-xl border border-[#3E2418] shadow-[0_20px_50px_rgba(0,0,0,0.9)] overflow-hidden text-left z-50"
                          >
                            {globalSearchOutput.didYouMean && (
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() =>
                                  handleSelectSearchSuggestion(
                                    globalSearchOutput.didYouMean!,
                                    true
                                  )
                                }
                                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[#22130C] hover:bg-[#2C180F] border-b border-[#341E14] text-xs transition-colors"
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <Search className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
                                  <span className="text-[#C8B2A0] truncate">
                                    Showing closest match:{' '}
                                    <strong className="text-white font-bold">
                                      {globalSearchOutput.didYouMean}
                                    </strong>
                                  </span>
                                </span>
                                <span className="text-[11px] font-semibold text-[#F26522] shrink-0">
                                  View all ({globalSearchOutput.results.length})
                                </span>
                              </button>
                            )}

                            <div className="divide-y divide-[#251610] max-h-72 overflow-y-auto">
                              {globalSearchOutput.results
                                .slice(0, 5)
                                .map(({ dish }) => {
                                  const catName =
                                    categories.find(
                                      (c) => c.id === dish.categoryId
                                    )?.name || '';
                                  return (
                                    <button
                                      key={dish.id}
                                      type="button"
                                      role="option"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() =>
                                        handleSelectSearchSuggestion(
                                          dish.name,
                                          true
                                        )
                                      }
                                      className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#23150E] transition-colors text-left"
                                    >
                                      <img
                                        src={dish.image}
                                        alt={dish.name}
                                        className="w-9 h-9 rounded-lg object-cover shrink-0 border border-[#342016]"
                                      />
                                      <div className="flex-1 min-w-0">
                                        <p className="text-xs sm:text-sm font-semibold text-white truncate">
                                          {dish.name}
                                        </p>
                                        <p className="text-[11px] text-[#9E8777] truncate">
                                          {catName}
                                        </p>
                                      </div>
                                      <span className="text-xs font-bold text-[#F26522] tabular-nums shrink-0">
                                        {typeof dish.halfPrice === 'number' &&
                                        typeof dish.fullPrice === 'number'
                                          ? `₹${dish.halfPrice} / ₹${dish.fullPrice}`
                                          : `₹${dish.price}`}
                                      </span>
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        )}
                    </div>
                  </div>
                </section>
              )}

              {/* RETURNING CUSTOMER RECOGNITION & 1-TAP REORDER BAR */}
              {(savedDirectProfile.name || orders.length > 0) &&
                activeView === 'home' && (
                  <section className="max-w-7xl mx-auto px-4 sm:px-6">
                    <div className="rounded-3xl bg-gradient-to-r from-[#1F1510] via-[#281A13] to-[#1A120D] border border-[#F26522]/35 p-4 sm:p-5 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 shadow-xl">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
                            Welcome back,{' '}
                            {savedDirectProfile.name ||
                              user?.name ||
                              orders[0]?.customerName ||
                              'Guest'}
                          </span>
                          <span className="text-xs font-bold text-[#F26522]">
                            Total Orders: {customerOrderStats.totalOrders}
                          </span>
                        </div>

                        {displayAddressLabel && (
                          <p className="text-xs text-[#D6C5B5] flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
                            <span className="truncate max-w-xl">
                              Saved Address:{' '}
                              <strong className="text-white">
                                {displayAddressLabel}
                              </strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => setLocationModalOpen(true)}
                              className="text-[#F26522] underline font-semibold ml-1 shrink-0"
                            >
                              Change
                            </button>
                          </p>
                        )}

                        {customerOrderStats.favouriteDishes.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[11px] text-[#9E8878]">
                              Your Favourites:
                            </span>
                            {customerOrderStats.favouriteDishes
                              .slice(0, 3)
                              .map((fav) => (
                                <button
                                  key={fav.dish.id}
                                  type="button"
                                  disabled={!isRestaurantOpen}
                                  onClick={() => handleOpenDirectOrder(fav.dish)}
                                  className="px-2.5 py-1 rounded-full bg-[#140D0A] hover:bg-[#F26522] disabled:opacity-50 disabled:cursor-not-allowed border border-[#3B281E] text-[11px] font-bold text-white transition-colors"
                                >
                                  {fav.dish.name} (×{fav.totalQuantity})
                                </button>
                              ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0 w-full lg:w-auto">
                        {orders.length > 0 && (
                          <button
                            type="button"
                            disabled={!isRestaurantOpen}
                            onClick={() => handleReorder(orders[0])}
                            className="flex-1 lg:flex-initial px-5 py-3 rounded-2xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] disabled:from-[#2C2522] disabled:to-[#241E1B] disabled:text-[#8E827A] disabled:cursor-not-allowed text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-[#F26522]/30"
                          >
                            <RotateCcw className="w-4 h-4" />
                            <span>
                              {isRestaurantOpen
                                ? `Reorder (${orders[0].items[0]?.dishName || 'Last Order'})`
                                : 'Ordering Closed'}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setActiveView('account')}
                          className="px-4 py-3 rounded-2xl bg-[#140D0A] hover:bg-[#261B14] border border-[#3B281E] text-xs font-bold text-[#E6D5C3]"
                        >
                          View Past Orders ({orders.length})
                        </button>
                      </div>
                    </div>
                  </section>
                )}

              {/* BEST SELLERS AT FUSION FOOD — LINKED DIRECTLY TO ORIGINAL MENU ITEMS */}
              {activeView === 'home' &&
                !searchQuery.trim() &&
                selectedCategory === 'all' &&
                bestSellerDishes.length > 0 && (
                  <section
                    id="best-sellers-section"
                    className="max-w-6xl mx-auto px-3 sm:px-6 pt-2"
                  >
                    <div className="flex items-end justify-between gap-3 mb-4 sm:mb-5">
                      <div>
                        <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#F26522] font-bold block mb-1">
                          Most Ordered House Favourites
                        </span>
                        <h2 className="font-serif-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                          Best Sellers at Fusion Food
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategory('best-sellers');
                          const el = document.getElementById(
                            'featured-menu-section'
                          );
                          el?.scrollIntoView({ behavior: 'smooth' });
                        }}
                        className="text-xs font-semibold text-[#F26522] hover:text-[#FF7E40] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <span>View All</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div
                      data-testid="best-sellers-grid"
                      className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:gap-5"
                    >
                      {bestSellerDishes.map((dish, idx) => (
                        <MenuProductCard
                          key={dish.id}
                          dish={dish}
                          cartItems={cartItems}
                          priority={idx < 4}
                          showBestSellerNote
                          isRestaurantOpen={isRestaurantOpen}
                          onAddToCart={handleAddToCart}
                          onUpdateCartQuantity={handleUpdateCartQuantity}
                          onDirectOrder={(d) => handleOpenDirectOrder(d)}
                        />
                      ))}
                    </div>
                  </section>
                )}

              {/* COMPLETE FUSION FOOD MENU — 19 CATEGORIES, STRICTLY 2 CARDS PER ROW */}
              <section
                id="featured-menu-section"
                className="max-w-6xl mx-auto px-3 sm:px-6 pt-2"
              >
                {/* Menu Header, Live Search & Pure Veg Control */}
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-3.5 mb-4">
                  <div>
                    <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#F26522] font-bold block mb-1">
                      Freshly Prepared Menu
                    </span>
                    <h2 className="font-serif-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                      {selectedCategory === 'all'
                        ? 'Fusion Food Complete Menu'
                        : selectedCategory === 'best-sellers'
                        ? 'Best Sellers at Fusion Food'
                        : categories.find((c) => c.id === selectedCategory)
                            ?.name || 'Fusion Food Menu'}
                    </h2>
                    <p className="text-xs text-[#A89382] mt-0.5 tabular-nums">
                      Showing {filteredDishes.length} of{' '}
                      {dishes.filter((d) => d.available).length} items across{' '}
                      {categories.length} categories
                    </p>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full md:w-auto">
                    {/* In-Menu Live Search Input with YouTube-Style Fuzzy Suggestions */}
                    <div className="relative flex-1 md:w-72">
                      <Search className="w-3.5 h-3.5 text-[#9E8878] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        data-testid="menu-search-input"
                        value={searchQuery}
                        onFocus={() => setActiveSearchBox('menu')}
                        onBlur={() =>
                          window.setTimeout(
                            () =>
                              setActiveSearchBox((prev) =>
                                prev === 'menu' ? null : prev
                              ),
                            140
                          )
                        }
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setActiveSearchBox('menu');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape' || e.key === 'Enter') {
                            setActiveSearchBox(null);
                          }
                        }}
                        placeholder="Search 170+ dishes..."
                        aria-label="Search menu items"
                        className="w-full pl-8 pr-7 py-2 rounded-xl bg-[#160F0B] border border-[#2E2018] focus:border-[#F26522] text-xs sm:text-sm text-white placeholder-[#8A7566] focus:outline-none transition-colors"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Clear menu search"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#A89382] hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {activeSearchBox === 'menu' &&
                        searchQuery.trim().length > 0 &&
                        globalSearchOutput.results.length > 0 && (
                          <div
                            data-testid="menu-search-suggestions"
                            role="listbox"
                            aria-label="Menu search suggestions"
                            className="absolute left-0 right-0 top-full mt-1.5 rounded-xl bg-[#160D09]/98 backdrop-blur-xl border border-[#3E2418] shadow-[0_18px_40px_rgba(0,0,0,0.88)] overflow-hidden z-50"
                          >
                            {globalSearchOutput.didYouMean && (
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() =>
                                  handleSelectSearchSuggestion(
                                    globalSearchOutput.didYouMean!,
                                    false
                                  )
                                }
                                className="w-full px-3 py-2 flex items-center justify-between gap-2 bg-[#22130C] hover:bg-[#2C180F] border-b border-[#341E14] text-xs transition-colors"
                              >
                                <span className="truncate text-[#C8B2A0]">
                                  Did you mean{' '}
                                  <strong className="text-white">
                                    {globalSearchOutput.didYouMean}
                                  </strong>
                                  ?
                                </span>
                                <span className="text-[11px] font-semibold text-[#F26522] shrink-0">
                                  {globalSearchOutput.results.length} found
                                </span>
                              </button>
                            )}
                            <div className="divide-y divide-[#251610] max-h-60 overflow-y-auto">
                              {globalSearchOutput.results
                                .slice(0, 5)
                                .map(({ dish }) => (
                                  <button
                                    key={dish.id}
                                    type="button"
                                    role="option"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() =>
                                      handleSelectSearchSuggestion(
                                        dish.name,
                                        false
                                      )
                                    }
                                    className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-[#23150E] transition-colors text-left"
                                  >
                                    <img
                                      src={dish.image}
                                      alt={dish.name}
                                      className="w-8 h-8 rounded-md object-cover shrink-0 border border-[#342016]"
                                    />
                                    <span className="flex-1 text-xs font-semibold text-white truncate">
                                      {dish.name}
                                    </span>
                                    <span className="text-[11px] font-bold text-[#F26522] tabular-nums shrink-0">
                                      {typeof dish.halfPrice === 'number' &&
                                      typeof dish.fullPrice === 'number'
                                        ? `₹${dish.halfPrice}/₹${dish.fullPrice}`
                                        : `₹${dish.price}`}
                                    </span>
                                  </button>
                                ))}
                            </div>
                          </div>
                        )}
                    </div>

                    {/* Pure Veg Filter */}
                    <button
                      type="button"
                      data-testid="pure-veg-toggle"
                      onClick={() => setVegOnly((v) => !v)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        vegOnly
                          ? 'bg-emerald-950/70 border-emerald-500 text-emerald-300'
                          : 'bg-[#160F0B] border-[#2E2018] text-[#C8B6A6] hover:border-[#4A3327]'
                      }`}
                    >
                      <span className="w-3 h-3 border border-emerald-500 flex items-center justify-center rounded-[2px]">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      </span>
                      <span>Pure Veg</span>
                    </button>
                  </div>
                </div>

                {/* YouTube-Style Fuzzy Auto-Correction Banner when typo or Hindi phonetic spelling is matched */}
                {searchQuery.trim() &&
                  menuSearchOutput.didYouMean &&
                  filteredDishes.length > 0 && (
                    <div
                      data-testid="did-you-mean-banner"
                      className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#1A100B] border border-[#F26522]/40 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 text-[#D8C6B6]">
                        <span>Showing closest results for</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectSearchSuggestion(
                              menuSearchOutput.didYouMean!,
                              false
                            )
                          }
                          className="font-bold text-[#F26522] hover:underline"
                        >
                          {menuSearchOutput.didYouMean}
                        </button>
                        <span className="text-[#8E7868]">
                          (matched from &ldquo;{searchQuery.trim()}&rdquo;)
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-[#C8B6A6] tabular-nums">
                        Top matches ranked first
                      </span>
                    </div>
                  )}

                {/* Horizontally Scrollable Category Navigation Bar */}
                <div className="sticky top-16 z-30 -mx-3 px-3 sm:-mx-6 sm:px-6 py-2.5 bg-[#0D0907]/95 backdrop-blur-md border-y border-[#231812] mb-5">
                  <div
                    role="tablist"
                    aria-label="Menu Categories"
                    className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selectedCategory === 'all'}
                      data-testid="category-tab-all"
                      onClick={() => setSelectedCategory('all')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-all tabular-nums ${
                        selectedCategory === 'all'
                          ? 'bg-[#F26522] border-[#F26522] text-white shadow-sm'
                          : 'bg-[#17100C] border-[#2D1F17] text-[#D4C2B2] hover:border-[#523A2C] hover:text-white'
                      }`}
                    >
                      All Items ({dishes.filter((d) => d.available).length})
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={selectedCategory === 'best-sellers'}
                      data-testid="category-tab-best-sellers"
                      onClick={() => setSelectedCategory('best-sellers')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-all tabular-nums ${
                        selectedCategory === 'best-sellers'
                          ? 'bg-[#F26522] border-[#F26522] text-white shadow-sm'
                          : 'bg-[#17100C] border-[#2D1F17] text-[#D4C2B2] hover:border-[#523A2C] hover:text-white'
                      }`}
                    >
                      Best Sellers ({bestSellerDishes.length})
                    </button>

                    {categories.map((cat) => {
                      const active = selectedCategory === cat.id;
                      const catCount = dishes.filter(
                        (d) =>
                          d.available &&
                          d.categoryId === cat.id &&
                          (!vegOnly || d.isVeg)
                      ).length;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`category-tab-${cat.id}`}
                          onClick={() => setSelectedCategory(cat.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-all tabular-nums ${
                            active
                              ? 'bg-[#F26522] border-[#F26522] text-white shadow-sm'
                              : 'bg-[#17100C] border-[#2D1F17] text-[#D4C2B2] hover:border-[#523A2C] hover:text-white'
                          }`}
                        >
                          {cat.name} ({catCount})
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Category Optional Add-on Info Strip */}
                {(selectedCategory === 'rolls' ||
                  selectedCategory === 'burgers' ||
                  selectedCategory === 'pizza') && (
                  <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#18100C] border border-[#35241A] flex flex-wrap items-center justify-between gap-2 text-xs text-[#E3D1C0]">
                    <span className="font-semibold text-white">
                      Optional Add-ons (Select per item):
                    </span>
                    <span className="text-[#F26522] font-semibold tabular-nums">
                      {selectedCategory === 'pizza'
                        ? 'Extra Cheese +₹30 · Extra Veg +₹10'
                        : 'Extra Cheese +₹20'}
                    </span>
                  </div>
                )}

                {/* Empty Filter State */}
                {filteredDishes.length === 0 ? (
                  <div className="rounded-2xl bg-[#160F0B] border border-[#2B1E17] p-10 text-center space-y-3">
                    <p className="text-base font-bold text-white">
                      No matching dishes found
                    </p>
                    <p className="text-xs text-[#9E8878]">
                      Try clearing your search or switching to another category.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory('all');
                        setVegOnly(false);
                      }}
                      className="px-5 py-2 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-bold transition-colors"
                    >
                      Reset Filters
                    </button>
                  </div>
                ) : selectedCategory === 'all' && !searchQuery.trim() ? (
                  /* Grouped by 19 Categories — Strictly 2 Cards Per Row Everywhere */
                  <div className="space-y-9">
                    {groupedMenuSections.map(({ category, items }) => (
                      <div
                        key={category.id}
                        id={`category-section-${category.id}`}
                        className="scroll-mt-32"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 mb-3.5 border-b border-[#261A13]">
                          <div className="flex items-baseline gap-2.5">
                            <h3 className="font-serif-display text-xl sm:text-2xl font-bold text-white">
                              {category.name}
                            </h3>
                            <span className="text-xs font-mono text-[#9E8878] tabular-nums">
                              {items.length}{' '}
                              {items.length === 1 ? 'item' : 'items'}
                            </span>
                          </div>
                          {(category.id === 'rolls' ||
                            category.id === 'burgers' ||
                            category.id === 'pizza') && (
                            <span className="text-[11px] font-semibold text-[#F26522] tabular-nums">
                              {category.id === 'pizza'
                                ? 'Optional: Extra Cheese +₹30 · Extra Veg +₹10'
                                : 'Optional: Extra Cheese +₹20'}
                            </span>
                          )}
                        </div>

                        <div
                          data-testid={`menu-grid-${category.id}`}
                          className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:gap-5"
                        >
                          {items.map((dish) => (
                            <MenuProductCard
                              key={dish.id}
                              dish={dish}
                              cartItems={cartItems}
                              isRestaurantOpen={isRestaurantOpen}
                              onAddToCart={handleAddToCart}
                              onUpdateCartQuantity={handleUpdateCartQuantity}
                              onDirectOrder={(d) => handleOpenDirectOrder(d)}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  /* Filtered Category / Best Sellers / Search Results — Strictly 2 Cards Per Row */
                  <div
                    data-testid="filtered-menu-grid"
                    className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:gap-5"
                  >
                    {filteredDishes.map((dish, idx) => (
                      <MenuProductCard
                        key={dish.id}
                        dish={dish}
                        cartItems={cartItems}
                        priority={idx < 4}
                        showBestSellerNote={selectedCategory === 'best-sellers'}
                        isRestaurantOpen={isRestaurantOpen}
                        onAddToCart={handleAddToCart}
                        onUpdateCartQuantity={handleUpdateCartQuantity}
                        onDirectOrder={(d) => handleOpenDirectOrder(d)}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* INSIDE FUSION — REAL RESTAURANT PHOTO GALLERY (BELOW MENU SECTION) */}
              {activeView === 'home' && <RestaurantGallerySection />}

              {/* WHY CHOOSE FUSION — CLEAN VALUE STRIP */}
              {activeView === 'home' && (
                <section className="max-w-7xl mx-auto px-4 sm:px-6">
                  <div className="rounded-3xl world-3d-section-shell border border-[#332219] px-6 py-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
                    <div className="shrink-0">
                      <h2 className="font-serif-display text-2xl font-bold text-white">
                        Why Choose Fusion
                      </h2>
                      <p className="text-xs text-[#A89382] mt-0.5">
                        Crafted for effortless ordering and authentic culinary quality
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 w-full lg:w-auto flex-1 lg:justify-items-end">
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-[#F26522]/15 border border-[#F26522]/30 flex items-center justify-center text-[#F26522] shrink-0">
                          <Zap className="w-4 h-4" />
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-[#F9F4EF]">
                          Instant Direct Order
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-[#F26522]/15 border border-[#F26522]/30 flex items-center justify-center text-[#F26522] shrink-0">
                          <Award className="w-4 h-4" />
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-[#F9F4EF]">
                          Master Chef Recipes
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-[#F26522]/15 border border-[#F26522]/30 flex items-center justify-center text-[#F26522] shrink-0">
                          <MapPin className="w-4 h-4" />
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-[#F9F4EF]">
                          Smart GPS Location
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full bg-[#F26522]/15 border border-[#F26522]/30 flex items-center justify-center text-[#F26522] shrink-0">
                          <ShieldCheck className="w-4 h-4" />
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-[#F9F4EF]">
                          Live Order Tracking
                        </span>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* CUSTOMER REVIEWS SECTION */}
              {activeView === 'home' && (
                <section className="max-w-7xl mx-auto px-4 sm:px-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                      <h2 className="font-serif-display text-2xl sm:text-3xl font-bold text-white">
                        Customer Reviews
                      </h2>
                      <p className="text-xs text-[#A89382] mt-0.5">
                        Verified dining experiences from our regular guests
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {reviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="p-5 rounded-2xl luxury-card-surface border border-[#2E2018] space-y-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#F26522] to-[#9E2D09] text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-md shadow-[#F26522]/25">
                              {rev.authorInitials}
                            </div>
                            <div>
                              <h3 className="text-sm font-bold text-white">
                                {rev.authorName}
                              </h3>
                              <div className="flex items-center gap-0.5 text-amber-400 mt-0.5">
                                {Array.from({ length: rev.rating }).map(
                                  (_, i) => (
                                    <Star
                                      key={i}
                                      className="w-3.5 h-3.5 fill-amber-400"
                                    />
                                  )
                                )}
                              </div>
                            </div>
                          </div>
                          <span className="text-[11px] text-[#9E8878]">
                            {rev.dateLabel}
                          </span>
                        </div>

                        <p className="text-xs sm:text-sm text-[#E6D5C3] italic leading-relaxed">
                          &ldquo;{rev.comment}&rdquo;
                        </p>

                        <p className="text-[11px] text-[#9E8878]">
                          Ordered: {rev.dishOrdered} · {rev.location}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </Suspense>
      </main>

      {/* STICKY MOBILE CART & 24H HISTORY BAR */}
      {!cartDrawerOpen &&
        !checkoutModalOpen &&
        !directOrderState.isOpen &&
        (cartTotals.itemCount > 0 || orders.length > 0) && (
          <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 p-3 bg-gradient-to-t from-[#0D0907] via-[#0D0907]/95 to-transparent flex items-center gap-2">
            {cartTotals.itemCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCartDrawerTab('cart');
                  setCartDrawerOpen(true);
                }}
                className="flex-1 py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#F26522] to-[#E04F16] text-white shadow-2xl flex items-center justify-between"
              >
                <div className="flex items-center gap-2 text-left">
                  <ShoppingBag className="w-4 h-4 shrink-0" />
                  <span className="text-xs sm:text-sm font-extrabold tabular-nums">
                    {cartTotals.itemCount}{' '}
                    {cartTotals.itemCount === 1 ? 'Item' : 'Items'} · ₹
                    {cartTotals.total}
                  </span>
                </div>
                <span className="text-xs sm:text-sm font-extrabold inline-flex items-center gap-1">
                  Your Cart <ArrowRight className="w-4 h-4" />
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="sticky-history-btn"
              onClick={() => {
                setCartDrawerTab('history');
                setCartDrawerOpen(true);
              }}
              className={`${
                cartTotals.itemCount > 0 ? 'px-4' : 'w-full justify-between px-5'
              } py-3.5 rounded-2xl bg-[#1C130E] hover:bg-[#281B14] border border-[#F26522]/50 text-white shadow-2xl flex items-center gap-2`}
            >
              <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold">
                <History className="w-4 h-4 text-[#F26522] shrink-0" />
                <span>History</span>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold tabular-nums">
                {orders.length}
              </span>
            </button>
          </div>
        )}

      {/* FLOATING DESKTOP CART & 24H HISTORY PILL */}
      {!cartDrawerOpen &&
        !checkoutModalOpen &&
        !directOrderState.isOpen &&
        (cartTotals.itemCount > 0 || orders.length > 0) && (
          <div className="hidden md:flex fixed bottom-6 right-6 z-40 items-center gap-2.5">
            {cartTotals.itemCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCartDrawerTab('cart');
                  setCartDrawerOpen(true);
                }}
                title="Open Your Cart"
                aria-label={`Floating shopping cart with ${cartTotals.itemCount} items`}
                className="relative px-4 py-3 rounded-full glass-surface hover:bg-[#2A1D15] border border-[#F26522]/60 text-white font-extrabold text-xs flex items-center gap-2 shadow-2xl transition-all"
              >
                <ShoppingBag className="w-4 h-4 text-[#F26522]" />
                <span className="tabular-nums">
                  Your Cart ({cartTotals.itemCount}) · ₹{cartTotals.total}
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="floating-history-btn"
              onClick={() => {
                setCartDrawerTab('history');
                setCartDrawerOpen(true);
              }}
              title="Open 24-Hour Order History"
              className="relative px-4 py-3 rounded-full glass-surface hover:bg-[#2A1D15] border border-emerald-500/50 text-white font-extrabold text-xs flex items-center gap-2 shadow-2xl transition-all"
            >
              <History className="w-4 h-4 text-[#F26522]" />
              <span>History</span>
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold tabular-nums">
                {orders.length}
              </span>
            </button>
          </div>
        )}

      {/* FOOTER */}
      <footer className="bg-[#090605] border-t border-[#221610] pt-12 pb-24 md:pb-10 text-xs text-[#B5A090]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8 pb-10 border-b border-[#1E140F]">
          {/* Brand Column */}
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#F26522] to-[#C83E0B] flex items-center justify-center">
                <Flame className="w-4 h-4 text-white fill-white" />
              </span>
              <span className="font-serif-display text-2xl font-bold text-white">
                Fusion
              </span>
            </div>
            <p className="text-sm font-medium text-[#E6D5C3]">
              Good Food. Good Mood.
            </p>
            <p className="text-xs text-[#8A7566] leading-relaxed">
              {settings.kitchenAddress}
            </p>
          </div>

          {/* Quick Links */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-white">Quick Links</h3>
            <ul className="space-y-2">
              <li>
                <button
                  type="button"
                  onClick={() => setActiveView('home')}
                  className="hover:text-white transition-colors"
                >
                  Home
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveView('menu')}
                  className="hover:text-white transition-colors"
                >
                  Menu
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveView('restaurants')}
                  className="hover:text-white transition-colors"
                >
                  Restaurants
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveView('account')}
                  className="hover:text-white transition-colors"
                >
                  My Orders &amp; History
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveView('track')}
                  className="hover:text-white transition-colors"
                >
                  Track Order
                </button>
              </li>
            </ul>
          </div>

          {/* Support & Policies */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-white">Support &amp; Legal</h3>
            <ul className="space-y-2">
              <li>
                <button
                  type="button"
                  onClick={() => setPolicyModal('about')}
                  className="hover:text-white transition-colors"
                >
                  About Fusion
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setPolicyModal('terms')}
                  className="hover:text-white transition-colors"
                >
                  Terms &amp; Conditions
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setPolicyModal('privacy')}
                  className="hover:text-white transition-colors"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setPolicyModal('refund')}
                  className="hover:text-white transition-colors"
                >
                  Refund &amp; Cancellation Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setPolicyModal('contact')}
                  className="hover:text-white transition-colors"
                >
                  Contact Us
                </button>
              </li>
            </ul>
          </div>

          {/* Direct WhatsApp & Contact */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-white">Connect With Us</h3>
            <p className="flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-[#F26522]" />
              <span>{settings.supportPhone}</span>
            </p>
            <p className="flex items-center gap-2">
              <Mail className="w-3.5 h-3.5 text-[#F26522]" />
              <span>{settings.supportEmail}</span>
            </p>
            <a
              href={buildWhatsAppClickToChatUrl(
                settings.whatsappNumber,
                'Hello Fusion Kitchen! I have a question about ordering.'
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[#25D366] hover:underline font-semibold pt-1"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>WhatsApp Customer Care</span>
            </a>

            {/* Compact WhatsApp Dispatch Number Setting */}
            <div className="pt-2">
              {normalizeWhatsAppNumber(settings.whatsappNumber) &&
              !editingHomeWhatsapp ? (
                <div className="rounded-xl bg-[#140E0B] border border-[#2C1E17] p-2.5 space-y-1">
                  <span className="text-[10px] text-[#8A7566] uppercase tracking-wider block">
                    Dispatch WhatsApp
                  </span>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-white">
                      {formatDisplayWhatsAppNumber(settings.whatsappNumber)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingHomeWhatsapp(true)}
                      className="text-[11px] text-[#F26522] hover:underline font-semibold"
                    >
                      Change
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[#140E0B] border border-[#2C1E17] p-2.5 space-y-1.5">
                  <label
                    htmlFor="footer-whatsapp-input"
                    className="text-[10px] text-[#C8B6A6] block"
                  >
                    Set 10-Digit Dispatch WhatsApp:
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="footer-whatsapp-input"
                      type="tel"
                      inputMode="numeric"
                      value={homeWhatsappInput}
                      onChange={(e) => setHomeWhatsappInput(e.target.value)}
                      placeholder="9876543210"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0907] border border-[#33241C] text-xs font-mono text-white focus:outline-none focus:border-[#F26522]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const norm = normalizeWhatsAppNumber(homeWhatsappInput);
                        if (!norm) {
                          triggerToast(
                            'Please enter a valid 10-digit WhatsApp number'
                          );
                          return;
                        }
                        try {
                          localStorage.setItem(
                            'fusion_admin_whatsapp_number_v1',
                            norm
                          );
                        } catch {
                          // ignore
                        }
                        setSettings((prev) => ({
                          ...prev,
                          whatsappNumber: norm,
                        }));
                        setEditingHomeWhatsapp(false);
                        triggerToast(
                          `WhatsApp Dispatch Number Saved: ${formatDisplayWhatsAppNumber(
                            norm
                          )}`
                        );
                        try {
                          await fetch('/api/settings/whatsapp-number', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ whatsappNumber: norm }),
                          });
                        } catch {
                          // ignore
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#25D366] text-[#071A0E] font-bold text-xs shrink-0"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Newsletter */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-white">
              Subscribe to our Newsletter
            </h3>
            <p className="text-xs text-[#8A7566]">
              Get the latest food deals &amp; chef specials.
            </p>
            {newsletterSubscribed ? (
              <p className="text-xs text-emerald-400 font-semibold">
                Subscribed! Thank you for joining Fusion.
              </p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newsletterEmail.trim()) {
                    setNewsletterSubscribed(true);
                    setNewsletterEmail('');
                  }
                }}
                className="flex items-center bg-[#18110D] border border-[#2E2019] rounded-full p-1"
              >
                <input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="Enter your email"
                  aria-label="Newsletter email"
                  className="flex-1 bg-transparent px-3 py-1.5 text-xs text-white placeholder-[#7D6859] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Subscribe to newsletter"
                  className="w-8 h-8 rounded-full bg-[#F26522] hover:bg-[#E04F16] text-white flex items-center justify-center shrink-0"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-[#7D6859]">
          <p>© 2026 Fusion. All rights reserved.</p>
          <p>
            Crafted for authentic Indian food lovers · Google Maps features
            subject to Google Maps End User Terms &amp; Privacy Policy.
          </p>
        </div>
      </footer>

      {/* DIRECT ORDER MODAL */}
      <DirectOrderModal
        isOpen={directOrderState.isOpen}
        initialDish={directOrderState.dish}
        contextDishes={directOrderState.contextDishes}
        contextTitle={directOrderState.contextTitle}
        whatsappNumber={settings.whatsappNumber}
        upiId={settings.upiId}
        mapsApiKey={mapsApiKey}
        deliveryDistanceConfig={settings.deliveryDistanceConfig}
        savedProfile={savedDirectProfile}
        savedAddresses={savedAddresses}
        selectedSavedAddress={selectedAddress}
        authToken={authToken}
        visitorId={visitorId}
        isRestaurantOpen={isRestaurantOpen}
        closedNotice={restaurantStatus.bannerSubtext}
        onSaveWhatsappNumber={(newNum) => {
          setSettings((prev) => ({ ...prev, whatsappNumber: newNum }));
          triggerToast(
            `WhatsApp Dispatch Number saved: ${formatDisplayWhatsAppNumber(
              newNum
            )}`
          );
        }}
        onSaveProfile={(profile) => {
          setSavedDirectProfile(profile);
        }}
        onOrderCreated={(newOrder) => {
          setOrders((prev) =>
            pruneExpired24HourOrders(
              [newOrder, ...prev.filter((o) => o.id !== newOrder.id)],
              Date.now(),
              deletedHistoryIds
            )
          );
          setActiveTrackingOrder(newOrder);
          if (newOrder.address) {
            setSelectedAddress(newOrder.address);
          }
        }}
        onAddToCart={(dish, qty) => {
          handleAddToCart(dish, qty);
        }}
        onClose={() =>
          setDirectOrderState((prev) => ({ ...prev, isOpen: false }))
        }
      />

      {/* DISH CUSTOMIZATION MODAL */}
      <DishCustomizationModal
        dish={customizingDish}
        isRestaurantOpen={isRestaurantOpen}
        closedNotice={restaurantStatus.bannerSubtext}
        onClose={() => setCustomizingDish(null)}
        onConfirmAdd={(dish, qty, custom) => handleAddToCart(dish, qty, custom)}
        onDirectOrder={(dish) => handleOpenDirectOrder(dish)}
      />

      <CartDrawer
        isOpen={cartDrawerOpen}
        activeTab={cartDrawerTab}
        onTabChange={(tab) => setCartDrawerTab(tab)}
        onClose={() => setCartDrawerOpen(false)}
        items={cartItems}
        orders={orders}
        settings={settings}
        selectedAddress={selectedAddress}
        fallbackLocation={savedDirectProfile}
        userEmail={user?.email}
        cookieAccepted={cookieAccepted}
        isRestaurantOpen={isRestaurantOpen}
        closedNotice={restaurantStatus.bannerSubtext}
        onOpenLocationModal={() => {
          setCartDrawerOpen(false);
          setLocationModalOpen(true);
        }}
        onOpenLogin={() => {
          setCartDrawerOpen(false);
          setAuthModalOpen(true);
        }}
        onAcceptCookies={() => void handleAcceptCookies()}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={() => setCartItems([])}
        onProceedToCheckout={() => {
          if (!isRestaurantOpen) {
            triggerToast(restaurantStatus.bannerSubtext);
            return;
          }
          setCartDrawerOpen(false);
          setCheckoutModalOpen(true);
        }}
        onReorderFromHistory={handleReorder}
        onAddOrderToCart={handleAddOrderToCart}
        onDeleteOrderFromHistory={(orderId) =>
          void handleDeleteOrderFromHistory(orderId)
        }
      />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        googleOAuthConfigured={googleOAuthConfigured}
        adminEmailHint={adminEmailHint}
        callbackUrl={callbackUrl}
        visitorId={visitorId}
        cookieAccepted={cookieAccepted}
        onAcceptCookies={() => void handleAcceptCookies()}
        onAuthSuccess={({
          user: authedUser,
          token,
          addresses,
          orders: userOrders,
        }) => {
          if (token) setAuthToken(token);
          applyUserScope(authedUser, userOrders, addresses, visitorId);
          triggerToast(
            `Signed in as ${authedUser.email} — Private store active!`
          );
        }}
      />

      {locationModalOpen && (
        <Suspense fallback={null}>
          <LocationAddressModal
            isOpen={locationModalOpen}
            onClose={() => setLocationModalOpen(false)}
            mapsApiKey={mapsApiKey}
            user={user}
            savedAddresses={savedAddresses}
            selectedAddress={selectedAddress}
            cartSubtotal={cartTotals.subtotal}
            deliveryDistanceConfig={settings.deliveryDistanceConfig}
            onSelectAddress={(addr) => {
              setSelectedAddress(addr);
              setSavedDirectProfile((prev) => ({
                ...prev,
                name: prev.name || addr.recipientName,
                addressText: addr.formattedAddress || addr.streetLocality,
                lat: addr.lat,
                lng: addr.lng,
              }));
              triggerToast('Delivery location saved');
            }}
            onAddressesUpdated={(list) => setSavedAddresses(list)}
            onRequestLogin={() => {
              setLocationModalOpen(false);
              setAuthModalOpen(true);
            }}
          />
        </Suspense>
      )}

      <CheckoutModal
        isOpen={checkoutModalOpen}
        onClose={() => setCheckoutModalOpen(false)}
        items={cartItems}
        settings={settings}
        mapsApiKey={mapsApiKey}
        user={user}
        authToken={authToken}
        visitorId={visitorId}
        selectedAddress={selectedAddress}
        savedAddresses={savedAddresses}
        defaultCustomerName={savedDirectProfile.name}
        defaultAddressText={savedDirectProfile.addressText}
        isRestaurantOpen={isRestaurantOpen}
        closedNotice={restaurantStatus.bannerSubtext}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenAddressModal={() => setLocationModalOpen(true)}
        onSelectAddress={(addr) => setSelectedAddress(addr)}
        onBackToCart={() => {
          setCheckoutModalOpen(false);
          setCartDrawerOpen(true);
        }}
        onSaveWhatsappNumber={(newNum) => {
          setSettings((prev) => ({ ...prev, whatsappNumber: newNum }));
          triggerToast(
            `WhatsApp Dispatch Number saved: ${formatDisplayWhatsAppNumber(
              newNum
            )}`
          );
        }}
        onOrderCreated={(newOrder) => {
          setOrders((prev) =>
            pruneExpired24HourOrders(
              [newOrder, ...prev.filter((o) => o.id !== newOrder.id)],
              Date.now(),
              deletedHistoryIds
            )
          );
          setActiveTrackingOrder(newOrder);
          setCartItems([]);
        }}
      />

      {/* COOKIE CONSENT & PRIVATE GMAIL SESSION BAR */}
      {!cookieAccepted && !cookieBannerDismissed && (
        <div
          data-testid="cookie-consent-banner"
          role="region"
          aria-label="Cookie and Private Gmail Login Consent"
          className="fixed bottom-20 md:bottom-4 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-md z-40 rounded-2xl bg-[#18110D]/95 backdrop-blur-md border border-[#F26522]/45 p-3.5 sm:p-4 shadow-2xl text-[#F9F4EF]"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#F26522]/20 border border-[#F26522]/40 flex items-center justify-center text-[#F26522] shrink-0 mt-0.5">
                <Cookie className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-extrabold text-white flex items-center gap-1.5">
                  <span>Private Gmail Store &amp; Cookie Memory</span>
                  <Lock className="w-3 h-3 text-emerald-400" />
                </p>
                <p className="text-[11px] text-[#C8B6A6] leading-snug">
                  Login with your <strong className="text-white">Gmail</strong> or{' '}
                  <strong className="text-white">Accept Cookies</strong> so Fusion remembers your visit and keeps your orders &amp; history 100% private to you alone.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCookieBannerDismissed(true)}
              aria-label="Dismiss cookie notice"
              className="w-6 h-6 rounded-full bg-[#241914] hover:bg-[#33241C] text-[#9E8878] flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              data-testid="accept-cookies-btn"
              onClick={() => void handleAcceptCookies()}
              className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-md"
            >
              <Cookie className="w-3.5 h-3.5" />
              <span>Accept Cookies</span>
            </button>
            {!user && (
              <button
                type="button"
                data-testid="cookie-bar-gmail-btn"
                onClick={() => setAuthModalOpen(true)}
                className="py-2 px-3 rounded-xl bg-[#241914] hover:bg-[#33241C] border border-[#4D362A] text-xs font-bold text-[#F9F4EF] shrink-0"
              >
                Gmail Login
              </button>
            )}
          </div>
        </div>
      )}

      {/* Policy / About / Contact Modal */}
      {policyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-lg rounded-3xl bg-[#18110D] border border-[#33241C] p-6 sm:p-7 text-[#F9F4EF] shadow-2xl space-y-4">
            <button
              type="button"
              onClick={() => setPolicyModal(null)}
              aria-label="Close info dialog"
              className="absolute top-5 right-5 w-9 h-9 rounded-full bg-[#241914] text-[#C8B6A6] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>

            {policyModal === 'about' && (
              <>
                <h2 className="text-2xl font-bold text-white">About Fusion</h2>
                <p className="text-xs sm:text-sm text-[#D6C5B5] leading-relaxed">
                  Fusion — <em>Good Food. Good Mood.</em> — brings authentic
                  North Indian, Mughlai, Hyderabadi Dum Biryani, and clay-oven
                  Tandoori delicacies straight from our kitchen to your table.
                  With our express ordering system, you can order fresh Indian
                  food in seconds.
                </p>
              </>
            )}

            {policyModal === 'contact' && (
              <>
                <h2 className="text-2xl font-bold text-white">
                  Contact Fusion Kitchen
                </h2>
                <div className="space-y-2 text-xs sm:text-sm text-[#D6C5B5]">
                  <p>
                    <strong>Kitchen Address:</strong> {settings.kitchenAddress}
                  </p>
                  <p>
                    <strong>Customer Care Phone:</strong> {settings.supportPhone}
                  </p>
                  <p>
                    <strong>Support Email:</strong> {settings.supportEmail}
                  </p>
                </div>
              </>
            )}

            {policyModal === 'privacy' && (
              <>
                <h2 className="text-2xl font-bold text-white">
                  Privacy Policy
                </h2>
                <p className="text-xs sm:text-sm text-[#D6C5B5] leading-relaxed">
                  Fusion respects your privacy. We never store Google passwords
                  or require unnecessary personal details. Your name and
                  delivery address are saved only with your consent for faster
                  future ordering. Location detection requires explicit browser
                  consent and uses Google Maps Platform services subject to the
                  Google Privacy Policy.
                </p>
              </>
            )}

            {policyModal === 'terms' && (
              <>
                <h2 className="text-2xl font-bold text-white">
                  Terms &amp; Conditions
                </h2>
                <p className="text-xs sm:text-sm text-[#D6C5B5] leading-relaxed">
                  Orders placed via WhatsApp are logged as Pending Confirmation
                  and become active once verified by Fusion Kitchen. Maps and
                  address autocomplete features are powered by Google Maps
                  Platform and governed by the Google Maps End User Additional
                  Terms of Service.
                </p>
              </>
            )}

            {policyModal === 'refund' && (
              <>
                <h2 className="text-2xl font-bold text-white">
                  Refund &amp; Cancellation Policy
                </h2>
                <p className="text-xs sm:text-sm text-[#D6C5B5] leading-relaxed">
                  Orders may be cancelled free of charge before the kitchen
                  transitions your order to &ldquo;Preparing Food&rdquo;. If an item is
                  unavailable or damaged in transit, contact us on WhatsApp with
                  your Order ID for an instant replacement or full refund.
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
