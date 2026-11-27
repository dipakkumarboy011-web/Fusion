import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  ArrowRight,
  Sparkles,
  History,
  Clock,
  CheckCircle2,
  MapPin,
  RotateCcw,
  User,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import type {
  CartItem,
  FusionSettings,
  OrderRecord,
  SavedAddress,
} from '../types/fusion';
import {
  calculateCartTotals,
  formatCustomizationSummary,
  formatOrderAgeAndExpiry,
  pruneExpired24HourOrders,
} from '../utils/ordering';
import { FoodImage } from './FoodImage';
import { DeliveryEligibilityCard } from './DeliveryEligibilityCard';

export type CartDrawerTab = 'cart' | 'history';

interface CartDrawerProps {
  isOpen: boolean;
  activeTab?: CartDrawerTab;
  onTabChange?: (tab: CartDrawerTab) => void;
  onClose: () => void;
  items: CartItem[];
  orders?: OrderRecord[];
  settings: FusionSettings;
  selectedAddress?: SavedAddress | null;
  fallbackLocation?: { addressText?: string; lat?: number; lng?: number };
  userEmail?: string | null;
  cookieAccepted?: boolean;
  onOpenLogin?: () => void;
  onOpenLocationModal?: () => void;
  onAcceptCookies?: () => void;
  onUpdateQuantity: (cartItemId: string, delta: number) => void;
  onRemoveItem: (cartItemId: string) => void;
  onClearCart: () => void;
  onProceedToCheckout: () => void;
  onReorderFromHistory?: (order: OrderRecord) => void;
  onAddOrderToCart?: (order: OrderRecord) => void;
  onDeleteOrderFromHistory?: (orderId: string) => void;
  isRestaurantOpen?: boolean;
  closedNotice?: string;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  activeTab = 'cart',
  onTabChange,
  onClose,
  items,
  orders = [],
  settings,
  selectedAddress,
  fallbackLocation,
  userEmail,
  cookieAccepted = false,
  onOpenLogin,
  onOpenLocationModal,
  onAcceptCookies,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onProceedToCheckout,
  onReorderFromHistory,
  onAddOrderToCart,
  onDeleteOrderFromHistory,
  isRestaurantOpen = true,
  closedNotice,
}) => {
  const [internalTab, setInternalTab] = useState<CartDrawerTab>(activeTab);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmingDeleteOrderId, setConfirmingDeleteOrderId] = useState<
    string | null
  >(null);

  useEffect(() => {
    setInternalTab(activeTab);
    if (!isOpen) {
      setConfirmingDeleteOrderId(null);
    }
  }, [activeTab, isOpen]);

  // Refresh clock every 15 seconds while drawer is open so 24-hour auto-expiry is live
  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  const currentTab = onTabChange ? activeTab : internalTab;
  const handleSelectTab = (tab: CartDrawerTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  // Strictly keep only orders within the last 24 hours (older than 24h automatically excluded/deleted)
  const historyOrders24h = useMemo(
    () => pruneExpired24HourOrders(orders, nowMs),
    [orders, nowMs]
  );

  const historyTotalSpent = useMemo(
    () => historyOrders24h.reduce((sum, ord) => sum + (ord.total || 0), 0),
    [historyOrders24h]
  );

  if (!isOpen) return null;

  const totals = calculateCartTotals(
    items,
    settings.defaultDeliveryFee,
    settings.freeDeliveryThreshold,
    settings.taxRatePercent,
    0
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
    >
      <div className="relative w-full max-w-md bg-[#FAF6F2] text-[#1A120E] h-full flex flex-col shadow-2xl">
        {/* Top Header: "Your Cart" & "History" Side-by-Side */}
        <div className="px-4 sm:px-5 py-4 border-b border-[#E6DCD3] flex items-center justify-between gap-2 bg-white">
          <div className="flex items-center gap-1.5 bg-[#F3ECE4] p-1 rounded-2xl border border-[#E2D6C8] flex-1 min-w-0">
            {/* Tab 1: Your Cart */}
            <button
              type="button"
              data-testid="cart-drawer-cart-tab"
              onClick={() => handleSelectTab('cart')}
              className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                currentTab === 'cart'
                  ? 'bg-white text-[#18110D] shadow-sm border border-[#E6DCD3]'
                  : 'text-[#6E5A4C] hover:text-[#18110D]'
              }`}
            >
              <ShoppingBag
                className={`w-4 h-4 shrink-0 ${
                  currentTab === 'cart' ? 'text-[#F26522]' : 'text-[#7D6859]'
                }`}
              />
              <span id="cart-drawer-title">Your Cart</span>
              {totals.itemCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#F26522] text-white text-[10px] font-extrabold tabular-nums leading-none">
                  {totals.itemCount}
                </span>
              )}
            </button>

            {/* Tab 2: History (24h Order History beside Your Cart) */}
            <button
              type="button"
              data-testid="cart-drawer-history-tab"
              onClick={() => handleSelectTab('history')}
              className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap ${
                currentTab === 'history'
                  ? 'bg-white text-[#18110D] shadow-sm border border-[#E6DCD3]'
                  : 'text-[#6E5A4C] hover:text-[#18110D]'
              }`}
            >
              <History
                className={`w-4 h-4 shrink-0 ${
                  currentTab === 'history' ? 'text-[#F26522]' : 'text-[#7D6859]'
                }`}
              />
              <span>History</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums leading-none ${
                  historyOrders24h.length > 0
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#E2D6C8] text-[#6E5A4C]'
                }`}
              >
                {historyOrders24h.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {currentTab === 'cart' && items.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                className="text-xs text-[#8A7566] hover:text-red-600 px-2 py-1 rounded transition-colors font-semibold"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cart drawer"
              className="w-9 h-9 rounded-full hover:bg-[#F0E8E0] flex items-center justify-center text-[#18110D] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ==================== TAB 1: YOUR CART VIEW ==================== */}
        {currentTab === 'cart' ? (
          <>
            {/* Free Delivery Progress Notice */}
            {items.length > 0 && (
              <div className="px-6 py-2.5 bg-[#FFF3EB] border-b border-[#F7DEC9] text-xs text-[#8C3B14] flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
                {totals.amountToFreeDelivery > 0 ? (
                  <span>
                    Add{' '}
                    <strong className="font-bold tabular-nums">
                      ₹{totals.amountToFreeDelivery}
                    </strong>{' '}
                    more for <strong>FREE Delivery</strong>!
                  </span>
                ) : (
                  <span className="font-semibold text-emerald-700">
                    You unlocked FREE Delivery on this order!
                  </span>
                )}
              </div>
            )}

            {/* Cart Items List */}
            <div className="flex-1 overflow-y-auto px-6 py-4 divide-y divide-[#EAE0D7]">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-14">
                  <div className="w-16 h-16 rounded-full bg-[#F2E9E1] flex items-center justify-center mb-4">
                    <ShoppingBag className="w-8 h-8 text-[#F26522]" />
                  </div>
                  <h3 className="text-base font-bold text-[#18110D]">
                    Your cart is empty
                  </h3>
                  <p className="text-xs text-[#7D6859] mt-1 max-w-xs">
                    Add signature Butter Chicken, Butter Paneer, or Extra Cheese
                    Naan to begin your feast.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-5 py-2.5 rounded-full bg-[#F26522] text-white text-xs font-semibold hover:bg-[#E04F16] transition-colors"
                    >
                      Browse Featured Menu
                    </button>
                    {historyOrders24h.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSelectTab('history')}
                        className="px-4 py-2.5 rounded-full bg-[#EFE7DF] hover:bg-[#E5D9CD] text-[#18110D] text-xs font-bold inline-flex items-center gap-1.5 border border-[#DFD3C8] transition-colors"
                      >
                        <History className="w-3.5 h-3.5 text-[#F26522]" />
                        <span>View History ({historyOrders24h.length})</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                items.map((item) => {
                  const summary = formatCustomizationSummary(item.customization);
                  return (
                    <div
                      key={item.cartItemId}
                      className="py-4 flex items-center gap-4"
                    >
                      <FoodImage
                        src={item.dish.image}
                        alt={item.dish.name}
                        className="w-16 h-16 rounded-full shrink-0 border border-[#E6DCD3]"
                      />

                      <div className="flex-1 min-w-0">
                        <h3 className="text-sm font-bold text-[#18110D] truncate">
                          {item.dish.name}
                        </h3>
                        {summary && (
                          <p className="text-[11px] text-[#7D6859] line-clamp-1 mt-0.5">
                            {summary}
                          </p>
                        )}
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#18110D] tabular-nums">
                            ₹{item.unitPrice}
                          </span>

                          <div className="flex items-center gap-2">
                            <div className="flex items-center bg-[#EFE7DF] rounded-full px-1.5 py-0.5 border border-[#DFD3C8]">
                              <button
                                type="button"
                                aria-label={`Decrease quantity of ${item.dish.name}`}
                                onClick={() =>
                                  onUpdateQuantity(item.cartItemId, -1)
                                }
                                className="w-6 h-6 rounded-full flex items-center justify-center text-[#18110D] hover:bg-white transition-colors"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-6 text-center text-xs font-bold text-[#18110D] tabular-nums">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase quantity of ${item.dish.name}`}
                                onClick={() =>
                                  onUpdateQuantity(item.cartItemId, 1)
                                }
                                className="w-6 h-6 rounded-full flex items-center justify-center text-[#18110D] hover:bg-white transition-colors"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>

                            <button
                              type="button"
                              aria-label={`Remove ${item.dish.name} from cart`}
                              onClick={() => onRemoveItem(item.cartItemId)}
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-full transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Live Delivery Eligibility Card (Compact collapsible strip so cart orders stay visible on mobile) */}
            {items.length > 0 && (
              <div className="px-3 py-2 sm:px-4 sm:py-2.5 bg-[#F6EFE8] border-t border-[#E6DCD3]">
                <DeliveryEligibilityCard
                  subtotal={totals.subtotal}
                  lat={selectedAddress?.lat ?? fallbackLocation?.lat ?? null}
                  lng={selectedAddress?.lng ?? fallbackLocation?.lng ?? null}
                  addressText={
                    selectedAddress?.formattedAddress ||
                    selectedAddress?.streetLocality ||
                    fallbackLocation?.addressText ||
                    ''
                  }
                  config={settings.deliveryDistanceConfig}
                  compact
                  collapsible
                  theme="light"
                  onRequestGps={onOpenLocationModal}
                />
              </div>
            )}

            {/* Bill Summary & Proceed to Checkout */}
            {items.length > 0 && (
              <div className="p-6 bg-white border-t border-[#E6DCD3] space-y-4">
                <div className="space-y-1.5 text-xs text-[#5C493C]">
                  <div className="flex justify-between">
                    <span>Item Subtotal</span>
                    <span className="font-semibold text-[#18110D] tabular-nums">
                      ₹{totals.subtotal}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery Partner Fee</span>
                    <span className="font-semibold text-[#18110D] tabular-nums">
                      {totals.deliveryFee === 0 ? (
                        <span className="text-emerald-600">FREE</span>
                      ) : (
                        `₹${totals.deliveryFee}`
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>
                      Govt. Taxes &amp; Restaurant GST ({settings.taxRatePercent}
                      %)
                    </span>
                    <span className="font-semibold text-[#18110D] tabular-nums">
                      ₹{totals.tax}
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-[#EAE0D7] flex justify-between items-baseline text-base font-bold text-[#18110D]">
                    <span>Total Payable</span>
                    <span className="text-lg tabular-nums">₹{totals.total}</span>
                  </div>
                </div>

                {!isRestaurantOpen && (
                  <div
                    data-testid="cart-closed-notice"
                    className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-semibold leading-snug"
                  >
                    {closedNotice ||
                      'Online ordering is currently unavailable. Your cart items are safely saved until 10:00 AM IST.'}
                  </div>
                )}

                <button
                  type="button"
                  data-testid="cart-proceed-checkout-btn"
                  disabled={!isRestaurantOpen}
                  onClick={() => {
                    if (isRestaurantOpen) onProceedToCheckout();
                  }}
                  className={`w-full py-3.5 px-6 rounded-full font-semibold text-sm flex items-center justify-center gap-2 transition-all ${
                    isRestaurantOpen
                      ? 'bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-white shadow-lg shadow-[#F26522]/30'
                      : 'bg-[#E6DCD3] text-[#7D6859] cursor-not-allowed'
                  }`}
                >
                  <span>
                    {isRestaurantOpen
                      ? 'Proceed to Checkout'
                      : 'Online Ordering Closed (Opens 10:00 AM IST)'}
                  </span>
                  {isRestaurantOpen && <ArrowRight className="w-4 h-4" />}
                </button>
              </div>
            )}
          </>
        ) : (
          /* ==================== TAB 2: 24-HOUR ORDER HISTORY VIEW ==================== */
          <div
            data-testid="cart-history-section"
            className="flex-1 flex flex-col overflow-hidden"
          >
            {/* 24-Hour Auto-Delete & Per-Gmail / Cookie Isolation Info Banner */}
            <div className="px-5 py-3 bg-[#FFF5ED] border-b border-[#F5DCC6] space-y-2">
              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-[#F26522] shrink-0 mt-0.5" />
                <div className="text-xs text-[#6E3415] leading-relaxed">
                  <p className="font-bold text-[#18110D]">
                    Last 24 Hours Order History
                  </p>
                  <p className="text-[11px] text-[#7D5841]">
                    Jo bhi aap order karte hain wo sirf aapke private account
                    mein 24 ghante tak save rehta hai. 24 ghante poore hone par
                    history apne aap delete ho jati hai.
                  </p>
                </div>
              </div>

              {/* Per-Gmail / Cookie Privacy Status Strip */}
              <div className="pt-2 border-t border-[#F5DCC6]/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                {userEmail ? (
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800 bg-emerald-100/80 px-2.5 py-1 rounded-lg border border-emerald-300/70">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate max-w-[240px]">
                      Private Store: {userEmail}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#5C493C]">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
                    <span>
                      {cookieAccepted
                        ? 'Private Cookie Store Active (Only visible to you)'
                        : 'Private Session · Login with Gmail or Accept Cookies'}
                    </span>
                  </span>
                )}

                <div className="flex items-center gap-1.5">
                  {!cookieAccepted && onAcceptCookies && (
                    <button
                      type="button"
                      onClick={onAcceptCookies}
                      className="px-2.5 py-1 rounded-lg bg-[#18110D] text-white font-bold text-[10px] hover:bg-[#2E2018] transition-colors"
                    >
                      Accept Cookies
                    </button>
                  )}
                  {!userEmail && onOpenLogin && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenLogin();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#F26522] text-white font-bold text-[10px] hover:bg-[#E04F16] transition-colors"
                    >
                      Gmail Login
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 24-Hour Summary Bar when orders exist */}
            {historyOrders24h.length > 0 && (
              <div className="px-5 py-2.5 bg-white border-b border-[#EAE0D7] flex items-center justify-between text-xs">
                <span className="font-semibold text-[#5C493C]">
                  Orders in last 24h:{' '}
                  <strong className="text-[#18110D] font-extrabold tabular-nums">
                    {historyOrders24h.length}
                  </strong>
                </span>
                <span className="font-semibold text-[#5C493C]">
                  Total Ordered:{' '}
                  <strong className="text-[#F26522] font-extrabold tabular-nums">
                    ₹{historyTotalSpent}
                  </strong>
                </span>
              </div>
            )}

            {/* 24h Orders List */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {historyOrders24h.length === 0 ? (
                <div
                  data-testid="cart-history-empty"
                  className="h-full flex flex-col items-center justify-center text-center py-14"
                >
                  <div className="w-16 h-16 rounded-full bg-[#F2E9E1] flex items-center justify-center mb-4">
                    <History className="w-8 h-8 text-[#F26522]" />
                  </div>
                  <h3 className="text-base font-bold text-[#18110D]">
                    No Orders in Last 24 Hours
                  </h3>
                  <p className="text-xs text-[#7D6859] mt-1 max-w-xs leading-relaxed">
                    Aapne pichle 24 ghante mein abhi tak kuch order nahi kiya
                    hai. Kuch bhi order karne par wo sirf aapki History mein
                    save ho jayega.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSelectTab('cart')}
                    className="mt-5 px-5 py-2.5 rounded-full bg-[#F26522] text-white text-xs font-semibold hover:bg-[#E04F16] transition-colors"
                  >
                    Go to Your Cart
                  </button>
                </div>
              ) : (
                historyOrders24h.map((order) => {
                  const ageInfo = formatOrderAgeAndExpiry(
                    order.createdAt,
                    nowMs
                  );
                  const totalItemCount = (order.items || []).reduce(
                    (sum, item) => sum + item.quantity,
                    0
                  );
                  const isConfirmingDelete =
                    confirmingDeleteOrderId === order.id;

                  return (
                    <div
                      key={order.id}
                      data-testid="history-order-card"
                      className="rounded-2xl bg-white border border-[#E4D9CE] shadow-sm overflow-hidden"
                    >
                      {/* Card Header: Order ID, Status, 24h Auto-Delete Timer & Small Delete Icon */}
                      <div className="px-4 py-3 bg-[#F8F3ED] border-b border-[#EAE0D7] flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-extrabold text-[#18110D]">
                              #{order.id}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              Confirmed
                            </span>
                          </div>
                          <p className="text-[11px] text-[#7D6859] mt-0.5">
                            Ordered {ageInfo.orderedAgoLabel}
                            {ageInfo.timeFormatted
                              ? ` · ${ageInfo.timeFormatted}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200/80 text-[10px] font-bold text-amber-900 tabular-nums">
                            <Clock className="w-3 h-3 text-[#F26522]" />
                            <span>Auto-delete: {ageInfo.expiresInLabel}</span>
                          </div>

                          {/* Small Delete Button in History */}
                          {onDeleteOrderFromHistory && (
                            <button
                              type="button"
                              data-testid="history-delete-order-btn"
                              onClick={() =>
                                setConfirmingDeleteOrderId((prev) =>
                                  prev === order.id ? null : order.id
                                )
                              }
                              title="Delete from History"
                              aria-label={`Delete order ${order.id} from history`}
                              className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
                                isConfirmingDelete
                                  ? 'bg-red-600 border-red-600 text-white'
                                  : 'bg-white hover:bg-red-50 border-[#E2D5C8] text-[#8A7566] hover:text-red-600'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Confirm Deletion Prompt (Permanent Delete from History while Order stays active) */}
                      {isConfirmingDelete && onDeleteOrderFromHistory && (
                        <div
                          data-testid="history-confirm-delete-box"
                          className="px-4 py-3 bg-red-50 border-b border-red-200 space-y-2.5"
                        >
                          <div className="flex items-start gap-2 text-xs text-red-950">
                            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <p className="font-extrabold text-red-900">
                                Confirm Deletion (परमानेंट डिलीट करें?)
                              </p>
                              <p className="text-[11px] text-red-800 leading-snug">
                                कंफर्म करने पर यह आपकी History से परमानेंट डिलीट हो जाएगा, लेकिन आपका ऑर्डर चालू रहेगा।
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              data-testid="cancel-delete-history-btn"
                              onClick={() => setConfirmingDeleteOrderId(null)}
                              className="px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 border border-red-200 text-xs font-bold text-[#18110D] transition-colors"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              data-testid="confirm-delete-history-btn"
                              onClick={() => {
                                onDeleteOrderFromHistory(order.id);
                                setConfirmingDeleteOrderId(null);
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold shadow-sm transition-colors"
                            >
                              Confirm Delete
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Ordered Food Items */}
                      <div className="p-4 divide-y divide-[#F0E8E0]">
                        {(order.items || []).map((item, idx) => (
                          <div
                            key={`${order.id}_${item.dishId}_${idx}`}
                            className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <FoodImage
                                src={item.image}
                                alt={item.dishName}
                                className="w-12 h-12 rounded-xl shrink-0 border border-[#E6DCD3]"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`inline-flex items-center justify-center w-3 h-3 border shrink-0 ${
                                      item.isVeg
                                        ? 'border-emerald-600'
                                        : 'border-red-600'
                                    }`}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        item.isVeg
                                          ? 'bg-emerald-600'
                                          : 'bg-red-600'
                                      }`}
                                    />
                                  </span>
                                  <p className="text-xs sm:text-sm font-bold text-[#18110D] truncate">
                                    {item.dishName}
                                  </p>
                                </div>
                                <p className="text-[11px] text-[#7D6859] font-medium mt-0.5 tabular-nums">
                                  Qty: {item.quantity} × ₹{item.unitPrice}
                                </p>
                                {item.customizationSummary && (
                                  <p className="text-[10px] text-[#8C7565] truncate">
                                    {item.customizationSummary}
                                  </p>
                                )}
                              </div>
                            </div>

                            <span className="text-xs sm:text-sm font-extrabold text-[#18110D] tabular-nums shrink-0">
                              ₹
                              {item.lineTotal ||
                                item.unitPrice * item.quantity}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Delivery Recipient & Address + Total + Reorder Actions */}
                      <div className="px-4 py-3 bg-[#FCF9F6] border-t border-[#EAE0D7] space-y-2.5">
                        <div className="text-[11px] text-[#6E5A4C] space-y-1">
                          {order.customerName && (
                            <p className="flex items-center gap-1.5 truncate">
                              <User className="w-3 h-3 text-[#F26522] shrink-0" />
                              <span className="font-semibold text-[#18110D]">
                                {order.customerName}
                              </span>
                            </p>
                          )}
                          {(order.address?.formattedAddress ||
                            order.address?.streetLocality) && (
                            <p className="flex items-start gap-1.5 line-clamp-1">
                              <MapPin className="w-3 h-3 text-[#F26522] shrink-0 mt-0.5" />
                              <span className="truncate">
                                {order.address.formattedAddress ||
                                  order.address.streetLocality}
                              </span>
                            </p>
                          )}
                        </div>

                        <div className="pt-2 border-t border-[#EAE0D7] flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[11px] text-[#7D6859] block">
                              Total ({totalItemCount}{' '}
                              {totalItemCount === 1 ? 'item' : 'items'})
                            </span>
                            <span className="text-sm font-extrabold text-[#F26522] tabular-nums">
                              ₹{order.total}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {onAddOrderToCart && (
                              <button
                                type="button"
                                disabled={!isRestaurantOpen}
                                onClick={() => {
                                  if (!isRestaurantOpen) return;
                                  onAddOrderToCart(order);
                                  handleSelectTab('cart');
                                }}
                                className="px-3 py-1.5 rounded-xl bg-[#EFE7DF] hover:bg-[#E4D8CC] disabled:opacity-50 disabled:cursor-not-allowed text-[#18110D] text-xs font-bold border border-[#DFD3C8] transition-colors"
                              >
                                + Add to Cart
                              </button>
                            )}
                            {onReorderFromHistory && (
                              <button
                                type="button"
                                disabled={!isRestaurantOpen}
                                onClick={() => {
                                  if (!isRestaurantOpen) return;
                                  onClose();
                                  onReorderFromHistory(order);
                                }}
                                className="px-3.5 py-1.5 rounded-xl bg-[#F26522] hover:bg-[#E04F16] disabled:bg-[#DDD1C6] disabled:text-[#8A7566] disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1 shadow-sm transition-colors"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>
                                  {isRestaurantOpen ? 'Order Again' : 'Closed'}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

