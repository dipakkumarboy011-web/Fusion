export const MIN_ORDER_AMOUNT = 80;

export type DeliveryEligibilityStatusType =
  | 'eligible'
  | 'below_minimum'
  | 'outside_distance'
  | 'location_required';

export interface DeliveryEligibilityResult {
  minimumOrder: number;
  orderAmount: number;
  deliveryDistanceKm: number | null;
  maxEligibleDistanceKm: number;
  requiredDistanceKm: number | null;
  requiredOrderAmount: number;
  amountToAddForMinimum: number;
  amountToAddForDistance: number;
  amountToAdd: number;
  isAmountEligible: boolean;
  isDistanceEligible: boolean;
  isEligible: boolean;
  statusType: DeliveryEligibilityStatusType;
  primaryMessage: string;
  upgradeMessage: string | null;
}

/**
 * Calculates the maximum eligible delivery distance (in KM) for a given cart subtotal (excluding delivery charges).
 *
 * Rules:
 * - Below ₹80: 0 KM (orders below ₹80 are not accepted)
 * - ₹80 – ₹99: 1 KM
 * - ₹100 – ₹149: 2 KM
 * - ₹150 – ₹199: 3 KM
 * - ₹200 – ₹249: 4 KM
 * - ₹250: 5 KM
 * - After ₹250, every additional ₹50 increases the maximum delivery range by 1 KM
 *   (₹300 = 6 KM, ₹350 = 7 KM, ₹400 = 8 KM, ₹450 = 9 KM, ₹500 = 10 KM, etc.)
 */
export function getMaxEligibleDeliveryDistanceKm(subtotal: number): number {
  const cleanSubtotal = Number.isFinite(subtotal) ? Math.max(0, subtotal) : 0;

  if (cleanSubtotal < MIN_ORDER_AMOUNT) {
    return 0;
  }
  if (cleanSubtotal < 100) {
    return 1;
  }
  if (cleanSubtotal < 150) {
    return 2;
  }
  if (cleanSubtotal < 200) {
    return 3;
  }
  if (cleanSubtotal < 250) {
    return 4;
  }

  return 5 + Math.floor((cleanSubtotal - 250) / 50);
}

/**
 * Calculates the minimum cart subtotal required to unlock delivery for a given road distance (in KM).
 *
 * Rules:
 * - Up to 1 KM: ₹80
 * - Up to 2 KM: ₹100
 * - Up to 3 KM: ₹150
 * - Up to 4 KM: ₹200
 * - Up to 5 KM: ₹250
 * - Above 5 KM: ₹250 + ₹50 for every started extra KM above 5 KM
 *   (6 KM = ₹300, 7 KM = ₹350, 8 KM = ₹400, 9 KM = ₹450, 10 KM = ₹500, etc.)
 */
export function getRequiredOrderAmountForDistanceKm(distanceKm: number): number {
  const cleanDistance = Number.isFinite(distanceKm) ? Math.max(0, distanceKm) : 0;
  const requiredKm = Math.max(1, Math.ceil(cleanDistance));

  if (requiredKm <= 1) {
    return MIN_ORDER_AMOUNT;
  }
  if (requiredKm === 2) {
    return 100;
  }
  if (requiredKm === 3) {
    return 150;
  }
  if (requiredKm === 4) {
    return 200;
  }
  if (requiredKm === 5) {
    return 250;
  }

  return 250 + (requiredKm - 5) * 50;
}

/**
 * Formats a distance number cleanly (e.g. 7 -> "7", 2.4 -> "2.4").
 */
export function formatDistanceKmValue(distanceKm: number): number {
  return Math.round(distanceKm * 10) / 10;
}

/**
 * Evaluates full order & delivery distance eligibility for a customer checkout/order attempt.
 * Uses actual cart subtotal excluding delivery charges.
 */
export function evaluateDeliveryEligibility(input: {
  subtotal: number;
  distanceKm: number | null;
  locationValidated: boolean;
}): DeliveryEligibilityResult {
  const orderAmount = Number.isFinite(input.subtotal)
    ? Math.max(0, Math.round(input.subtotal))
    : 0;

  const hasValidDistance =
    input.locationValidated &&
    input.distanceKm !== null &&
    Number.isFinite(input.distanceKm) &&
    input.distanceKm >= 0;

  const deliveryDistanceKm = hasValidDistance
    ? formatDistanceKmValue(input.distanceKm as number)
    : null;

  const maxEligibleDistanceKm = getMaxEligibleDeliveryDistanceKm(orderAmount);
  const requiredDistanceKm =
    deliveryDistanceKm !== null ? Math.max(1, Math.ceil(deliveryDistanceKm)) : null;

  const requiredOrderAmount =
    deliveryDistanceKm !== null
      ? getRequiredOrderAmountForDistanceKm(deliveryDistanceKm)
      : MIN_ORDER_AMOUNT;

  const amountToAddForMinimum = Math.max(0, MIN_ORDER_AMOUNT - orderAmount);
  const amountToAddForDistance = Math.max(0, requiredOrderAmount - orderAmount);
  const amountToAdd = Math.max(amountToAddForMinimum, amountToAddForDistance);

  const isAmountEligible = orderAmount >= MIN_ORDER_AMOUNT;
  const isDistanceEligible =
    isAmountEligible &&
    deliveryDistanceKm !== null &&
    deliveryDistanceKm <= maxEligibleDistanceKm;
  const isEligible = isAmountEligible && isDistanceEligible;

  let statusType: DeliveryEligibilityStatusType;
  let primaryMessage: string;
  let upgradeMessage: string | null = null;

  if (!isAmountEligible) {
    statusType = 'below_minimum';
    primaryMessage = `Minimum order amount is ₹80. Add ₹${amountToAddForMinimum} more to continue.`;
    if (deliveryDistanceKm !== null && amountToAddForDistance > amountToAddForMinimum) {
      upgradeMessage = `Add ₹${amountToAddForDistance} more to unlock delivery to your location.`;
    }
  } else if (deliveryDistanceKm === null) {
    statusType = 'location_required';
    primaryMessage =
      'Please allow GPS location or enter a verifiable delivery address to check delivery availability.';
  } else if (!isDistanceEligible) {
    statusType = 'outside_distance';
    primaryMessage = `Your location is outside the delivery area. Add ₹${amountToAddForDistance} more to your order to unlock the required delivery distance.`;
    upgradeMessage = `Add ₹${amountToAddForDistance} more to unlock delivery to your location.`;
  } else {
    statusType = 'eligible';
    primaryMessage = 'Delivery Available';
  }

  return {
    minimumOrder: MIN_ORDER_AMOUNT,
    orderAmount,
    deliveryDistanceKm,
    maxEligibleDistanceKm,
    requiredDistanceKm,
    requiredOrderAmount,
    amountToAddForMinimum,
    amountToAddForDistance,
    amountToAdd,
    isAmountEligible,
    isDistanceEligible,
    isEligible,
    statusType,
    primaryMessage,
    upgradeMessage,
  };
}
