export const MIN_ORDER_AMOUNT = 80;

export interface DeliveryDistanceConfig {
  minOrderAmount: number; // 1 KM (default ₹80)
  tier2Amount: number; // 2 KM (default ₹100)
  tier3Amount: number; // 3 KM (default ₹150)
  tier4Amount: number; // 4 KM (default ₹200)
  tier5Amount: number; // 5 KM (default ₹250)
  extraKmStepAmount: number; // Every +1 KM after 5 KM (default ₹50)
}

export const DEFAULT_DELIVERY_DISTANCE_CONFIG: DeliveryDistanceConfig = {
  minOrderAmount: 80,
  tier2Amount: 100,
  tier3Amount: 150,
  tier4Amount: 200,
  tier5Amount: 250,
  extraKmStepAmount: 50,
};

export function normalizeDeliveryDistanceConfig(
  raw?: Partial<DeliveryDistanceConfig> | null
): DeliveryDistanceConfig {
  const minOrderAmount = Math.max(
    1,
    Math.round(Number(raw?.minOrderAmount ?? DEFAULT_DELIVERY_DISTANCE_CONFIG.minOrderAmount))
  );
  const tier2Amount = Math.max(
    minOrderAmount,
    Math.round(Number(raw?.tier2Amount ?? DEFAULT_DELIVERY_DISTANCE_CONFIG.tier2Amount))
  );
  const tier3Amount = Math.max(
    tier2Amount,
    Math.round(Number(raw?.tier3Amount ?? DEFAULT_DELIVERY_DISTANCE_CONFIG.tier3Amount))
  );
  const tier4Amount = Math.max(
    tier3Amount,
    Math.round(Number(raw?.tier4Amount ?? DEFAULT_DELIVERY_DISTANCE_CONFIG.tier4Amount))
  );
  const tier5Amount = Math.max(
    tier4Amount,
    Math.round(Number(raw?.tier5Amount ?? DEFAULT_DELIVERY_DISTANCE_CONFIG.tier5Amount))
  );
  const extraKmStepAmount = Math.max(
    1,
    Math.round(Number(raw?.extraKmStepAmount ?? DEFAULT_DELIVERY_DISTANCE_CONFIG.extraKmStepAmount))
  );

  return {
    minOrderAmount,
    tier2Amount,
    tier3Amount,
    tier4Amount,
    tier5Amount,
    extraKmStepAmount,
  };
}

export const OFFICIAL_UPI_QR_IMAGE = '/images/upi-qr.jpeg';

export const OFFICIAL_UPI_DETAILS = {
  merchantName: 'Pizza Express',
  phoneDisplay: '+91 86788 19788',
  upiId: '8678819788@okbizaxis',
  supportedApps: [
    'Google Pay',
    'PhonePe',
    'Paytm',
    'BHIM UPI',
    'Other UPI Apps',
  ],
} as const;

export type DeliveryEligibilityReason =
  | 'ok'
  | 'below_minimum'
  | 'outside_distance'
  | 'location_required';

export interface DeliveryEligibilityResult {
  eligible: boolean;
  reason: DeliveryEligibilityReason;
  minOrderAmount: number;
  subtotal: number;
  distanceKm: number | null;
  maxEligibleDistanceKm: number;
  requiredOrderAmount: number;
  amountToAdd: number;
  statusLabel: string;
  messageEn: string;
  messageHi: string;
  upgradePromptEn: string | null;
  upgradePromptHi: string | null;
}

/**
 * Exact Fusion Restaurant delivery eligibility rules based on cart subtotal (excluding delivery charges & taxes):
 * - Below ₹80: Blocked (0 KM)
 * - ₹80 to ₹99: up to 1 KM
 * - ₹100 to ₹149: up to 2 KM
 * - ₹150 to ₹199: up to 3 KM
 * - ₹200 to ₹249: up to 4 KM
 * - ₹250 to ₹299: up to 5 KM
 * - After ₹250, every additional ₹50 increases delivery range by +1 KM
 *   (₹300 = 6 KM, ₹350 = 7 KM, ₹400 = 8 KM, ₹450 = 9 KM, ₹500 = 10 KM, ...)
 */
export function getMaxEligibleDistanceKm(
  subtotal: number,
  config?: Partial<DeliveryDistanceConfig> | null
): number {
  const cfg = normalizeDeliveryDistanceConfig(config);
  const safeSubtotal = Number.isFinite(subtotal) ? Math.max(0, subtotal) : 0;
  if (safeSubtotal < cfg.minOrderAmount) return 0;
  if (safeSubtotal < cfg.tier2Amount) return 1;
  if (safeSubtotal < cfg.tier3Amount) return 2;
  if (safeSubtotal < cfg.tier4Amount) return 3;
  if (safeSubtotal < cfg.tier5Amount) return 4;
  return 5 + Math.floor((safeSubtotal - cfg.tier5Amount) / cfg.extraKmStepAmount);
}

