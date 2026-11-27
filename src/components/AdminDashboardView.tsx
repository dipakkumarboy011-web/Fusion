// Source: Adapted from Google Maps Platform Code Assist (@vis.gl/react-google-maps AdvancedMarker & Pin patterns)
import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Package,
  Utensils,
  Settings,
  Users,
  Plus,
  Check,
  RefreshCw,
  ArrowLeft,
  MessageSquare,
  MapPin,
  Navigation,
  Lock,
  CreditCard,
} from 'lucide-react';
import type {
  AdminDeliveryOrigin,
  CategoryId,
  CustomerUser,
  Dish,
  FusionSettings,
  OrderRecord,
  OrderStage,
  PaymentVerificationStatus,
} from '../types/fusion.ts';
import { FOOD_CATEGORIES, IMG_BUTTER_CHICKEN } from '../data/initialData.ts';
import { ORDER_STAGES } from '../utils/ordering.ts';
import {
  MAX_GPS_DETECTION_SECONDS,
  detectDeliveryLocation,
} from '../utils/gpsLocation.ts';
import {
  DEFAULT_DELIVERY_DISTANCE_CONFIG,
  formatDistanceKm,
  formatDistanceMethodLabel,
} from '../utils/deliveryRules.ts';
import { FoodImage } from './FoodImage.tsx';
import { GoogleMapLocationPicker } from './GoogleMapLocationPicker.tsx';

const PAYMENT_VERIFICATION_STATUSES: PaymentVerificationStatus[] = [
  'Awaiting Payment Screenshot',
  'Payment Under Verification',
  'Payment Verified',
  'Payment Rejected',
];

