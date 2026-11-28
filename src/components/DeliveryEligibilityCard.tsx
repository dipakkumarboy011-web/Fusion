import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  MapPin,
  Loader2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Store,
} from 'lucide-react';
import {
  evaluateDeliveryEligibility,
  formatDistanceKm,
  formatDistanceMethodLabel,
  type DeliveryDistanceConfig,
  type DeliveryEligibilityResult,
} from '../utils/deliveryRules.ts';
import { RESTAURANT_ORIGIN_COORDINATES } from '../utils/gpsLocation.ts';

export interface DeliveryCheckResponse extends DeliveryEligibilityResult {
  distanceSource: string | null;
  coordSource: string;
  resolvedCoords: { lat: number; lng: number } | null;
  resolvedAddress: string | null;
  locationError: string | null;
}

interface DeliveryEligibilityCardProps {
  subtotal: number;
  lat?: number | null;
  lng?: number | null;
  addressText?: string;
  config?: Partial<DeliveryDistanceConfig> | null;
  onStatusChange?: (
    result: DeliveryCheckResponse,
    isChecking: boolean
  ) => void;
  onCoordsResolved?: (coords: { lat: number; lng: number }) => void;
  onRequestGps?: () => void;
  compact?: boolean;
  collapsible?: boolean;
  theme?: 'dark' | 'light';
  englishOnly?: boolean;
}

export const DeliveryEligibilityCard: React.FC<
  DeliveryEligibilityCardProps
