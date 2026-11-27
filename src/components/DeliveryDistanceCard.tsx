import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Navigation,
  ShoppingBag,
  Sparkles,
  Loader2,
  MapPin,
} from 'lucide-react';
import { DeliveryEligibilityResult } from '../utils/deliveryDistance';

interface DeliveryDistanceCardProps {
  eligibility: DeliveryEligibilityResult;
  isCalculating?: boolean;
  onDetectGps?: () => void;
  isLocatingGps?: boolean;
  locationError?: string | null;
}

export const DeliveryDistanceCard: React.FC<DeliveryDistanceCardProps> = ({
  eligibility,
  isCalculating = false,
  onDetectGps,
  isLocatingGps = false,
  locationError = null,
}) => {
  const {
    minimumOrder,
    orderAmount,
    deliveryDistanceKm,
    maxEligibleDistanceKm,
    isEligible,
    statusType,
    primaryMessage,
    upgradeMessage,
  } = eligibility;

  const distanceDisplay =
    isCalculating || isLocatingGps
      ? 'Calculating...'
      : deliveryDistanceKm !== null
        ? `${deliveryDistanceKm} KM`
        : 'Wait for Location';

  return (
    <div className="rounded-xl bg-[#140E0B] border border-white/10 p-3.5 space-y-2.5 shadow-inner">
      {/* Compact Header & Live Status Indicator */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-400">
          <Navigation className="w-3.5 h-3.5 text-[#F26522]" />
          <span>Smart Delivery Eligibility</span>
        </div>

        {isCalculating || isLocatingGps ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-300 text-[11px] font-semibold">
            <Loader2 className="w-3 h-3 animate-spin" />
            Checking Distance...
          </span>
        ) : isEligible ? (
          <span
            data-testid="delivery-status-eligible"
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Delivery Available
          </span>
        ) : (
          <span
            data-testid="delivery-status-ineligible"
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold"
          >
            <AlertTriangle className="w-3 h-3 text-amber-400" />
            {statusType === 'below_minimum'
              ? 'Minimum ₹80'
              : statusType === 'outside_distance'
                ? 'Distance Limit'
                : 'Location Needed'}
          </span>
        )}
      </div>

      {/* 4 Required Information Metrics in a Compact 2x2 Grid */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-[#1C1410] border border-white/5 px-3 py-2 flex items-center justify-between">
          <span className="text-[11px] text-stone-400">Minimum Order:</span>
          <span
            data-testid="delivery-card-min-order"
            className="text-xs font-bold text-white"
          >
            ₹{minimumOrder}
          </span>
        </div>

        <div className="rounded-lg bg-[#1C1410] border border-white/5 px-3 py-2 flex items-center justify-between">
          <span className="text-[11px] text-stone-400">Your Order Amount:</span>
          <span
            data-testid="delivery-card-order-amount"
            className={`text-xs font-bold ${
              orderAmount >= minimumOrder ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            ₹{orderAmount}
          </span>
        </div>

        <div className="rounded-lg bg-[#1C1410] border border-white/5 px-3 py-2 flex items-center justify-between">
          <span className="text-[11px] text-stone-400">Your Delivery Distance:</span>
          <span
            data-testid="delivery-card-user-distance"
            className={`text-xs font-bold ${
              deliveryDistanceKm === null
                ? 'text-stone-400'
                : isEligible
                  ? 'text-emerald-400'
                  : 'text-amber-400'
            }`}
          >
            {distanceDisplay}
          </span>
        </div>

        <div className="rounded-lg bg-[#1C1410] border border-white/5 px-3 py-2 flex items-center justify-between">
          <span className="text-[11px] text-stone-400">Maximum Eligible Distance:</span>
          <span
            data-testid="delivery-card-max-distance"
            className="text-xs font-bold text-[#F26522]"
          >
            {maxEligibleDistanceKm} KM
          </span>
        </div>
      </div>

      {/* Dynamic Status Message Banner */}
      {isEligible ? (
        <div
          data-testid="delivery-primary-message"
          className="flex items-center gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-300 font-medium"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Delivery Available</span>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div
            data-testid="delivery-primary-message"
            className="flex items-start gap-2 rounded-lg bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-200 font-medium leading-relaxed"
          >
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span>{locationError || primaryMessage}</span>
            </div>
          </div>

          {upgradeMessage && (
            <div
              data-testid="delivery-upgrade-message"
              className="flex items-center justify-between gap-2 rounded-lg bg-[#F26522]/15 border border-[#F26522]/30 px-3 py-2 text-xs text-amber-200 font-semibold"
            >
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
                <span>{upgradeMessage}</span>
              </div>
              <ShoppingBag className="w-3.5 h-3.5 text-[#F26522] shrink-0" />
            </div>
          )}

          {statusType === 'location_required' && onDetectGps && (
            <button
              type="button"
              onClick={onDetectGps}
              disabled={isLocatingGps || isCalculating}
              className="w-full py-1.5 px-3 rounded-lg bg-[#F26522]/15 hover:bg-[#F26522]/25 border border-[#F26522]/35 text-[#F26522] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <MapPin className="w-3.5 h-3.5" />
              {isLocatingGps ? 'Detecting GPS Location...' : 'Verify Location via GPS'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