interface AdminDashboardViewProps {
  user: CustomerUser | null;
  mapsApiKey?: string;
  onDishesUpdated: (dishes: Dish[]) => void;
  onSettingsUpdated: (settings: FusionSettings) => void;
  onOrdersUpdated: () => void;
  onBackHome: () => void;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  user,
  mapsApiKey = '',
  onDishesUpdated,
  onSettingsUpdated,
  onOrdersUpdated,
  onBackHome,
}) => {
  const [activeTab, setActiveTab] = useState<
    'orders' | 'menu' | 'settings' | 'customers'
  >('orders');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerUser[]>([]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [settings, setSettings] = useState<FusionSettings | null>(null);
  const [deliveryOrigin, setDeliveryOrigin] =
    useState<AdminDeliveryOrigin | null>(null);
  const [originPlusCodeInput, setOriginPlusCodeInput] = useState(
    'H85J+MF6, Kuchaikote, Bihar 841501, India'
  );
  const [originLatInput, setOriginLatInput] = useState('26.5591625');
  const [originLngInput, setOriginLngInput] = useState('84.3311406');
  const [originLabelInput, setOriginLabelInput] = useState(
    'Fusion Restaurant — H85J+MF6, Kuchaikote, Bihar 841501, India'
  );
  const [detectingOriginGps, setDetectingOriginGps] = useState(false);
  const [verifyingPlusCode, setVerifyingPlusCode] = useState(false);
  const [savingOrigin, setSavingOrigin] = useState(false);
  const [analytics, setAnalytics] = useState({
    totalOrders: 0,
    totalRevenue: 0,
    deliveredCount: 0,
    pendingCount: 0,
    averageOrderValue: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  // New Dish Form State
  const [newDishName, setNewDishName] = useState('');
  const [newDishPrice, setNewDishPrice] = useState('249');
  const [newDishCategory, setNewDishCategory] =
    useState<CategoryId>('indian-veg');
  const [newDishDesc, setNewDishDesc] = useState('');
  const [newDishImage, setNewDishImage] = useState(IMG_BUTTER_CHICKEN);
  const [newDishVeg, setNewDishVeg] = useState(true);

  const getAuthHeaders = (includeJson = false): Record<string, string> => {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('fusion_auth_token_v1')
        : null;
    const headers: Record<string, string> = {};
    if (includeJson) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  };

  const fetchAdminOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/overview', {
        headers: getAuthHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load admin overview.');
      }
      setOrders(data.orders || []);
      setCustomers(data.customers || []);
      setDishes(data.dishes || []);
      setSettings(data.settings);
      setAnalytics(data.analytics);
      if (data.deliveryOrigin) {
        setDeliveryOrigin(data.deliveryOrigin);
        setOriginPlusCodeInput(
          data.deliveryOrigin.plusCode ||
            'H85J+MF6, Kuchaikote, Bihar 841501, India'
        );
        setOriginLatInput(String(data.deliveryOrigin.lat));
        setOriginLngInput(String(data.deliveryOrigin.lng));
        setOriginLabelInput(data.deliveryOrigin.addressLabel || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin access error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') {
      void fetchAdminOverview();
    } else {
      setLoading(false);
    }
  }, [user]);

  const showToast = (msg: string) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(null), 3000);
  };

  if (!user || user.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-red-950/60 border border-red-800 flex items-center justify-center mx-auto text-red-400">
          <ShieldCheck className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-white">
          Administrator Access Required
        </h1>
        <p className="text-sm text-[#B5A090]">
          Normal customer accounts cannot access the Fusion Kitchen Admin
          Dashboard. Please sign in with the authorized administrator account.
        </p>
        <button
          type="button"
          onClick={onBackHome}
          className="px-6 py-2.5 rounded-full bg-[#F26522] text-white text-xs font-semibold"
        >
          Return to Homepage
        </button>
      </div>
    );
  }

  const handleUpdateOrderStage = async (orderId: string, stage: OrderStage) => {
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ stage }),
      });
      if (res.ok) {
        await fetchAdminOverview();
        onOrdersUpdated();
        showToast(`Order #${orderId} updated to ${stage}`);
      }
    } catch {
      // ignore
    }
  };

  const handleUpdatePaymentVerification = async (
    orderId: string,
    paymentVerificationStatus: PaymentVerificationStatus
  ) => {
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ paymentVerificationStatus }),
      });
      if (res.ok) {
        await fetchAdminOverview();
        onOrdersUpdated();
        showToast(
          `Order #${orderId} payment status: ${paymentVerificationStatus}`
        );
      }
    } catch {
      // ignore
    }
  };

  const handleDetectOriginGps = async () => {
    setDetectingOriginGps(true);
    setError(null);
    const result = await detectDeliveryLocation();
    setDetectingOriginGps(false);
    if (result.ok) {
      setOriginLatInput(String(Number(result.lat.toFixed(6))));
      setOriginLngInput(String(Number(result.lng.toFixed(6))));
      setOriginLabelInput(result.formattedAddress);
      showToast('Kitchen GPS detected. Click "Save Restaurant Location" to apply.');
    } else {
      setError(
        result.errorMessage ||
          'Could not detect GPS. Search on Google Maps, paste your Google Maps link, or drag the pin below.'
      );
    }
  };

  const handleVerifyAndSavePlusCode = async () => {
    const cleanCode = originPlusCodeInput.trim();
    if (!cleanCode) {
      setError('Please enter a valid Plus Code or address to verify.');
      return;
    }
    setVerifyingPlusCode(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/delivery-origin', {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          plusCode: cleanCode,
          resolvePlusCode: true,
          addressLabel: originLabelInput.trim() || `Fusion Restaurant — ${cleanCode}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not verify Plus Code.');
      }
      setDeliveryOrigin(data.deliveryOrigin);
      setOriginLatInput(String(data.deliveryOrigin.lat));
      setOriginLngInput(String(data.deliveryOrigin.lng));
      setOriginLabelInput(data.deliveryOrigin.addressLabel || '');
      showToast(
        `Verified via Google Geocoding: ${data.deliveryOrigin.lat.toFixed(
          6
        )}, ${data.deliveryOrigin.lng.toFixed(6)}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setVerifyingPlusCode(false);
    }
  };

  const handleSaveDeliveryOrigin = async (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(originLatInput);
    const lng = Number(originLngInput);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setError('Please enter valid latitude and longitude coordinates.');
      return;
    }
    setSavingOrigin(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/delivery-origin', {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          plusCode: originPlusCodeInput.trim() || undefined,
          lat,
          lng,
          addressLabel: originLabelInput.trim() || 'Fusion Restaurant Kitchen',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save restaurant location.');
      }
      setDeliveryOrigin(data.deliveryOrigin);
      showToast(
        'Private restaurant delivery starting location updated! All customer distance checks now use this location.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingOrigin(false);
    }
  };

  const handleAddDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDishName.trim()) return;
    try {
      const res = await fetch('/api/admin/dishes', {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          name: newDishName,
          price: Number(newDishPrice),
          categoryId: newDishCategory,
          description: newDishDesc,
          image: newDishImage,
          isVeg: newDishVeg,
          featured: true,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setDishes(data.dishes);
        onDishesUpdated(data.dishes);
        setNewDishName('');
        setNewDishDesc('');
        showToast(`Added "${data.dish.name}" to live menu!`);
      }
    } catch {
      // ignore
    }
  };

  const handleToggleDishAvailability = async (dish: Dish) => {
    try {
      const res = await fetch(`/api/admin/dishes/${dish.id}`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ available: !dish.available }),
      });
      if (res.ok) {
        const data = await res.json();
        setDishes(data.dishes);
        onDishesUpdated(data.dishes);
        showToast(
          `${dish.name} is now ${!dish.available ? 'Enabled' : 'Disabled'}`
        );
      }
    } catch {
      // ignore
    }
  };

  const handleUpdateDishPrice = async (dish: Dish, newPrice: number) => {
    if (isNaN(newPrice) || newPrice <= 0) return;
    try {
      const res = await fetch(`/api/admin/dishes/${dish.id}`, {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ price: newPrice }),
      });
      if (res.ok) {
        const data = await res.json();
        setDishes(data.dishes);
        onDishesUpdated(data.dishes);
        showToast(`Updated ${dish.name} price to ₹${newPrice}`);
      }
    } catch {
      // ignore
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: getAuthHeaders(true),
        body: JSON.stringify(settings),
      });
      if (res.ok) {
        const data = await res.json();
        setSettings(data.settings);
        onSettingsUpdated(data.settings);
        showToast('Saved Fusion WhatsApp & Delivery configuration!');
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to storefront"
            className="w-10 h-10 rounded-full bg-[#1C1410] border border-[#33241C] flex items-center justify-center text-[#F9F4EF] hover:border-[#F26522] transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2 text-xs text-[#F26522] font-semibold uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>Role-Based Admin Console ({user.email})</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">
              Fusion Kitchen &amp; Order Management
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchAdminOverview()}
          className="px-4 py-2 rounded-xl bg-[#241914] hover:bg-[#33241C] border border-[#3B2A21] text-xs font-semibold text-white flex items-center gap-2"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Live Data</span>
        </button>
      </div>

      {saveToast && (
        <div className="p-3.5 rounded-2xl bg-emerald-950/80 border border-emerald-700 text-xs text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{saveToast}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-red-950/60 border border-red-800 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Sales Analytics KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-[#18110D] border border-[#33241C]">
          <span className="text-xs text-[#A89382]">Total Orders</span>
          <p className="text-2xl font-bold text-white mt-1 tabular-nums">
            {analytics.totalOrders}
          </p>
        </div>
        <div className="p-5 rounded-2xl bg-[#18110D] border border-[#33241C]">
          <span className="text-xs text-[#A89382]">Gross Order Value</span>
          <p className="text-2xl font-bold text-[#F26522] mt-1 tabular-nums">
            ₹{analytics.totalRevenue}
          </p>
        </div>
        <div className="p-5 rounded-2xl bg-[#18110D] border border-[#33241C]">
          <span className="text-xs text-[#A89382]">Pending Kitchen Action</span>
          <p className="text-2xl font-bold text-amber-400 mt-1 tabular-nums">
            {analytics.pendingCount}
          </p>
        </div>
        <div className="p-5 rounded-2xl bg-[#18110D] border border-[#33241C]">
          <span className="text-xs text-[#A89382]">Avg. Order Basket</span>
          <p className="text-2xl font-bold text-emerald-400 mt-1 tabular-nums">
            ₹{analytics.averageOrderValue}
          </p>
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-[#2C1E17] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            activeTab === 'orders'
              ? 'bg-[#F26522] text-white'
              : 'bg-[#18110D] text-[#C8B6A6] hover:bg-[#241914]'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Incoming Orders ({orders.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('menu')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            activeTab === 'menu'
              ? 'bg-[#F26522] text-white'
              : 'bg-[#18110D] text-[#C8B6A6] hover:bg-[#241914]'
          }`}
        >
          <Utensils className="w-4 h-4" />
          <span>Menu &amp; Dish Manager ({dishes.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            activeTab === 'settings'
              ? 'bg-[#F26522] text-white'
              : 'bg-[#18110D] text-[#C8B6A6] hover:bg-[#241914]'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span>WhatsApp &amp; Delivery Settings</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors ${
            activeTab === 'customers'
              ? 'bg-[#F26522] text-white'
              : 'bg-[#18110D] text-[#C8B6A6] hover:bg-[#241914]'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Customer Accounts ({customers.length})</span>
        </button>
      </div>

      {/* TAB 1: ORDERS QUEUE */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="p-12 rounded-3xl bg-[#18110D] border border-[#33241C] text-center text-sm text-[#9E8878]">
              No customer orders received yet. When a customer places an order,
              it appears here immediately for acceptance and status tracking.
            </div>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="p-5 rounded-3xl bg-[#18110D] border border-[#33241C] space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5 text-xs">
                      <span className="font-mono font-bold text-[#F26522] text-sm">
                        #{order.id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-white">
                        {order.customerName} ({order.customerPhone})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#9E8878]">
                        {order.confirmationStatus}
                      </span>
                    </div>
                    <p className="text-xs text-[#E6D5C3] mt-1">
                      Deliver to: [{order.address.label}]{' '}
                      {order.address.formattedAddress}
                    </p>

                    {/* Customer GPS Coordinates, Road Distance, and Eligibility Summary */}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                      {Number.isFinite(order.address.lat) &&
                        Number.isFinite(order.address.lng) &&
                        !(order.address.lat === 0 && order.address.lng === 0) && (
                          <a
                            href={`https://maps.google.com/?q=${order.address.lat.toFixed(
                              6
                            )},${order.address.lng.toFixed(6)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#221813] border border-[#38271E] font-mono text-[#D6C5B5] hover:border-[#F26522] hover:text-white transition-colors"
                          >
                            <MapPin className="w-3 h-3 text-[#F26522]" />
                            <span>
                              GPS: {order.address.lat.toFixed(5)},{' '}
                              {order.address.lng.toFixed(5)}
                            </span>
                          </a>
                        )}

                      {typeof order.deliveryDistanceKm === 'number' && (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-950/60 border border-emerald-700/50 text-emerald-300 font-semibold tabular-nums">
                          Road Distance: {formatDistanceKm(order.deliveryDistanceKm)}
                          {order.distanceSource
                            ? ` (${formatDistanceMethodLabel(order.distanceSource)})`
                            : ''}
                        </span>
                      )}

                      <span className="px-2 py-0.5 rounded-lg bg-emerald-900/40 border border-emerald-600/40 text-emerald-200 font-semibold">
                        Eligibility:{' '}
                        {order.deliveryEligibilityStatus || 'Eligible'}
                        {typeof order.eligibleDistanceKm === 'number'
                          ? ` (Max ${order.eligibleDistanceKm} KM)`
                          : ''}
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-lg font-bold text-[#F26522] tabular-nums">
                      ₹{order.total}
                    </span>
                    <span className="block text-[11px] text-[#B5A090] tabular-nums">
                      Subtotal: ₹{order.subtotal}
                    </span>
                    <span className="block text-[11px] text-[#9E8878]">
                      {order.paymentMethod}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#211712] border border-[#2E2019] text-xs space-y-1">
                  {order.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between">
                      <span className="text-white font-medium">
                        {item.dishName} × {item.quantity}{' '}
                        {item.customizationSummary && (
                          <span className="text-[#9E8878]">
                            ({item.customizationSummary})
                          </span>
                        )}
                      </span>
                      <span className="text-[#E6D5C3] tabular-nums">
                        ₹{item.lineTotal}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Admin Online Payment (UPI) Verification Panel */}
                {(order.paymentMethod === 'Online Payment (UPI)' ||
                  order.paymentMethod === 'UPI Instant Pay') && (
                  <div
                    data-testid={`admin-payment-verification-${order.id}`}
                    className="p-3.5 rounded-2xl bg-[#16100C] border border-[#3B2A1F] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white inline-flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-[#F26522]" />
                        <span>UPI Payment Verification</span>
                      </span>
                      <span
                        className={`text-[11px] font-bold ${
                          order.paymentVerificationStatus === 'Payment Verified'
                            ? 'text-emerald-400'
                            : order.paymentVerificationStatus ===
                              'Payment Rejected'
                            ? 'text-red-400'
                            : 'text-amber-300'
                        }`}
                      >
                        Current:{' '}
                        {order.paymentVerificationStatus ||
                          'Awaiting Payment Screenshot'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PAYMENT_VERIFICATION_STATUSES.map((pStatus) => {
                        const isActive =
                          (order.paymentVerificationStatus ||
                            'Awaiting Payment Screenshot') === pStatus;
                        return (
                          <button
                            key={pStatus}
                            type="button"
                            onClick={() =>
                              void handleUpdatePaymentVerification(
                                order.id,
                                pStatus
                              )
                            }
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                              isActive
                                ? pStatus === 'Payment Verified'
                                  ? 'bg-emerald-600 border-emerald-500 text-white'
                                  : pStatus === 'Payment Rejected'
                                  ? 'bg-red-600 border-red-500 text-white'
                                  : 'bg-amber-600 border-amber-500 text-white'
                                : 'bg-[#221813] border-[#38271E] text-[#C8B6A6] hover:border-[#F26522]'
                            }`}
                          >
                            {pStatus}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Stage Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ORDER_STAGES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => void handleUpdateOrderStage(order.id, st)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                          order.stage === st
                            ? 'bg-[#F26522] border-[#F26522] text-white'
                            : 'bg-[#221813] border-[#38271E] text-[#C8B6A6] hover:border-[#F26522]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        void handleUpdateOrderStage(order.id, 'Rejected')
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        order.stage === 'Rejected'
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-[#221813] border-red-900/50 text-red-400 hover:bg-red-950/50'
                      }`}
                    >
                      Reject Order
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: MENU & DISH MANAGER */}
      {activeTab === 'menu' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleAddDish}
            className="p-6 rounded-3xl bg-[#18110D] border border-[#33241C] space-y-4 h-fit"
          >
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#F26522]" />
              <span>Add New Fusion Dish</span>
            </h3>

            <div>
              <label className="block text-xs text-[#C8B6A6] mb-1">
                Dish Name *
              </label>
              <input
                type="text"
                required
                value={newDishName}
                onChange={(e) => setNewDishName(e.target.value)}
                placeholder="e.g. Kashmiri Mutton Rogan Josh"
                className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#C8B6A6] mb-1">
                  Price (₹) *
                </label>
                <input
                  type="number"
                  required
                  value={newDishPrice}
                  onChange={(e) => setNewDishPrice(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs text-white tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs text-[#C8B6A6] mb-1">
                  Dietary Type
                </label>
                <select
                  value={newDishVeg ? 'veg' : 'nonveg'}
                  onChange={(e) => setNewDishVeg(e.target.value === 'veg')}
                  className="w-full px-3 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs text-white"
                >
                  <option value="veg">Pure Veg</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#C8B6A6] mb-1">
                Category
              </label>
              <select
                value={newDishCategory}
                onChange={(e) =>
                  setNewDishCategory(e.target.value as CategoryId)
                }
                className="w-full px-3 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs text-white"
              >
                {FOOD_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#C8B6A6] mb-1">
                Food Photo URL
              </label>
              <input
                type="text"
                value={newDishImage}
                onChange={(e) => setNewDishImage(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#C8B6A6] mb-1">
                Short Description
              </label>
              <textarea
                rows={3}
                value={newDishDesc}
                onChange={(e) => setNewDishDesc(e.target.value)}
                placeholder="Describe spices, preparation, and accompaniments..."
                className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs text-white"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-semibold"
            >
              Publish Dish to Live Menu
            </button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            {dishes.map((dish) => (
              <div
                key={dish.id}
                className="p-4 rounded-2xl bg-[#18110D] border border-[#33241C] flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5">
                  <FoodImage
                    src={dish.image}
                    alt={dish.name}
                    className="w-14 h-14 rounded-xl shrink-0"
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-bold text-white">
                        {dish.name}
                      </h4>
                      <span className="text-[11px] text-[#9E8878]">
                        ({dish.restaurantName})
                      </span>
                    </div>
                    <p className="text-xs text-[#A89382] line-clamp-1 max-w-md">
                      {dish.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-[#9E8878]">₹</span>
                    <input
                      type="number"
                      defaultValue={dish.price}
                      aria-label={`Price for ${dish.name}`}
                      onBlur={(e) =>
                        void handleUpdateDishPrice(
                          dish,
                          Number(e.target.value)
                        )
                      }
                      className="w-20 px-2.5 py-1.5 rounded-lg bg-[#221813] border border-[#38271E] text-xs font-bold text-white tabular-nums"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleToggleDishAvailability(dish)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      dish.available
                        ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300'
                        : 'bg-neutral-900 border-neutral-700 text-neutral-400'
                    }`}
                  >
                    {dish.available ? 'In Stock' : 'Disabled'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: WHATSAPP & DELIVERY SETTINGS */}
      {activeTab === 'settings' && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* PRIVATE RESTAURANT DELIVERY STARTING LOCATION */}
          <form
            onSubmit={handleSaveDeliveryOrigin}
            data-testid="admin-delivery-origin-form"
            className="p-6 rounded-3xl bg-[#18110D] border border-[#33241C] space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-base font-bold text-white">
                  <MapPin className="w-5 h-5 text-[#F26522]" />
                  <span>Restaurant Delivery Starting Location</span>
                </div>
                <p className="text-[11px] text-emerald-300 mt-1 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Private &amp; secure — used only on the server for road
                    distance calculations. Never visible to customers.
                  </span>
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#131C16] border border-emerald-700/45 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-emerald-300">
                  Official Fixed Restaurant Origin
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  Verified Active
                </span>
              </div>
              <p className="text-white font-semibold">
                {deliveryOrigin?.plusCode ||
                  'H85J+MF6, Kuchaikote, Bihar 841501, India'}
              </p>
              <p className="text-[11px] font-mono text-[#B5A090] tabular-nums">
                Verified Coordinates:{' '}
                {(deliveryOrigin?.lat ?? 26.5591625).toFixed(6)},{' '}
                {(deliveryOrigin?.lng ?? 84.3311406).toFixed(6)}
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-origin-pluscode"
                className="block text-xs text-[#C8B6A6]"
              >
                Fixed Plus Code / Address (Admin Only)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="admin-origin-pluscode"
                  type="text"
                  value={originPlusCodeInput}
                  onChange={(e) => setOriginPlusCodeInput(e.target.value)}
                  placeholder="H85J+MF6, Kuchaikote, Bihar 841501, India"
                  className="flex-1 px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleVerifyAndSavePlusCode()}
                  disabled={verifyingPlusCode}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold shrink-0"
                >
                  {verifyingPlusCode ? 'Verifying...' : 'Verify Plus Code'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleDetectOriginGps()}
              disabled={detectingOriginGps}
              className="w-full py-2.5 px-4 rounded-xl bg-[#241914] hover:bg-[#33241C] border border-emerald-600/40 disabled:opacity-75 text-emerald-200 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Navigation
                className={`w-3.5 h-3.5 ${
                  detectingOriginGps ? 'animate-spin' : ''
                }`}
              />
              <span>
                {detectingOriginGps
                  ? `Detecting Kitchen GPS (up to ${MAX_GPS_DETECTION_SECONDS}s)...`
                  : 'Or Detect Starting Location via Current GPS'}
              </span>
            </button>

            {/* Google Maps Place Search + Share Link + Interactive Pin Picker */}
            <GoogleMapLocationPicker
              mapsApiKey={mapsApiKey || ''}
              lat={
                Number.isFinite(Number(originLatInput))
                  ? Number(originLatInput)
                  : undefined
              }
              lng={
                Number.isFinite(Number(originLngInput))
                  ? Number(originLngInput)
                  : undefined
              }
              title="Pin Restaurant on Google Maps (Admin Private Map)"
              heightClass="h-56"
              showDistanceInfo={false}
              onLocationPicked={(loc) => {
                setOriginLatInput(loc.lat.toFixed(6));
                setOriginLngInput(loc.lng.toFixed(6));
                if (loc.formattedAddress) {
                  setOriginLabelInput(loc.formattedAddress);
                }
                showToast(
                  'Pin updated on Google Maps! Tap "Save Restaurant Location" below to apply.'
                );
              }}
            />

            <div>
              <label
                htmlFor="admin-origin-label"
                className="block text-xs text-[#C8B6A6] mb-1"
              >
                Internal Kitchen Location Label (Admin Only)
              </label>
              <input
                id="admin-origin-label"
                type="text"
                value={originLabelInput}
                onChange={(e) => setOriginLabelInput(e.target.value)}
                placeholder="Fusion Restaurant — H85J+MF6, Kuchaikote, Bihar 841501, India"
                className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="admin-origin-lat"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  Verified Latitude
                </label>
                <input
                  id="admin-origin-lat"
                  type="number"
                  step="any"
                  required
                  value={originLatInput}
                  onChange={(e) => setOriginLatInput(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs font-mono text-white tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="admin-origin-lng"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  Verified Longitude
                </label>
                <input
                  id="admin-origin-lng"
                  type="number"
                  step="any"
                  required
                  value={originLngInput}
                  onChange={(e) => setOriginLngInput(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-xs font-mono text-white tabular-nums"
                />
              </div>
            </div>

            {deliveryOrigin && (
              <p className="text-[11px] text-[#9E8878]">
                Active saved origin: {deliveryOrigin.lat.toFixed(6)},{' '}
                {deliveryOrigin.lng.toFixed(6)} · Last updated{' '}
                {new Date(deliveryOrigin.updatedAt).toLocaleString()}
              </p>
            )}

            <button
              type="submit"
              disabled={savingOrigin}
              className="w-full py-3 rounded-xl bg-[#F26522] hover:bg-[#E04F16] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
            >
              {savingOrigin
                ? 'Saving Restaurant Location...'
                : 'Save Restaurant Location'}
            </button>
          </form>

          {/* WHATSAPP & CHECKOUT CONFIGURATION */}
          <form
            onSubmit={handleSaveSettings}
            className="p-6 rounded-3xl bg-[#18110D] border border-[#33241C] space-y-4"
          >
            <div className="flex items-center gap-2 text-base font-bold text-white">
              <MessageSquare className="w-5 h-5 text-[#25D366]" />
              <span>Centralized WhatsApp &amp; Checkout Configuration</span>
            </div>

            <div>
              <label
                htmlFor="admin-whatsapp-number"
                className="block text-xs font-semibold text-[#E6D5C3] mb-1"
              >
                FUSION_WHATSAPP_NUMBER (Private WhatsApp Business Number with
                Country Code)
              </label>
              <input
                id="admin-whatsapp-number"
                type="text"
                value={settings.whatsappNumber}
                onChange={(e) =>
                  setSettings({ ...settings, whatsappNumber: e.target.value })
                }
                placeholder="e.g. 919876543210"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white font-mono"
              />
              <p className="text-[11px] text-[#9E8878] mt-1">
                All &ldquo;Place Order on WhatsApp&rdquo; and UPI screenshot
                verification buttons automatically route to this number.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#C8B6A6] mb-1">
                  Default Delivery Fee (₹)
                </label>
                <input
                  type="number"
                  value={settings.defaultDeliveryFee}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultDeliveryFee: Number(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs text-[#C8B6A6] mb-1">
                  Free Delivery Above (₹)
                </label>
                <input
                  type="number"
                  value={settings.freeDeliveryThreshold}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      freeDeliveryThreshold: Number(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs text-[#C8B6A6] mb-1">
                  GST / Tax Rate (%)
                </label>
                <input
                  type="number"
                  value={settings.taxRatePercent}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      taxRatePercent: Number(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#C8B6A6] mb-1">
                Merchant UPI ID
              </label>
              <input
                type="text"
                value={settings.upiId}
                onChange={(e) =>
                  setSettings({ ...settings, upiId: e.target.value })
                }
                className="w-full px-3.5 py-2 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white"
              />
            </div>

            {/* Delivery Distance & Minimum Cart Tiers Configuration */}
            <div className="pt-3 border-t border-[#2E2019] space-y-3">
              <div>
                <p className="text-xs font-bold text-[#F26522] uppercase tracking-wider">
                  Delivery Distance Rules Configuration
                </p>
                <p className="text-[11px] text-[#9E8878] mt-0.5">
                  Configure minimum cart subtotal (excluding fees/taxes) required for each delivery KM range.
                </p>
              </div>
              {(() => {
                const cfg =
                  settings.deliveryDistanceConfig ||
                  DEFAULT_DELIVERY_DISTANCE_CONFIG;
                const updateRule = (
                  key: keyof typeof DEFAULT_DELIVERY_DISTANCE_CONFIG,
                  val: number
                ) => {
                  setSettings({
                    ...settings,
                    deliveryDistanceConfig: {
                      ...cfg,
                      [key]: Math.max(1, val || 0),
                    },
                  });
                };
                return (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    <div>
                      <label className="block text-[11px] text-[#C8B6A6] mb-1">
                        1 KM Min (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={cfg.minOrderAmount}
                        onChange={(e) =>
                          updateRule('minOrderAmount', Number(e.target.value))
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-[#221813] border border-[#38271E] text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#C8B6A6] mb-1">
                        2 KM Min (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={cfg.tier2Amount}
                        onChange={(e) =>
                          updateRule('tier2Amount', Number(e.target.value))
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-[#221813] border border-[#38271E] text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#C8B6A6] mb-1">
                        3 KM Min (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={cfg.tier3Amount}
                        onChange={(e) =>
                          updateRule('tier3Amount', Number(e.target.value))
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-[#221813] border border-[#38271E] text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#C8B6A6] mb-1">
                        4 KM Min (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={cfg.tier4Amount}
                        onChange={(e) =>
                          updateRule('tier4Amount', Number(e.target.value))
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-[#221813] border border-[#38271E] text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#C8B6A6] mb-1">
                        5 KM Min (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={cfg.tier5Amount}
                        onChange={(e) =>
                          updateRule('tier5Amount', Number(e.target.value))
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-[#221813] border border-[#38271E] text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#C8B6A6] mb-1">
                        +1 KM Step (₹)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={cfg.extraKmStepAmount}
                        onChange={(e) =>
                          updateRule(
                            'extraKmStepAmount',
                            Number(e.target.value)
                          )
                        }
                        className="w-full px-3 py-1.5 rounded-xl bg-[#221813] border border-[#38271E] text-white tabular-nums"
                      />
                    </div>
                  </div>
                );
              })()}
            </div>

            <button
              type="submit"
              className="px-6 py-3 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-semibold"
            >
              Save Configuration
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: CUSTOMERS */}
      {activeTab === 'customers' && (
        <div className="rounded-3xl bg-[#18110D] border border-[#33241C] overflow-hidden">
          <div className="divide-y divide-[#2C1E17]">
            {customers.map((c) => {
              const custOrders = orders.filter((o) => o.userId === c.id);
              return (
                <div
                  key={c.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div>
                    <p className="text-sm font-bold text-white">
                      {c.name}{' '}
                      <span className="text-xs font-normal text-[#B5A090]">
                        ({c.email})
                      </span>
                    </p>
                    <p className="text-[#9E8878] mt-0.5">
                      Phone: {c.phone || 'Not provided'} · Role: {c.role}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="font-semibold text-[#F26522]">
                      {custOrders.length} orders placed
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