> = ({
  subtotal,
  lat,
  lng,
  addressText = '',
  config,
  onStatusChange,
  onCoordsResolved,
  onRequestGps,
  compact = false,
  collapsible = false,
  theme = 'dark',
  englishOnly = false,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [result, setResult] = useState<DeliveryCheckResponse>(() => ({
    ...evaluateDeliveryEligibility({ subtotal, distanceKm: null, config }),
    distanceSource: null,
    coordSource: 'none',
    resolvedCoords: null,
    resolvedAddress: null,
    locationError: null,
  }));
  const [checking, setChecking] = useState(false);
  const [manualTrigger, setManualTrigger] = useState(0);
  const onStatusChangeRef = useRef(onStatusChange);
  const onCoordsResolvedRef = useRef(onCoordsResolved);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  useEffect(() => {
    onCoordsResolvedRef.current = onCoordsResolved;
  }, [onCoordsResolved]);

  const hasValidCoords =
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6);

  const cleanAddress = addressText.trim();

  useEffect(() => {
    // Immediate local minimum-order feedback if neither coords nor address is ready
    if (!hasValidCoords && cleanAddress.length < 3) {
      const localEval: DeliveryCheckResponse = {
        ...evaluateDeliveryEligibility({ subtotal, distanceKm: null, config }),
        distanceSource: null,
        coordSource: 'none',
        resolvedCoords: null,
        resolvedAddress: null,
        locationError: null,
      };
      setResult(localEval);
      setChecking(false);
      onStatusChangeRef.current?.(localEval, false);
      return;
    }

    const controller = new AbortController();
    const debounceMs = hasValidCoords ? 120 : 550;

    setChecking(true);
    onStatusChangeRef.current?.(result, true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/delivery/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subtotal,
            lat: hasValidCoords ? lat : undefined,
            lng: hasValidCoords ? lng : undefined,
            addressText: cleanAddress || undefined,
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error('Could not verify delivery distance.');
        }

        const data = (await res.json()) as DeliveryCheckResponse;
        setResult(data);
        setChecking(false);
        onStatusChangeRef.current?.(data, false);
        if (data.resolvedCoords && !hasValidCoords) {
          onCoordsResolvedRef.current?.(data.resolvedCoords);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        const fallback: DeliveryCheckResponse = {
          ...evaluateDeliveryEligibility({ subtotal, distanceKm: null, config }),
          distanceSource: null,
          coordSource: 'none',
          resolvedCoords: null,
          resolvedAddress: null,
          locationError:
            'Could not calculate distance right now. Please tap Verify Address Distance or use GPS.',
        };
        setResult(fallback);
        setChecking(false);
        onStatusChangeRef.current?.(fallback, false);
      }
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [subtotal, lat, lng, hasValidCoords, cleanAddress, manualTrigger, config]);

  const isEligible = !checking && result.eligible;
  const isBlocked =
    !checking &&
    (result.reason === 'below_minimum' || result.reason === 'outside_distance');
  const isLight = theme === 'light';

  if (collapsible) {
    const compactMetricSummary =
      result.distanceKm !== null
        ? `${formatDistanceKm(result.distanceKm)} · Max ${result.maxEligibleDistanceKm} KM`
        : `Min ₹${result.minOrderAmount} · Up to ${result.maxEligibleDistanceKm} KM`;

    return (
      <div
        data-testid="delivery-eligibility-card"
        data-eligible={isEligible ? 'true' : 'false'}
        data-reason={result.reason}
        className={`rounded-xl border transition-all ${
          isLight
            ? isEligible
              ? 'bg-emerald-50/85 border-emerald-200 text-[#18110D]'
              : isBlocked
              ? 'bg-amber-50/90 border-amber-300 text-[#18110D]'
              : 'bg-white border-[#E6DCD3] text-[#18110D]'
            : isEligible
            ? 'bg-[#131C16] border-emerald-600/45 text-[#F9F4EF]'
            : isBlocked
            ? 'bg-[#211310] border-amber-500/45 text-[#F9F4EF]'
            : 'bg-[#1A120E] border-[#33241C] text-[#F9F4EF]'
        } px-2.5 py-2 sm:px-3 sm:py-2.5`}
      >
        {/* Ultra-compact single-row header strip so cart items remain clearly visible on mobile */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            data-testid="delivery-card-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="flex-1 min-w-0 flex items-center gap-2 text-left"
          >
            <span
              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                isEligible
                  ? isLight
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-emerald-500/20 text-emerald-400'
                  : isBlocked
                  ? isLight
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-amber-500/20 text-amber-300'
                  : isLight
                  ? 'bg-[#FFF3EB] text-[#F26522]'
                  : 'bg-[#F26522]/15 text-[#F26522]'
              }`}
            >
              {checking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isEligible ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : isBlocked ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : (
                <MapPin className="w-3.5 h-3.5" />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  data-testid={
                    isEligible
                      ? 'delivery-status-available'
                      : isBlocked
                      ? 'delivery-status-blocked'
                      : undefined
                  }
                  className={`text-[11px] sm:text-xs font-bold truncate ${
                    isEligible
                      ? isLight
                        ? 'text-emerald-800'
                        : 'text-emerald-300'
                      : isBlocked
                      ? isLight
                        ? 'text-amber-800'
                        : 'text-amber-300'
                      : isLight
                      ? 'text-[#18110D]'
                      : 'text-[#F9F4EF]'
                  }`}
                >
                  {checking
                    ? 'Checking distance...'
                    : isEligible
                    ? 'Delivery Available'
                    : isBlocked
                    ? result.statusLabel
                    : 'Delivery Check'}
                </span>
                <span
                  className={`text-[10px] sm:text-[11px] font-medium tabular-nums truncate ${
                    isLight ? 'text-[#6E5A4C]' : 'text-[#B5A090]'
                  }`}
                >
                  · {compactMetricSummary}
                </span>
              </div>
              {!expanded && isBlocked && (
                <p
                  data-testid="delivery-message-en"
                  className={`text-[10px] leading-tight truncate mt-0.5 ${
                    isLight ? 'text-amber-900 font-semibold' : 'text-amber-200'
                  }`}
                >
                  {result.upgradePromptEn || result.messageEn}
                </p>
              )}
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {!checking &&
              result.reason === 'location_required' &&
              onRequestGps && (
                <button
                  type="button"
                  onClick={onRequestGps}
                  className={`px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-bold transition-colors whitespace-nowrap ${
                    isLight
                      ? 'bg-[#F26522] hover:bg-[#E04F16] text-white'
                      : 'bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200'
                  }`}
                >
                  Set Location
                </button>
              )}
            <button
              type="button"
              aria-label={
                expanded
                  ? 'Collapse delivery distance details'
                  : 'Expand delivery distance details'
              }
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors ${
                isLight
                  ? 'text-[#6E5A4C] hover:bg-[#F3ECE4]'
                  : 'text-[#B5A090] hover:bg-[#2A1D16]'
              }`}
            >
              {expanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Expandable Details Drawer (Compact 2x2 grid + status notes on demand) */}
        {expanded && (
          <div className="mt-2 pt-2 border-t border-[#E6DCD3]/80 space-y-2">
            {/* Explicit Dispatch Origin vs Delivery Destination Strip */}
            <div
              className={`p-2 rounded-lg border text-[11px] space-y-1 ${
                isLight
                  ? 'bg-[#FDF9F5] border-[#EADFD4] text-[#18110D]'
                  : 'bg-[#18100C] border-[#38271E] text-[#F9F4EF]'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-400">
                <Store className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span>From Kitchen (Admin): Kuchaikote Bazaar, Gopalganj</span>
              </div>
              <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <MapPin className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                <span className="truncate">
                  To: {cleanAddress || (hasValidCoords ? `GPS (${lat!.toFixed(4)}, ${lng!.toFixed(4)})` : 'Your Delivery Location')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <div
                className={`rounded-lg px-2.5 py-1.5 border ${
                  isLight
                    ? 'bg-[#FAF6F2] border-[#E6DCD3]'
                    : 'bg-[#120C09]/80 border-[#2C1E17]'
                }`}
              >
                <span
                  className={`block text-[10px] ${
                    isLight ? 'text-[#7D6859]' : 'text-[#9E8878]'
                  }`}
                >
                  Minimum Order
                </span>
                <strong
                  className={`text-xs font-bold tabular-nums ${
                    isLight ? 'text-[#18110D]' : 'text-white'
                  }`}
                >
                  ₹{result.minOrderAmount}
                </strong>
              </div>

              <div
                className={`rounded-lg px-2.5 py-1.5 border ${
                  isLight
                    ? 'bg-[#FAF6F2] border-[#E6DCD3]'
                    : 'bg-[#120C09]/80 border-[#2C1E17]'
                }`}
              >
                <span
                  className={`block text-[10px] ${
                    isLight ? 'text-[#7D6859]' : 'text-[#9E8878]'
                  }`}
                >
                  Your Order
                </span>
                <strong
                  className={`text-xs font-bold tabular-nums ${
                    subtotal < result.minOrderAmount
                      ? isLight
                        ? 'text-amber-700'
                        : 'text-amber-300'
                      : isLight
                      ? 'text-[#18110D]'
                      : 'text-white'
                  }`}
                >
                  ₹{Math.round(subtotal)}
                </strong>
              </div>

              <div
                className={`rounded-lg px-2.5 py-1.5 border ${
                  isLight
                    ? 'bg-[#FAF6F2] border-[#E6DCD3]'
                    : 'bg-[#120C09]/80 border-[#2C1E17]'
                }`}
              >
                <span
                  className={`block text-[10px] ${
                    isLight ? 'text-[#7D6859]' : 'text-[#9E8878]'
                  }`}
                >
                  Your Distance
                </span>
                <strong
                  data-testid="delivery-distance-value"
                  className={`text-xs font-bold tabular-nums ${
                    result.reason === 'outside_distance'
                      ? isLight
                        ? 'text-amber-700'
                        : 'text-amber-300'
                      : result.distanceKm !== null
                      ? isLight
                        ? 'text-emerald-700'
                        : 'text-emerald-300'
                      : isLight
                      ? 'text-[#7D6859]'
                      : 'text-[#B5A090]'
                  }`}
                >
                  {checking
                    ? '...'
                    : result.distanceKm !== null
                    ? formatDistanceKm(result.distanceKm)
                    : 'Not verified'}
                </strong>
              </div>

              <div
                className={`rounded-lg px-2.5 py-1.5 border ${
                  isLight
                    ? 'bg-[#FAF6F2] border-[#E6DCD3]'
                    : 'bg-[#120C09]/80 border-[#2C1E17]'
                }`}
              >
                <span
                  className={`block text-[10px] ${
                    isLight ? 'text-[#7D6859]' : 'text-[#9E8878]'
                  }`}
                >
                  Max Distance
                </span>
                <strong
                  data-testid="delivery-max-distance-value"
                  className={`text-xs font-bold tabular-nums ${
                    isLight ? 'text-[#18110D]' : 'text-white'
                  }`}
                >
                  {result.maxEligibleDistanceKm} KM
                </strong>
              </div>
            </div>

            <div className="space-y-0.5 text-[11px] leading-snug">
              <p
                data-testid="delivery-message-en"
                className={
                  isEligible
                    ? isLight
                      ? 'text-emerald-800 font-semibold'
                      : 'text-emerald-200 font-semibold'
                    : isBlocked
                    ? isLight
                      ? 'text-amber-900 font-semibold'
                      : 'text-amber-200 font-semibold'
                    : isLight
                    ? 'text-[#5C493C]'
                    : 'text-[#D6C5B5]'
                }
              >
                {result.locationError || result.messageEn}
              </p>
              {result.upgradePromptEn && (
                <p
                  data-testid="delivery-upgrade-prompt"
                  className={`text-[11px] font-bold ${
                    isLight ? 'text-[#C84A12]' : 'text-[#FF8A4C]'
                  }`}
                >
                  {result.upgradePromptEn}
                </p>
              )}
            </div>

            {!checking && result.reason === 'location_required' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {onRequestGps && (
                  <button
                    type="button"
                    onClick={onRequestGps}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                      isLight
                        ? 'bg-[#F26522] hover:bg-[#E04F16] text-white'
                        : 'bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200'
                    }`}
                  >
                    Use My Current Location
                  </button>
                )}
                {cleanAddress.length >= 3 && (
                  <button
                    type="button"
                    onClick={() => setManualTrigger((n) => n + 1)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors border ${
                      isLight
                        ? 'bg-white hover:bg-[#F5EDE5] border-[#DFD3C8] text-[#18110D]'
                        : 'bg-[#241914] hover:bg-[#33241C] border-[#3E2C22] text-[#E6D5C3]'
                    }`}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Verify Distance</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="delivery-eligibility-card"
      data-eligible={isEligible ? 'true' : 'false'}
      data-reason={result.reason}
      className={`rounded-2xl border ${
        isLight
          ? isEligible
            ? 'bg-emerald-50/70 border-emerald-200 text-[#18110D]'
            : isBlocked
            ? 'bg-amber-50/80 border-amber-200 text-[#18110D]'
            : 'bg-[#FAF6F2] border-[#E6DCD3] text-[#18110D]'
          : isEligible
          ? 'bg-[#131C16] border-emerald-600/45 text-[#F9F4EF]'
          : isBlocked
          ? 'bg-[#211310] border-amber-500/45 text-[#F9F4EF]'
          : 'bg-[#1A120E] border-[#33241C] text-[#F9F4EF]'
      } ${compact ? 'p-3.5 space-y-2.5' : 'p-4 space-y-3'}`}
    >
      {/* Header Row with Clear Text Status */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="w-4 h-4 text-[#F26522] shrink-0" />
          <span
            className={`text-xs font-bold tracking-wide ${
              isLight ? 'text-[#18110D]' : 'uppercase text-[#F9F4EF]'
            }`}
          >
            Delivery Distance Check
          </span>
        </div>

        {checking ? (
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
              isLight ? 'text-[#5C493C]' : 'text-[#D6C5B5]'
            }`}
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F26522]" />
            <span>Checking...</span>
          </span>
        ) : isEligible ? (
          <span
            data-testid="delivery-status-available"
            className={`inline-flex items-center gap-1 text-[11px] font-bold ${
              isLight ? 'text-emerald-700' : 'text-emerald-400'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Delivery Available</span>
          </span>
        ) : isBlocked ? (
          <span
            data-testid="delivery-status-blocked"
            className={`inline-flex items-center gap-1 text-[11px] font-bold ${
              isLight ? 'text-amber-700' : 'text-amber-300'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{result.statusLabel}</span>
          </span>
        ) : (
          <span
            className={`text-[11px] font-semibold ${
              isLight ? 'text-[#7D6859]' : 'text-[#B5A090]'
            }`}
          >
            Location Needed
          </span>
        )}
      </div>

      {/* Explicit Dispatch Origin vs Delivery Destination Strip */}
      <div
        className={`p-2 rounded-xl border text-[11px] space-y-1 ${
          isLight
            ? 'bg-[#FDF9F5] border-[#EADFD4] text-[#18110D]'
            : 'bg-[#18100C] border-[#38271E] text-[#F9F4EF]'
        }`}
      >
        <div className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-400">
          <Store className="w-3.5 h-3.5 shrink-0 text-amber-600" />
          <span>From Kitchen (Admin): Kuchaikote Bazaar, Gopalganj</span>
        </div>
        <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
          <MapPin className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
          <span className="truncate">
            To: {cleanAddress || (hasValidCoords ? `GPS (${lat!.toFixed(4)}, ${lng!.toFixed(4)})` : 'Your Delivery Location')}
          </span>
        </div>
      </div>

      {/* 4 Compact Tabular Metrics */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div
          className={`rounded-xl px-3 py-2 border ${
            isLight
              ? 'bg-white border-[#E6DCD3]'
              : 'bg-[#120C09]/80 border-[#2C1E17]'
          }`}
        >
          <span
            className={`block text-[10px] ${
              isLight ? 'text-[#7D6859]' : 'text-[#9E8878]'
            }`}
          >
            Minimum Order
          </span>
          <strong
            className={`text-sm font-bold tabular-nums ${
              isLight ? 'text-[#18110D]' : 'text-white'
            }`}
          >
            ₹{result.minOrderAmount}
          </strong>
        </div>

        <div
          className={`rounded-xl px-3 py-2 border ${
            isLight
              ? 'bg-white border-[#E6DCD3]'
              : 'bg-[#120C09]/80 border-[#2C1E17]'
          }`}
        >
          <span
            className={`block text-[10px] ${
              isLight ? 'text-[#7D6859]' : 'text-[#9E8878]'
            }`}
          >
            Your Order Amount
          </span>
          <strong
            className={`text-sm font-bold tabular-nums ${
              subtotal < result.minOrderAmount
                ? isLight
                  ? 'text-amber-700'
                  : 'text-amber-300'
                : isLight
                ? 'text-[#18110D]'
                : 'text-white'
            }`}
          >
            ₹{Math.round(subtotal)}
          </strong>
        </div>

        <div
          className={`rounded-xl px-3 py-2 border ${
            isLight
              ? 'bg-white border-[#E6DCD3]'
              : 'bg-[#120C09]/80 border-[#2C1E17]'
          }`}
        >
          <span
            className={`block text-[10px] ${
              isLight ? 'text-[#7D6859]' : 'text-[#9E8878]'
            }`}
          >
            Your Delivery Distance
          </span>
          <strong
            data-testid="delivery-distance-value"
            className={`text-sm font-bold tabular-nums ${
              result.reason === 'outside_distance'
                ? isLight
                  ? 'text-amber-700'
                  : 'text-amber-300'
                : result.distanceKm !== null
                ? isLight
                  ? 'text-emerald-700'
                  : 'text-emerald-300'
                : isLight
                ? 'text-[#7D6859]'
                : 'text-[#B5A090]'
            }`}
          >
            {checking
              ? '...'
              : result.distanceKm !== null
              ? formatDistanceKm(result.distanceKm)
              : 'Not verified'}
          </strong>
          {!checking && result.distanceSource && (
            <span
              className={`block text-[9px] mt-0.5 truncate ${
                isLight ? 'text-[#7D6859]' : 'text-[#8F7A6A]'
              }`}
            >
              {formatDistanceMethodLabel(result.distanceSource)}
            </span>
          )}
        </div>

        <div
          className={`rounded-xl px-3 py-2 border ${
            isLight
              ? 'bg-white border-[#E6DCD3]'
              : 'bg-[#120C09]/80 border-[#2C1E17]'
          }`}
        >
          <span
            className={`block text-[10px] ${
              isLight ? 'text-[#7D6859]' : 'text-[#9E8878]'
            }`}
          >
            Maximum Eligible Distance
          </span>
          <strong
            data-testid="delivery-max-distance-value"
            className={`text-sm font-bold tabular-nums ${
              isLight ? 'text-[#18110D]' : 'text-white'
            }`}
          >
            {result.maxEligibleDistanceKm} KM
          </strong>
        </div>
      </div>

      {/* Clear Eligibility / Upgrade Status Message */}
      <div className="space-y-1 text-xs leading-snug">
        <p
          data-testid="delivery-message-en"
          className={
            isEligible
              ? isLight
                ? 'text-emerald-800 font-semibold'
                : 'text-emerald-200 font-semibold'
              : isBlocked
              ? isLight
                ? 'text-amber-900 font-semibold'
                : 'text-amber-200 font-semibold'
              : isLight
              ? 'text-[#5C493C]'
              : 'text-[#D6C5B5]'
          }
        >
          {result.locationError || result.messageEn}
        </p>
        {!englishOnly && (
          <p
            className={`text-[11px] ${
              isLight ? 'text-[#7D6859]' : 'text-[#B5A090]'
            }`}
          >
            {result.messageHi}
          </p>
        )}
        {result.upgradePromptEn && (
          <div className="pt-0.5 space-y-0.5">
            <p
              data-testid="delivery-upgrade-prompt"
              className={`text-xs font-bold ${
                isLight ? 'text-[#C84A12]' : 'text-[#FF8A4C]'
              }`}
            >
              {result.upgradePromptEn}
            </p>
            {!englishOnly && result.upgradePromptHi && (
              <p
                className={`text-[11px] font-medium ${
                  isLight ? 'text-[#9B4820]' : 'text-[#E5A780]'
                }`}
              >
                {result.upgradePromptHi}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Quick Action Row if Location Still Needs Verification */}
      {!checking && result.reason === 'location_required' && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {onRequestGps && (
            <button
              type="button"
              onClick={onRequestGps}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                isLight
                  ? 'bg-[#F26522] hover:bg-[#E04F16] text-white'
                  : 'bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200'
              }`}
            >
              {englishOnly
                ? 'Use My Current Location'
                : 'Use My Current Location · मेरी वर्तमान लोकेशन चुनें'}
            </button>
          )}
          {cleanAddress.length >= 3 && (
            <button
              type="button"
              onClick={() => setManualTrigger((n) => n + 1)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors border ${
                isLight
                  ? 'bg-white hover:bg-[#F5EDE5] border-[#DFD3C8] text-[#18110D]'
                  : 'bg-[#241914] hover:bg-[#33241C] border-[#3E2C22] text-[#E6D5C3]'
              }`}
            >
              <RefreshCw className="w-3 h-3" />
              <span>Verify Address Distance</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