/**
 * Returns the minimum cart subtotal required to unlock delivery for a given road distance (in KM).
 * Uses tiny floating epsilon so exact integer boundaries (e.g. 5.0 KM -> ₹250, 7.0 KM -> ₹350) map accurately.
 */
export function getRequiredOrderAmountForDistance(
  distanceKm: number,
  config?: Partial<DeliveryDistanceConfig> | null
): number {
  const cfg = normalizeDeliveryDistanceConfig(config);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return cfg.minOrderAmount;
  }
  const eps = 1e-6;
  if (distanceKm <= 1 + eps) return cfg.minOrderAmount;
  if (distanceKm <= 2 + eps) return cfg.tier2Amount;
  if (distanceKm <= 3 + eps) return cfg.tier3Amount;
  if (distanceKm <= 4 + eps) return cfg.tier4Amount;
  if (distanceKm <= 5 + eps) return cfg.tier5Amount;
  const extraKm = Math.ceil(distanceKm - 5 - eps);
  return cfg.tier5Amount + Math.max(1, extraKm) * cfg.extraKmStepAmount;
}

export function formatDistanceKm(distanceKm: number | null): string {
  if (distanceKm === null || !Number.isFinite(distanceKm)) return '--';
  const rounded = Math.round(distanceKm * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded} KM` : `${rounded.toFixed(1)} KM`;
}

export function formatDistanceMethodLabel(source?: string | null): string {
  switch (source) {
    case 'google_routes':
      return 'Actual Road Distance (Google Routes)';
    case 'osrm_road':
      return 'Actual Road Distance (OSRM)';
    case 'estimated_road':
      return 'Estimated Road Distance (Fallback)';
    default:
      return '';
  }
}

export function evaluateDeliveryEligibility(params: {
  subtotal: number;
  distanceKm: number | null;
  config?: Partial<DeliveryDistanceConfig> | null;
}): DeliveryEligibilityResult {
  const cfg = normalizeDeliveryDistanceConfig(params.config);
  const subtotal = Math.max(0, Math.round(Number(params.subtotal) || 0));
  const rawDist = params.distanceKm;
  const distanceKm =
    typeof rawDist === 'number' && Number.isFinite(rawDist) && rawDist >= 0
      ? Math.round(rawDist * 100) / 100
      : null;

  const maxEligibleDistanceKm = getMaxEligibleDistanceKm(subtotal, cfg);

  // Rule 1: Minimum order amount is ₹80 — never accept orders below minimum
  if (subtotal < cfg.minOrderAmount) {
    const requiredForLocation =
      distanceKm !== null
        ? Math.max(
            cfg.minOrderAmount,
            getRequiredOrderAmountForDistance(distanceKm, cfg)
          )
        : cfg.minOrderAmount;
    const minShortfall = cfg.minOrderAmount - subtotal;
    const fullShortfall = Math.max(minShortfall, requiredForLocation - subtotal);

    return {
      eligible: false,
      reason: 'below_minimum',
      minOrderAmount: cfg.minOrderAmount,
      subtotal,
      distanceKm,
      maxEligibleDistanceKm: 0,
      requiredOrderAmount: requiredForLocation,
      amountToAdd: fullShortfall,
      statusLabel: `Minimum Order ₹${cfg.minOrderAmount}`,
      messageEn: `Minimum order amount is ₹${cfg.minOrderAmount}. Add ₹${minShortfall} more to continue.`,
      messageHi: `न्यूनतम ऑर्डर राशि ₹${cfg.minOrderAmount} है। जारी रखने के लिए ₹${minShortfall} और जोड़ें।`,
      upgradePromptEn:
        fullShortfall > minShortfall && distanceKm !== null
          ? `Add ₹${fullShortfall} more to qualify for ${formatDistanceKm(
              distanceKm
            )} delivery.`
          : `Add ₹${minShortfall} more to meet the ₹${cfg.minOrderAmount} minimum order.`,
      upgradePromptHi:
        fullShortfall > minShortfall && distanceKm !== null
          ? `${formatDistanceKm(
              distanceKm
            )} डिलीवरी के लिए ₹${fullShortfall} और जोड़ें।`
          : `₹${cfg.minOrderAmount} न्यूनतम ऑर्डर पूरा करने के लिए ₹${minShortfall} और जोड़ें।`,
    };
  }

  // Rule 2: Location must be validated via GPS or map/address geocoding (never assume in range)
  if (distanceKm === null) {
    return {
      eligible: false,
      reason: 'location_required',
      minOrderAmount: cfg.minOrderAmount,
      subtotal,
      distanceKm: null,
      maxEligibleDistanceKm,
      requiredOrderAmount: cfg.minOrderAmount,
      amountToAdd: 0,
      statusLabel: 'Confirm Location',
      messageEn: `Your order qualifies for delivery up to ${maxEligibleDistanceKm} KM. Confirm your GPS or map location to verify distance.`,
      messageHi: `आपका ऑर्डर ${maxEligibleDistanceKm} KM तक की डिलीवरी के लिए योग्य है। दूरी जांचने के लिए अपनी लोकेशन चुनें और कन्फर्म करें।`,
      upgradePromptEn: null,
      upgradePromptHi: null,
    };
  }

  // Rule 3: Compare actual road distance against maxEligibleDistanceKm
  const requiredOrderAmount = getRequiredOrderAmountForDistance(distanceKm, cfg);
  const eps = 1e-6;
  if (distanceKm > maxEligibleDistanceKm + eps) {
    const amountToAdd = Math.max(0, requiredOrderAmount - subtotal);
    return {
      eligible: false,
      reason: 'outside_distance',
      minOrderAmount: cfg.minOrderAmount,
      subtotal,
      distanceKm,
      maxEligibleDistanceKm,
      requiredOrderAmount,
      amountToAdd,
      statusLabel: 'Outside Delivery Range',
      messageEn:
        'Your location is outside our current delivery range. Please increase your order amount to qualify.',
      messageHi:
        'आपका लोकेशन हमारी वर्तमान डिलीवरी रेंज से बाहर है। डिलीवरी के लिए कृपया अपना ऑर्डर अमाउंट बढ़ाएं।',
      upgradePromptEn: `Add ₹${amountToAdd} more to qualify for ${formatDistanceKm(
        distanceKm
      )} delivery (required subtotal: ₹${requiredOrderAmount}).`,
      upgradePromptHi: `${formatDistanceKm(
        distanceKm
      )} डिलीवरी के लिए ₹${amountToAdd} और जोड़ें (न्यूनतम अमाउंट: ₹${requiredOrderAmount})।`,
    };
  }

  // Eligible!
  return {
    eligible: true,
    reason: 'ok',
    minOrderAmount: cfg.minOrderAmount,
    subtotal,
    distanceKm,
    maxEligibleDistanceKm,
    requiredOrderAmount,
    amountToAdd: 0,
    statusLabel: 'Delivery Available',
    messageEn: `Your order qualifies for delivery up to ${maxEligibleDistanceKm} KM.`,
    messageHi: `आपका ऑर्डर ${maxEligibleDistanceKm} KM तक की डिलीवरी के लिए योग्य है।`,
    upgradePromptEn: null,
    upgradePromptHi: null,
  };
}

/**
 * Generates the exact WhatsApp pre-filled payment verification message for Online Payment (UPI),
 * including Order ID, Customer Name, Order Amount, Delivery Address, Customer Location details,
 * and Customer-reported payment status requesting manual screenshot verification.
 */
export function generateUpiWhatsAppVerificationMessage(params: {
  orderId: string;
  customerName: string;
  amount: number;
  deliveryAddress?: string;
  lat?: number | null;
  lng?: number | null;
  distanceKm?: number | null;
}): string {
  const cleanOrderId = (params.orderId || 'NEW').trim();
  const cleanName = (params.customerName || 'Guest').trim();
  const safeAmount = Math.max(0, Math.round(Number(params.amount) || 0));
  const cleanAddr = (params.deliveryAddress || '').trim();
  const hasCoords =
    typeof params.lat === 'number' &&
    typeof params.lng === 'number' &&
    Number.isFinite(params.lat) &&
    Number.isFinite(params.lng) &&
    !(Math.abs(params.lat) < 1e-6 && Math.abs(params.lng) < 1e-6);

  const lines = [
    'Hello Fusion Restaurant, I have placed my order.',
    '',
    `Order ID: ${cleanOrderId}`,
    `Customer Name: ${cleanName}`,
    `Order Amount: ₹${safeAmount}`,
  ];

  if (cleanAddr) {
    lines.push(`Delivery Address: ${cleanAddr}`);
  }
  if (hasCoords) {
    lines.push(
      `Location Pin: https://maps.google.com/?q=${params.lat!.toFixed(
        6
      )},${params.lng!.toFixed(6)}`
    );
  }
  if (typeof params.distanceKm === 'number' && Number.isFinite(params.distanceKm)) {
    lines.push(`Delivery Distance: ${formatDistanceKm(params.distanceKm)}`);
  }

  lines.push(
    'Payment Status: Payment completed (awaiting verification).',
    '',
    'I am sharing my payment screenshot for verification. Please confirm my order.'
  );

  return lines.join('\n');
}
