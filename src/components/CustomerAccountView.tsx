import React, { useState } from 'react';
import {
  User,
  MapPin,
  Heart,
  Clock,
  RotateCcw,
  LogOut,
  ShieldCheck,
  Check,
  Plus,
  ArrowLeft,
  Zap,
  ShoppingBag,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import type {
  CustomerUser,
  Dish,
  OrderRecord,
  SavedAddress,
} from '../types/fusion.ts';
import { computeCustomerOrderStats } from '../utils/ordering.ts';
import { FoodImage } from './FoodImage.tsx';
import type { DirectCustomerProfile } from './DirectOrderModal.tsx';

interface CustomerAccountViewProps {
  user: CustomerUser | null;
  savedProfile: DirectCustomerProfile;
  addresses: SavedAddress[];
  orders: OrderRecord[];
  dishes: Dish[];
  selectedAddress: SavedAddress | null;
  onSelectAddress: (addr: SavedAddress) => void;
  onOpenAddressModal: () => void;
  onUpdateUser: (user: CustomerUser) => void;
  onSaveDirectProfile: (profile: DirectCustomerProfile) => void;
  onReorder: (order: OrderRecord) => void;
  onDeleteOrderFromHistory?: (orderId: string) => void;
  onDirectOrderDish: (dish: Dish) => void;
  onTrackOrder: (order: OrderRecord) => void;
  onQuickAddDish: (dish: Dish) => void;
  onToggleFavourite: (dishId: string) => void;
  onOpenAdmin: () => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  onBackHome: () => void;
}

export const CustomerAccountView: React.FC<CustomerAccountViewProps> = ({
  user,
  savedProfile,
  addresses,
  orders,
  dishes,
  selectedAddress,
  onSelectAddress,
  onOpenAddressModal,
  onUpdateUser,
  onSaveDirectProfile,
  onReorder,
  onDeleteOrderFromHistory,
  onDirectOrderDish,
  onTrackOrder,
  onQuickAddDish,
  onOpenAdmin,
  onOpenLogin,
  onLogout,
  onBackHome,
}) => {
  const [name, setName] = useState(
    user?.name || savedProfile.name || selectedAddress?.recipientName || ''
  );
  const [addressText, setAddressText] = useState(
    savedProfile.addressText ||
      selectedAddress?.formattedAddress ||
      selectedAddress?.streetLocality ||
      ''
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);

  // Derive Total Orders, Total Spent, and Favourite Dishes strictly from actual order history!
  const orderStats = computeCustomerOrderStats(orders, dishes);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      onSaveDirectProfile({
        name: name.trim(),
        addressText: addressText.trim(),
        lat: savedProfile.lat,
        lng: savedProfile.lng,
        consentToSave: true,
      });

      if (user) {
        const token = localStorage.getItem('fusion_auth_token_v1') || '';
        const res = await fetch('/api/auth/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ name: name.trim() }),
        });
        if (res.ok) {
          const data = await res.json();
          onUpdateUser(data.user);
        }
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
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
            <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-white">
              My Orders &amp; Profile
            </h1>
            <p className="text-xs text-[#B5A090]">
              View your order history, favourite dishes, and saved delivery address
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {user?.role === 'admin' && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="px-4 py-2.5 rounded-full bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-[#F26522]/25 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Open Admin Dashboard</span>
            </button>
          )}
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2.5 rounded-full bg-[#241914] hover:bg-red-950/60 border border-[#38271E] text-xs font-semibold text-[#E6D5C3] hover:text-red-200 flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-4 py-2.5 rounded-full bg-[#241914] hover:bg-[#33241C] border border-[#4D362A] text-xs font-semibold text-[#F9F4EF] transition-colors"
            >
              Optional Google Sign-In
            </button>
          )}
        </div>
      </div>

      {/* Summary KPI Cards: Total Orders, Favourite Dishes Count, Saved Address Status */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-3xl bg-[#18110D] border border-[#33241C] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F26522]/20 border border-[#F26522]/40 flex items-center justify-center text-[#F26522]">
            <ShoppingBag className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs text-[#9E8878] font-semibold">
              Total Orders
            </p>
            <p className="text-2xl font-extrabold font-mono text-white">
              {orderStats.totalOrders}
            </p>
          </div>
        </div>

        <div className="rounded-3xl bg-[#18110D] border border-[#33241C] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Heart className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs text-[#9E8878] font-semibold">
              Favourite Dishes
            </p>
            <p className="text-2xl font-extrabold font-mono text-white">
              {orderStats.favouriteDishes.length}
            </p>
          </div>
        </div>

        <div className="rounded-3xl bg-[#18110D] border border-[#33241C] p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
            <MapPin className="w-6 h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-[#9E8878] font-semibold">
              Saved Location
            </p>
            <p className="text-xs font-bold text-white truncate">
              {addressText || 'Not saved yet'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Customer Name & Saved Delivery Address */}
        <div className="space-y-6">
          <form
            onSubmit={handleSaveProfile}
            className="rounded-3xl bg-[#18110D] border border-[#33241C] p-6 space-y-4"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-13 h-13 rounded-full bg-[#F26522]/20 border border-[#F26522] flex items-center justify-center text-[#F26522] font-bold text-lg">
                {(name || 'F').slice(0, 2).toUpperCase()}
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">
                  {name || 'Guest Customer'}
                </h2>
                <p className="text-xs text-emerald-400">
                  {user
                    ? `Google Session (${user.email})`
                    : 'Saved Direct Order Profile'}
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-[#2C1E17]">
              <div>
                <label
                  htmlFor="profile-name"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  Full Name
                </label>
                <input
                  id="profile-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white focus:outline-none focus:border-[#F26522]"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-address"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  Default Delivery Address
                </label>
                <textarea
                  id="profile-address"
                  rows={2}
                  value={addressText}
                  onChange={(e) => setAddressText(e.target.value)}
                  placeholder="House / Flat No., Street, Area, City..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white focus:outline-none focus:border-[#F26522]"
                />
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="w-full py-3 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-4 h-4" /> Profile Saved
                  </>
                ) : (
                  <>
                    <User className="w-4 h-4" /> Save Profile Details
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Saved Delivery Addresses */}
          <div className="rounded-3xl bg-[#18110D] border border-[#33241C] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#F26522]" />
                <span>Saved Addresses ({addresses.length})</span>
              </h3>
              <button
                type="button"
                onClick={onOpenAddressModal}
                className="text-xs font-semibold text-[#F26522] hover:underline flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> GPS / Map
              </button>
            </div>

            {addresses.length === 0 ? (
              <p className="text-xs text-[#9E8878]">
                Your address saved during Direct Order is automatically used for future orders.
              </p>
            ) : (
              <div className="space-y-2.5">
                {addresses.map((addr) => {
                  const active = selectedAddress?.id === addr.id;
                  return (
                    <button
                      key={addr.id}
                      type="button"
                      onClick={() => {
                        onSelectAddress(addr);
                        setAddressText(addr.formattedAddress || addr.streetLocality);
                      }}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-all ${
                        active
                          ? 'bg-[#F26522]/15 border-[#F26522]'
                          : 'bg-[#211712] border-[#33241C] hover:border-[#4D362B]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-white">
                        <span>{addr.label}</span>
                        {active && (
                          <span className="text-[#F26522]">Active Default</span>
                        )}
                      </div>
                      <p className="text-xs text-[#E6D5C3] mt-1">
                        {addr.formattedAddress || addr.streetLocality}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right 2 Columns: Previous Orders & Actual Order-Derived Favourite Dishes */}
        <div className="lg:col-span-2 space-y-6">
          {/* Previous Orders with Reorder Button */}
          <div className="rounded-3xl bg-[#18110D] border border-[#33241C] p-6 space-y-4">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#F26522]" />
              <span>Previous Orders ({orders.length})</span>
            </h3>

            {orders.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#9E8878]">
                No previous orders yet. Once you place an order, it will appear here for 1-tap reordering.
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="p-4 rounded-2xl bg-[#211712] border border-[#33241C] space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-[#F26522]">
                            #{order.id}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-semibold">
                            {order.stage} ({order.confirmationStatus})
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#9E8878]">
                            {new Date(order.createdAt).toLocaleString()}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {order.items.map((i, idx) => (
                            <div
                              key={idx}
                              className="inline-flex items-center gap-2 pr-2.5 py-1 pl-1 rounded-xl bg-[#18110D] border border-[#2E2019]"
                            >
                              <FoodImage
                                src={i.image}
                                alt={i.dishName}
                                className="w-8 h-8 rounded-lg shrink-0"
                              />
                              <span className="text-xs sm:text-sm text-white font-bold">
                                {i.dishName} × {i.quantity}
                              </span>
                            </div>
                          ))}
                        </div>

                        <p className="text-xs text-[#D6C5B5]">
                          📍 {order.address?.formattedAddress || order.address?.streetLocality}
                        </p>

                        <p className="text-xs text-[#A89382]">
                          Customer: <strong className="text-white">{order.customerName}</strong> · Total:{' '}
                          <strong className="text-[#F26522] font-mono text-sm">
                            ₹{order.total}
                          </strong>
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onTrackOrder(order)}
                          className="px-3.5 py-2.5 rounded-xl bg-[#2C1E17] hover:bg-[#3B2A21] text-xs font-semibold text-white transition-colors"
                        >
                          Track Status
                        </button>
                        <button
                          type="button"
                          onClick={() => onReorder(order)}
                          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-xs font-extrabold text-white flex items-center gap-1.5 shadow-lg shadow-[#F26522]/25 transition-all"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reorder</span>
                        </button>
                        {onDeleteOrderFromHistory && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteOrderId((prev) =>
                                prev === order.id ? null : order.id
                              )
                            }
                            aria-label={`Delete order ${order.id} from history`}
                            title="Delete from history"
                            className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors ${
                              confirmDeleteOrderId === order.id
                                ? 'bg-red-500/20 border-red-500/50 text-red-300'
                                : 'bg-[#18110D] hover:bg-red-950/50 border-[#2E2019] hover:border-red-800/60 text-[#9E8878] hover:text-red-300'
                            }`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {confirmDeleteOrderId === order.id && onDeleteOrderFromHistory && (
                      <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          <div className="text-[11px] leading-snug">
                            <p className="font-bold text-red-200">
                              Confirm Permanent Deletion from History?
                            </p>
                            <p className="text-red-300/90 mt-0.5">
                              This permanently deletes Order #{order.id} from your History. Your active order remains safe for kitchen delivery.
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOrderId(null)}
                            className="px-3 py-1.5 rounded-lg bg-[#241914] hover:bg-[#33241C] border border-[#3B2A21] text-[11px] font-semibold text-[#E6D5C3]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteOrderFromHistory(order.id);
                              setConfirmDeleteOrderId(null);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-extrabold shadow-sm"
                          >
                            Confirm Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Favourite Dishes Strictly Based on Actual Order History */}
          <div className="rounded-3xl bg-[#18110D] border border-[#33241C] p-6 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Heart className="w-5 h-5 text-[#F26522] fill-[#F26522]" />
                <span>
                  Favourite Dishes ({orderStats.favouriteDishes.length})
                </span>
              </h3>
              <p className="text-xs text-[#9E8878] mt-0.5">
                Automatically calculated from dishes you have ordered
              </p>
            </div>

            {orderStats.favouriteDishes.length === 0 ? (
              <p className="text-xs text-[#9E8878]">
                Place your first order to see your most-ordered favourite dishes here.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {orderStats.favouriteDishes.map(({ dish, totalQuantity, orderCount }) => (
                  <div
                    key={dish.id}
                    className="p-3.5 rounded-2xl bg-[#211712] border border-[#33241C] flex items-center gap-3.5"
                  >
                    <FoodImage
                      src={dish.image}
                      alt={dish.name}
                      className="w-16 h-16 rounded-xl shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-bold text-white truncate">
                        {dish.name}
                      </h4>
                      <p className="text-[11px] text-emerald-400 font-semibold">
                        Ordered {totalQuantity}× across {orderCount} order{orderCount > 1 ? 's' : ''}
                      </p>
                      <p className="text-xs text-[#F26522] font-bold tabular-nums mt-0.5">
                        ₹{dish.price}
                      </p>
                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onDirectOrderDish(dish)}
                          className="px-3 py-1.5 rounded-full bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-extrabold inline-flex items-center gap-1"
                        >
                          <Zap className="w-3 h-3 fill-current" />
                          <span>Order Now</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickAddDish(dish)}
                          title={`Add ${dish.name} to cart`}
                          aria-label={`Add ${dish.name} to cart`}
                          className="relative w-8 h-8 rounded-full bg-[#2C1E17] hover:bg-[#3B2A21] border border-[#F26522]/45 text-[#F9F4EF] flex items-center justify-center shrink-0 transition-colors"
                        >
                          <ShoppingBag className="w-3.5 h-3.5 text-[#F26522]" />
                          <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#F26522] text-white text-[9px] font-extrabold flex items-center justify-center">
                            +
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
