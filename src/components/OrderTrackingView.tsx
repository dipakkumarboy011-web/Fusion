import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  Bike,
  UtensilsCrossed,
  PackageCheck,
  ShieldAlert,
} from 'lucide-react';
import { OrderRecord } from '../types/fusion';
import { getStageIndex, ORDER_STAGES } from '../utils/ordering';
import { FoodImage } from './FoodImage.tsx';

interface OrderTrackingViewProps {
  activeOrder: OrderRecord | null;
  recentOrders: OrderRecord[];
  authToken?: string | null;
  visitorToken?: string | null;
  onSelectOrder: (order: OrderRecord) => void;
  onBackHome: () => void;
}

export const OrderTrackingView: React.FC<OrderTrackingViewProps> = ({
  activeOrder,
  recentOrders,
  authToken,
  visitorToken,
  onSelectOrder,
  onBackHome,
}) => {
  const [searchId, setSearchId] = useState(activeOrder?.id || '');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchLatestOrderStatus = async (idToFetch: string) => {
    if (!idToFetch.trim()) return;
    setRefreshing(true);
    setLookupError(null);
    try {
      const headers: Record<string, string> = {};
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      if (visitorToken) {
        headers['X-Visitor-Token'] = visitorToken;
      }
      const res = await fetch(
        `/api/orders/${encodeURIComponent(idToFetch.trim().replace(/^#/, ''))}`,
        {
          headers,
          credentials: 'same-origin',
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data.error || 'Order not found.');
      } else if (data.order) {
        onSelectOrder(data.order);
      }
    } catch {
      setLookupError('Unable to reach server for live status update.');
    } finally {
      setRefreshing(false);
    }
  };

  // Poll live backend status every 8 seconds when viewing an active order
  useEffect(() => {
    if (!activeOrder) return;
    setSearchId(activeOrder.id);
    const interval = setInterval(() => {
      void fetchLatestOrderStatus(activeOrder.id);
    }, 8000);
    return () => clearInterval(interval);
  }, [activeOrder?.id]);

  const currentStageIndex = activeOrder ? getStageIndex(activeOrder.stage) : -1;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header & Order Lookup */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to home"
            className="w-10 h-10 rounded-full bg-[#1C1410] border border-[#33241C] flex items-center justify-center text-[#F9F4EF] hover:border-[#F26522] transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">
              Track Your Order
            </h1>
            <p className="text-xs text-[#B5A090]">
              Connected to live Fusion Kitchen backend order-status updates
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchLatestOrderStatus(searchId);
          }}
          className="flex items-center gap-2"
        >
          <div className="relative">
            <Search className="w-4 h-4 text-[#9E8878] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchId}
              onChange={(e) => setSearchId(e.target.value)}
              placeholder="Enter Order ID (e.g. FSN-123456)"
              aria-label="Order ID lookup"
              className="pl-9 pr-3 py-2 rounded-xl bg-[#1C1410] border border-[#33241C] text-xs text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
            />
          </div>
          <button
            type="submit"
            disabled={refreshing}
            className="px-4 py-2 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>Track</span>
          </button>
        </form>
      </div>

      {lookupError && (
        <div className="p-4 rounded-2xl bg-red-950/50 border border-red-800/70 text-xs text-red-200">
          {lookupError}
        </div>
      )}

      {/* Recent Orders Quick Switcher */}
      {recentOrders.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <span className="text-xs text-[#9E8878] shrink-0">Your Orders:</span>
          {recentOrders.map((ord) => (
            <button
              key={ord.id}
              type="button"
              onClick={() => onSelectOrder(ord)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border whitespace-nowrap transition-colors ${
                activeOrder?.id === ord.id
                  ? 'bg-[#F26522] border-[#F26522] text-white'
                  : 'bg-[#1C1410] border-[#33241C] text-[#C8B6A6] hover:border-[#523A2E]'
              }`}
            >
              #{ord.id} · {ord.stage} (₹{ord.total})
            </button>
          ))}
        </div>
      )}

      {!activeOrder ? (
        <div className="rounded-3xl bg-[#18110D] border border-[#2E2019] p-10 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-[#241914] border border-[#38271E] flex items-center justify-center mx-auto">
            <Bike className="w-8 h-8 text-[#F26522]" />
          </div>
          <h2 className="text-xl font-bold text-white">
            No Active Order Selected
          </h2>
          <p className="text-sm text-[#B5A090] max-w-md mx-auto">
            Place a fresh order from our Featured Menu or enter your Order ID
            above to view real-time kitchen and delivery stages.
          </p>
          <button
            type="button"
            onClick={onBackHome}
            className="px-6 py-3 rounded-full bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-semibold transition-colors"
          >
            Explore Fusion Menu
          </button>
        </div>
      ) : (
        <div className="rounded-3xl bg-[#18110D] border border-[#33241C] overflow-hidden shadow-2xl">
          {/* Top Status Banner */}
          <div className="p-6 sm:p-8 bg-gradient-to-br from-[#251811] via-[#18110D] to-[#120C09] border-b border-[#2E2019]">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
              <div>
                <div className="flex items-center gap-2.5 text-xs text-[#C8B6A6]">
                  <span className="font-mono font-semibold text-[#F26522]">
                    Order #{activeOrder.id}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Placed{' '}
                    {new Date(activeOrder.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      activeOrder.confirmationStatus ===
                      'Confirmed by Restaurant'
                        ? 'text-emerald-400 font-semibold'
                        : activeOrder.confirmationStatus === 'Cancelled'
                        ? 'text-red-400 font-semibold'
                        : 'text-amber-300 font-semibold'
                    }
                  >
                    {activeOrder.confirmationStatus}
                  </span>
                </div>
                <h2 className="text-2xl font-bold text-white mt-1">
                  {activeOrder.stage === 'Order Placed' &&
                    'Order Placed — Awaiting Restaurant Confirmation'}
                  {activeOrder.stage === 'Order Accepted' &&
                    'Order Accepted by Fusion Kitchen!'}
                  {activeOrder.stage === 'Preparing Food' &&
                    'Our Chefs Are Freshly Preparing Your Meal'}
                  {activeOrder.stage === 'Ready for Pickup' &&
                    'Packed in Thermal Copper Handis — Ready for Valet'}
                  {activeOrder.stage === 'Out for Delivery' &&
                    'Your Order is on the Way!'}
                  {activeOrder.stage === 'Delivered' &&
                    'Order Delivered — Enjoy Your Meal!'}
                  {activeOrder.stage === 'Rejected' &&
                    'Order Cancelled / Rejected'}
                </h2>
              </div>

              <div className="text-right">
                <span className="text-xs text-[#A89382] block">
                  Estimated Arrival
                </span>
                <span className="text-lg font-bold text-[#F26522] inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-4 h-4" />
                  {activeOrder.stage === 'Delivered'
                    ? 'Delivered'
                    : `~${activeOrder.estimatedDeliveryMinutes} mins`}
                </span>
              </div>
            </div>

            {/* 6-Stage Horizontal / Responsive Timeline */}
            {activeOrder.stage === 'Rejected' ? (
              <div className="p-4 rounded-2xl bg-red-950/50 border border-red-800 text-xs text-red-200 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-red-400 shrink-0" />
                <span>
                  This order was marked as Rejected/Cancelled by the restaurant.
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 pt-2">
                {ORDER_STAGES.map((stage, idx) => {
                  const completed = idx <= currentStageIndex;
                  const isCurrent = idx === currentStageIndex;
                  return (
                    <div
                      key={stage}
                      className={`p-3 rounded-2xl border transition-all flex flex-col justify-between gap-2 ${
                        isCurrent
                          ? 'bg-[#F26522]/20 border-[#F26522] text-white shadow-lg shadow-[#F26522]/15'
                          : completed
                          ? 'bg-[#221712] border-[#F26522]/50 text-[#F9F4EF]'
                          : 'bg-[#140E0B] border-[#2A1D16] text-[#7D6859]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono font-bold tabular-nums">
                          0{idx + 1}
                        </span>
                        <CheckCircle2
                          className={`w-4 h-4 ${
                            completed ? 'text-[#F26522]' : 'text-[#473328]'
                          }`}
                        />
                      </div>
                      <span className="text-xs font-semibold leading-snug">
                        {stage}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Illustrated Delivery Visual Banner matching Reference */}
            <div className="mt-6 p-5 rounded-2xl bg-gradient-to-r from-[#1F140E] via-[#2B1B12] to-[#1F140E] border border-[#3B281E] flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-[#F26522]/20 border border-[#F26522]/40 flex items-center justify-center shrink-0">
                  {activeOrder.stage === 'Out for Delivery' ? (
                    <Bike className="w-7 h-7 text-[#F26522]" />
                  ) : activeOrder.stage === 'Delivered' ? (
                    <PackageCheck className="w-7 h-7 text-emerald-400" />
                  ) : (
                    <UtensilsCrossed className="w-7 h-7 text-[#F26522]" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-bold text-white">
                    {activeOrder.confirmationStatus ===
                    'Pending WhatsApp Confirmation'
                      ? 'Pending WhatsApp Confirmation from Restaurant'
                      : 'Confirmed by Fusion Kitchen · Live Tracking Active'}
                  </p>
                  <p className="text-xs text-[#C8B6A6] mt-0.5">
                    Delivering to: {activeOrder.address.formattedAddress}
                  </p>
                </div>
              </div>

              <a
                href={activeOrder.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-full bg-[#25D366] hover:bg-[#20BD5A] text-[#0D0907] font-bold text-xs flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5 fill-current" />
                <span>Open Order in WhatsApp</span>
              </a>
            </div>
          </div>

          {/* Order Details & Address Breakdown */}
          <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Ordered Dishes ({activeOrder.items.reduce((a, b) => a + b.quantity, 0)})
              </h3>
              <div className="divide-y divide-[#2C1E17] text-xs">
                {activeOrder.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FoodImage
                        src={item.image}
                        alt={item.dishName}
                        className="w-11 h-11 rounded-xl shrink-0 border border-[#38271E]"
                      />
                      <div className="min-w-0">
                        <span className="font-semibold text-white block truncate">
                          {item.dishName} × {item.quantity}
                        </span>
                        {item.customizationSummary && (
                          <p className="text-[11px] text-[#9E8878] truncate">
                            {item.customizationSummary}
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="font-semibold text-white tabular-nums shrink-0">
                      ₹{item.lineTotal}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-[#2C1E17] space-y-1 text-xs text-[#C8B6A6]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="tabular-nums">₹{activeOrder.subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery Charge</span>
                  <span className="tabular-nums">₹{activeOrder.deliveryFee}</span>
                </div>
                <div className="flex justify-between">
                  <span>GST &amp; Taxes</span>
                  <span className="tabular-nums">₹{activeOrder.tax}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-white pt-1.5 border-t border-[#2C1E17]">
                  <span>Total ({activeOrder.paymentMethod})</span>
                  <span className="text-[#F26522] tabular-nums">
                    ₹{activeOrder.total}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#211712] border border-[#33241C] space-y-1.5 text-xs">
                <span className="font-bold text-[#F26522] uppercase tracking-wider flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5" /> Delivery Destination
                </span>
                <p className="font-semibold text-white">
                  {activeOrder.customerName} · {activeOrder.customerPhone}
                </p>
                <p className="text-[#E6D5C3]">
                  [{activeOrder.address.label}] {activeOrder.address.formattedAddress}
                </p>
                {activeOrder.address.landmark && (
                  <p className="text-[#9E8878]">
                    Landmark: {activeOrder.address.landmark}
                  </p>
                )}
                {activeOrder.specialInstructions && (
                  <p className="text-amber-300/90 pt-1">
                    Instructions: &ldquo;{activeOrder.specialInstructions}&rdquo;
                  </p>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-[#211712] border border-[#33241C] space-y-2 text-xs">
                <span className="font-bold text-white uppercase tracking-wider block">
                  Live Status Audit Trail
                </span>
                <div className="space-y-2">
                  {activeOrder.statusHistory.map((entry, idx) => (
                    <div
                      key={idx}
                      className="flex items-start justify-between gap-2 text-[11px]"
                    >
                      <div>
                        <span className="font-semibold text-[#F26522]">
                          {entry.stage}
                        </span>
                        <span className="text-[#B5A090] block">
                          {entry.note}
                        </span>
                      </div>
                      <span className="text-[#8A7566] shrink-0 tabular-nums">
                        {new Date(entry.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
