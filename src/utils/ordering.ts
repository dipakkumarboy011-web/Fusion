import type {
  CartItem,
  CustomizationSelection,
  Dish,
  OrderRecord,
  OrderStage,
  PaymentMethodType,
  SavedAddress,
} from '../types/fusion.ts';
import {
  formatOrderDateIst,
  formatOrderTimeIst,
} from './restaurantHours.ts';

export const ORDER_STAGES: OrderStage[] = [
  'Order Placed',
  'Order Accepted',
  'Preparing Food',
  'Ready for Pickup',
  'Out for Delivery',
  'Delivered',
];

export function dishRequiresPortion(
  dish: Pick<Dish, 'halfPrice' | 'fullPrice' | 'requiresPortionSelection'>
): boolean {
  return Boolean(
    dish.requiresPortionSelection ||
      (typeof dish.halfPrice === 'number' && typeof dish.fullPrice === 'number')
  );
}

export function validateDishAddToCartSelection(
  dish: Pick<Dish, 'halfPrice' | 'fullPrice' | 'requiresPortionSelection'>,
  customization: CustomizationSelection
): { valid: boolean; error?: string } {
  if (dishRequiresPortion(dish) && !customization.portion) {
    return { valid: false, error: 'Select Half or Full' };
  }
  return { valid: true };
}

export function getCartItemKey(
  dishId: string,
  customization: CustomizationSelection
): string {
  return JSON.stringify({
    dishId,
    portion: customization.portion || '',
    spice: customization.spiceLevel || '',
    cheese: Boolean(customization.extraCheese),
    addons: (customization.selectedAddons || []).map((a) => a.id).sort(),
    notes: (customization.specialInstructions || '').trim(),
  });
}

export function calculateItemUnitPrice(
  dish: Pick<Dish, 'price' | 'halfPrice' | 'fullPrice' | 'customizationConfig'>,
  customization: CustomizationSelection
): number {
  let total = dish.price;
  if (customization.portion === 'Half' && typeof dish.halfPrice === 'number') {
    total = dish.halfPrice;
  } else if (
    customization.portion === 'Full' &&
    typeof dish.fullPrice === 'number'
  ) {
    total = dish.fullPrice;
  }
  if (
    dish.customizationConfig.allowExtraCheese &&
    customization.extraCheese &&
    dish.customizationConfig.extraCheesePrice
  ) {
    total += dish.customizationConfig.extraCheesePrice;
  }
  if (customization.selectedAddons && customization.selectedAddons.length > 0) {
    for (const addon of customization.selectedAddons) {
      total += addon.price;
    }
  }
  return Math.round(total);
}

export function formatCustomizationSummary(customization: CustomizationSelection): string {
  const parts: string[] = [];
  if (customization.portion) {
    parts.push(customization.portion);
  }
  if (customization.spiceLevel) {
    parts.push(`Spice: ${customization.spiceLevel}`);
  }
  if (customization.extraCheese) {
    parts.push('Extra Cheese');
  }
  if (customization.selectedAddons && customization.selectedAddons.length > 0) {
    parts.push(customization.selectedAddons.map((a) => a.name).join(', '));
  }
  if (customization.specialInstructions?.trim()) {
    parts.push(`Note: "${customization.specialInstructions.trim()}"`);
  }
  return parts.join(' · ');
}

export interface CartCalculationResult {
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  discount: number;
  total: number;
  amountToFreeDelivery: number;
}

export function calculateCartTotals(
  items: CartItem[],
  _defaultDeliveryFee = 0,
  _freeDeliveryThreshold = 0,
  _taxRatePercent = 0,
  discountAmount = 0
): CartCalculationResult {
  const itemCount = items.reduce((acc, item) => acc + item.quantity, 0);
  const subtotal = items.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0);

  if (itemCount === 0 || subtotal === 0) {
    return {
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      tax: 0,
      discount: 0,
      total: 0,
      amountToFreeDelivery: 0,
    };
  }

  const deliveryFee = 0;
  const tax = 0;
  const discount = Math.min(subtotal, Math.max(0, Math.round(discountAmount)));
  const total = Math.max(0, subtotal - discount);

  return {
    itemCount,
    subtotal,
    deliveryFee,
    tax,
    discount,
    total,
    amountToFreeDelivery: 0,
  };
}

/**
 * Extracts a realistic delivery time in minutes from a dish prepTimeMinutes
 * or restaurant deliveryEstimate string (e.g. "25-30 min" -> 30, "35-45 min" -> 40).
 */
export function parseDeliveryMinutes(
  estimateStr?: string,
  fallbackMinutes = 30
): number {
  if (!estimateStr) return fallbackMinutes;
  const matches = estimateStr.match(/\d+/g);
  if (!matches || matches.length === 0) return fallbackMinutes;
  if (matches.length >= 2) {
    const first = parseInt(matches[0], 10);
    const second = parseInt(matches[1], 10);
    if (!Number.isNaN(first) && !Number.isNaN(second)) {
      return Math.round((first + second) / 2 / 5) * 5 || second;
    }
  }
  const single = parseInt(matches[0], 10);
  return !Number.isNaN(single) && single > 0 ? single : fallbackMinutes;
}

export interface DirectWhatsAppOrderInput {
  orderId?: string;
  customerName: string;
  items: {
    name: string;
    quantity: number;
    unitPrice: number;
    customizationSummary?: string;
  }[];
  addressText: string;
  lat?: number;
  lng?: number;
  specialInstructions?: string;
  estimatedDeliveryMinutes?: number;
  totalOverride?: number;
}

/**
 * Generates the simple, natural Hinglish WhatsApp Direct Order message
 * dynamically from the customer's actual dish selection, name, and address.
 */
export function generateDirectWhatsAppMessage(
  input: DirectWhatsAppOrderInput
): string {
  const cleanName = input.customerName.trim() || 'Guest Customer';
  const cleanAddress = input.addressText.trim() || 'Address provided on chat';
  const totalItems = input.items.reduce((sum, item) => sum + item.quantity, 0);
  const itemsTotal = input.items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );
  const finalTotal =
    typeof input.totalOverride === 'number' ? input.totalOverride : itemsTotal;
  const deliveryMins =
    input.estimatedDeliveryMinutes && input.estimatedDeliveryMinutes > 0
      ? input.estimatedDeliveryMinutes
      : 30;

  const lines: string[] = [
    '🍽️ FUSION - NEW ORDER',
    '',
    `Customer (Naam): ${cleanName}`,
  ];

  if (input.orderId) {
    lines.push(`Order ID: #${input.orderId}`);
  }

  lines.push('');
  lines.push('Order Details (Khana):');
  lines.push('');

  input.items.forEach((item, idx) => {
    const lineTotal = item.unitPrice * item.quantity;
    const customNote = item.customizationSummary?.trim()
      ? ` (${item.customizationSummary.trim()})`
      : '';
    lines.push(
      `${idx + 1}. ${item.name}${customNote} × ${item.quantity} = ₹${lineTotal}`
    );
  });

  lines.push('');
  lines.push(`Total Items: ${totalItems}`);
  lines.push(`Total: ₹${finalTotal}`);
  lines.push('');
  lines.push(`Delivery Address: ${cleanAddress}`);
  if (
    typeof input.lat === 'number' &&
    typeof input.lng === 'number' &&
    !Number.isNaN(input.lat) &&
    !Number.isNaN(input.lng)
  ) {
    lines.push(
      `Google Maps Location: https://www.google.com/maps?q=${input.lat},${input.lng}`
    );
  }

  if (input.specialInstructions?.trim()) {
    lines.push('');
    lines.push(`Special Instructions: ${input.specialInstructions.trim()}`);
  }

  lines.push('');
  lines.push(`Estimated Delivery: ${deliveryMins} minutes`);
  lines.push('');
  lines.push('Order Status: New Order');
  lines.push('');
  lines.push('Thank you for choosing Fusion! ❤️');

  return lines.join('\n');
}

export interface WhatsAppOrderMessageInput {
  orderId?: string;
  customerName: string;
  customerPhone?: string;
  items: {
    name: string;
    quantity: number;
    unitPrice: number;
    customizationSummary?: string;
  }[];
  address: Pick<
    SavedAddress,
    'houseDetails' | 'streetLocality' | 'landmark' | 'city' | 'pinCode' | 'label'
  > & {
    formattedAddress?: string;
    lat?: number;
    lng?: number;
  };
  deliveryDistanceKm?: number | null;
  specialInstructions?: string;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  discount?: number;
  total: number;
  paymentMethod: PaymentMethodType;
  estimatedDeliveryMinutes?: number;
  orderDate?: Date | string;
}

export function formatOrderDateTimeEn(dateInput?: Date | string): string {
  return `${formatOrderDateIst(dateInput)}, ${formatOrderTimeIst(dateInput)}`;
}

export function generateUniqueOrderId(nowMs: number = Date.now()): string {
  const timePart = String(nowMs).slice(-4);
  const randPart = String(Math.floor(10 + Math.random() * 90));
  return `FSN-${timePart}${randPart}`;
}

function isValidCustomerPhoneForMessage(phone?: string): boolean {
  const trimmed = (phone || '').trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower === 'not provided' ||
    lower === 'not required (direct order)' ||
    lower === 'n/a' ||
    lower === 'none' ||
    lower.includes('[phone')
  ) {
    return false;
  }
  return /[0-9]{7,}/.test(trimmed);
}

export function generateWhatsAppOrderMessage(input: WhatsAppOrderMessageInput): string {
  const fullAddress =
    input.address.formattedAddress?.trim() ||
    [
      input.address.houseDetails?.trim(),
      input.address.streetLocality?.trim(),
      input.address.city?.trim()
        ? `${input.address.city.trim()}${
            input.address.pinCode?.trim() ? ` - ${input.address.pinCode.trim()}` : ''
          }`
        : '',
    ]
      .filter(Boolean)
      .join(', ');

  const isOnlinePayment =
    input.paymentMethod === 'Online Payment (UPI)' ||
    input.paymentMethod === 'UPI Instant Pay';

  const resolvedOrderId =
    input.orderId && input.orderId.trim() && input.orderId.trim() !== 'NEW'
      ? input.orderId.trim()
      : generateUniqueOrderId();

  const resolvedCustomerName = input.customerName.trim() || 'Valued Customer';
  const orderDateStr = formatOrderDateIst(input.orderDate);
  const orderTimeStr = formatOrderTimeIst(input.orderDate);

  const lines: string[] = [];

  if (isOnlinePayment) {
    lines.push('ONLINE PAYMENT');
    lines.push('');
    lines.push('Hello Fusion Restaurant Team,');
    lines.push('');
    lines.push(
      'Sir, I have completed the online payment. Could you please review the attached payment screenshot and verify the transaction?'
    );
    lines.push('');
    lines.push('Please find my order details below.');
  } else {
    lines.push('CASH ON DELIVERY');
    lines.push('');
    lines.push('Hello Fusion Restaurant Team,');
    lines.push('');
    lines.push(
      'I would like to place the following order with Cash on Delivery.'
    );
  }

  lines.push('');
  lines.push('CUSTOMER DETAILS');
  lines.push('');
  lines.push(`- Customer Name: ${resolvedCustomerName}`);
  lines.push(`- Order ID: ${resolvedOrderId}`);
  lines.push(`- Order Date: ${orderDateStr}`);
  lines.push(`- Order Time: ${orderTimeStr}`);
  if (isValidCustomerPhoneForMessage(input.customerPhone)) {
    lines.push(`- Contact Number: ${input.customerPhone!.trim()}`);
  }

  lines.push('');
  lines.push('ORDER DETAILS');
  lines.push('');
  input.items.forEach((item) => {
    const lineTotal = item.unitPrice * item.quantity;
    const customPart = item.customizationSummary?.trim()
      ? ` (${item.customizationSummary.trim()})`
      : '';
    lines.push(`- ${item.name}${customPart} × ${item.quantity} – ₹${lineTotal}`);
  });

  lines.push('');
  lines.push('ORDER SUMMARY');
  lines.push('');
  if (input.discount && input.discount > 0) {
    lines.push(`- Item Subtotal: ₹${input.subtotal}`);
    lines.push(`- Discount: -₹${input.discount}`);
  }
  lines.push(`- Total Food Amount: ₹${input.total}`);

  lines.push('');
  lines.push('DELIVERY ADDRESS');
  lines.push(fullAddress || 'Address provided during checkout');
  if (input.address.landmark?.trim()) {
    lines.push(`Landmark: ${input.address.landmark.trim()}`);
  }
  if (
    typeof input.address.lat === 'number' &&
    typeof input.address.lng === 'number' &&
    Number.isFinite(input.address.lat) &&
    Number.isFinite(input.address.lng) &&
    !(Math.abs(input.address.lat) < 1e-6 && Math.abs(input.address.lng) < 1e-6)
  ) {
    lines.push(
      `Google Maps Location: https://www.google.com/maps?q=${input.address.lat.toFixed(
        6
      )},${input.address.lng.toFixed(6)}`
    );
  }
  if (
    typeof input.deliveryDistanceKm === 'number' &&
    Number.isFinite(input.deliveryDistanceKm)
  ) {
    const roundedDist = Math.round(input.deliveryDistanceKm * 10) / 10;
    const distStr = Number.isInteger(roundedDist)
      ? `${roundedDist} KM`
      : `${roundedDist.toFixed(1)} KM`;
    lines.push(`Delivery Distance: ${distStr}`);
  }

  if (input.specialInstructions?.trim()) {
    lines.push('');
    lines.push(`Special Instructions: ${input.specialInstructions.trim()}`);
  }

  lines.push('');
  if (isOnlinePayment) {
    lines.push('PAYMENT STATUS: PENDING VERIFICATION');
    lines.push('');
    lines.push(
      'I will attach my payment screenshot in this WhatsApp chat for verification.'
    );
    lines.push('');
    lines.push('Thank you.');
  } else {
    lines.push('Please confirm my order.');
    lines.push('');
    lines.push('Thank you.');
  }

  return lines.join('\n');
}

/**
 * Normalizes a WhatsApp phone number so Indian 10-digit numbers (e.g. 9876543210 or 09876543210)
 * automatically receive the '91' country code required by wa.me and api.whatsapp.com.
 */
export function normalizeWhatsAppNumber(rawWhatsappNumber: string): string {
  let digits = (rawWhatsappNumber || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = `91${digits.slice(1)}`;
  } else if (digits.length === 10) {
    digits = `91${digits}`;
  }
  return digits.length >= 10 ? digits : '';
}

export function formatDisplayWhatsAppNumber(rawWhatsappNumber: string): string {
  const normalized = normalizeWhatsAppNumber(rawWhatsappNumber);
  if (!normalized) return '';
  if (normalized.length === 12 && normalized.startsWith('91')) {
    return `+91 ${normalized.slice(2, 7)} ${normalized.slice(7)}`;
  }
  return `+${normalized}`;
}

export function buildWhatsAppClickToChatUrl(
  rawWhatsappNumber: string,
  message: string
): string {
  const digitsOnly = normalizeWhatsAppNumber(rawWhatsappNumber);
  const encodedMessage = encodeURIComponent(message);
  if (!digitsOnly) {
    return `https://api.whatsapp.com/send?text=${encodedMessage}`;
  }
  return `https://wa.me/${digitsOnly}?text=${encodedMessage}`;
}

export function buildWhatsAppApiSendUrl(
  rawWhatsappNumber: string,
  message: string
): string {
  const digitsOnly = normalizeWhatsAppNumber(rawWhatsappNumber);
  const encodedMessage = encodeURIComponent(message);
  if (!digitsOnly) {
    return `https://api.whatsapp.com/send?text=${encodedMessage}`;
  }
  return `https://api.whatsapp.com/send?phone=${digitsOnly}&text=${encodedMessage}`;
}

export const OFFICIAL_PRIMARY_WHATSAPP_NUMBER = '919664253541';
export const OFFICIAL_SECONDARY_WHATSAPP_NUMBER = '918678819788';

/**
 * Alternates consecutive customer orders evenly between the primary restaurant
 * WhatsApp number (919664253541) and the secondary WhatsApp number (+91 86788 19788).
 */
export function selectNextAlternatingWhatsAppNumber(
  sequenceIndex: number,
  primaryRaw: string = OFFICIAL_PRIMARY_WHATSAPP_NUMBER,
  secondaryRaw: string = OFFICIAL_SECONDARY_WHATSAPP_NUMBER
): {
  whatsappNumber: string;
  nextSequenceIndex: number;
  slot: 'primary' | 'secondary';
} {
  const primary =
    normalizeWhatsAppNumber(primaryRaw) || OFFICIAL_PRIMARY_WHATSAPP_NUMBER;
  const secondary =
    normalizeWhatsAppNumber(secondaryRaw) || OFFICIAL_SECONDARY_WHATSAPP_NUMBER;
  const safeIndex =
    Number.isFinite(sequenceIndex) && sequenceIndex >= 0
      ? Math.floor(sequenceIndex)
      : 0;
  const usePrimary = safeIndex % 2 === 0;
  return {
    whatsappNumber: usePrimary ? primary : secondary,
    nextSequenceIndex: safeIndex + 1,
    slot: usePrimary ? 'primary' : 'secondary',
  };
}

export interface AddressValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

/**
 * Multilingual, inclusive address validation.
 * Supports Hindi, English, Hinglish, or any regional script.
 * Phone number and 6-digit PIN code are optional so customers are never blocked.
 */
export function validateIndianAddress(input: {
  recipientName?: string;
  phone?: string;
  houseDetails?: string;
  streetLocality?: string;
  city?: string;
  pinCode?: string;
  formattedAddress?: string;
}): AddressValidationResult {
  const errors: Record<string, string> = {};

  if (!input.recipientName || input.recipientName.trim().length < 1) {
    errors.recipientName = 'Please enter your full name.';
  }

  const combinedAddress = [
    input.formattedAddress?.trim(),
    input.houseDetails?.trim(),
    input.streetLocality?.trim(),
  ]
    .filter(Boolean)
    .join(', ');

  if (!combinedAddress || combinedAddress.length < 3) {
    errors.streetLocality = 'Please enter your delivery address.';
  }

  // Only validate phone if the customer actually typed one
  if (input.phone && input.phone.trim().length > 0 && input.phone.trim() !== 'Not provided') {
    const cleanPhone = input.phone.replace(/[\s\-+()]/g, '');
    if (cleanPhone.length > 0 && !/^(91)?\d{10}$/.test(cleanPhone)) {
      errors.phone = 'Enter a valid 10-digit mobile number or leave blank.';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function getStageIndex(stage: OrderStage): number {
  if (stage === 'Rejected') return -1;
  return ORDER_STAGES.indexOf(stage);
}

export interface ParsedVoiceOrderResult {
  matchedItems: {
    dish: Dish;
    quantity: number;
  }[];
  specialInstructions: string;
  rawTranscript: string;
}

const HINDI_DISH_SYNONYMS: Record<string, string[]> = {
  'butter-chicken': [
    'butter chicken',
    'batar chikan',
    'murgh makhani',
    'बटर चिकन',
    'मुर्ग मखनी',
    'chikan',
    'chicken curry',
  ],
  'butter-paneer': [
    'butter paneer',
    'paneer butter masala',
    'paneer makhani',
    'बटर पनीर',
    'पनीर मखनी',
    'पनीर बटर मसाला',
  ],
  'extra-cheese-naan': [
    'extra cheese naan',
    'cheese naan',
    'garlic naan',
    'naan',
    'चीज नान',
    'चीज़ नान',
    'नान',
    'एक्स्ट्रा चीज नान',
  ],
  'masala-biryani': [
    'masala biryani',
    'biryani',
    'dum biryani',
    'hyderabadi biryani',
    'मसाला बिरयानी',
    'बिरयानी',
  ],
  'paneer-tikka': [
    'paneer tikka',
    'tikka paneer',
    'पनीर टिक्का',
  ],
  'tandoori-chicken': [
    'tandoori chicken',
    'tandoori',
    'तंदूरी चिकन',
    'तंदूरी',
  ],
  'dal-makhani': [
    'dal makhani',
    'daal makhani',
    'dal',
    'दाल मखनी',
    'दाल',
  ],
  'chicken-tikka': [
    'chicken tikka',
    'murgh tikka',
    'चिकन टिक्का',
  ],
  'indian-thali': [
    'indian thali',
    'maharaja thali',
    'thali',
    'थाली',
    'इंडियन थाली',
  ],
  'gulab-jamun': [
    'gulab jamun',
    'jamun',
    'sweet',
    'mithai',
    'गुलाब जामुन',
    'मिठाई',
  ],
  'samosa-platter': [
    'samosa',
    'samosa platter',
    'समोसा',
  ],
  'mango-lassi': [
    'mango lassi',
    'lassi',
    'मैंगो लस्सी',
    'लस्सी',
  ],
};

const NUMBER_WORD_MAP: Record<string, number> = {
  ek: 1,
  एक: 1,
  one: 1,
  a: 1,
  an: 1,
  single: 1,
  '1': 1,
  '१': 1,
  do: 2,
  दो: 2,
  two: 2,
  double: 2,
  '2': 2,
  '२': 2,
  teen: 3,
  तीन: 3,
  three: 3,
  '3': 3,
  '३': 3,
  char: 4,
  chaar: 4,
  चार: 4,
  four: 4,
  '4': 4,
  '४': 4,
  paanch: 5,
  panch: 5,
  पांच: 5,
  पाँच: 5,
  five: 5,
  '5': 5,
  '५': 5,
  chhah: 6,
  cheh: 6,
  छह: 6,
  six: 6,
  '6': 6,
};

/**
 * Parses Hindi, Hinglish, or English spoken orders like
 * "Mujhe ek Butter Chicken chahiye" or "दो बटर पनीर और एक नान कम तीखा"
 */
export function parseVoiceOrderCommand(
  transcript: string,
  dishes: Dish[]
): ParsedVoiceOrderResult {
  const normalized = (transcript || '').toLowerCase().trim();
  if (!normalized) {
    return { matchedItems: [], specialInstructions: '', rawTranscript: transcript };
  }

  const matchedItems: { dish: Dish; quantity: number }[] = [];

  // Sort dishes so longer specific names (like "extra cheese naan", "paneer tikka") match before shorter substrings
  const sortedDishes = [...dishes].sort((a, b) => b.name.length - a.name.length);
  let workingText = normalized;

  for (const dish of sortedDishes) {
    const synonyms = [
      dish.name.toLowerCase(),
      ...(HINDI_DISH_SYNONYMS[dish.id] || []),
    ].sort((a, b) => b.length - a.length);

    for (const phrase of synonyms) {
      const idx = workingText.indexOf(phrase);
      if (idx !== -1) {
        // Inspect up to 25 chars before the dish phrase to extract quantity
        const prefix = workingText.slice(Math.max(0, idx - 25), idx).trim();
        const prefixTokens = prefix.split(/[\s,]+/).filter(Boolean);
        let qty = 1;

        for (let i = prefixTokens.length - 1; i >= 0; i--) {
          const tok = prefixTokens[i];
          if (tok === 'plate' || tok === 'plates' || tok === 'प्लेट') continue;
          if (NUMBER_WORD_MAP[tok] !== undefined) {
            qty = NUMBER_WORD_MAP[tok];
            break;
          }
          const parsedInt = parseInt(tok, 10);
          if (!Number.isNaN(parsedInt) && parsedInt > 0 && parsedInt <= 20) {
            qty = parsedInt;
            break;
          }
        }

        // Also check immediately after the dish phrase (e.g. "Butter Chicken 2 plate")
        if (qty === 1) {
          const suffix = workingText
            .slice(idx + phrase.length, idx + phrase.length + 18)
            .trim();
          const suffixTokens = suffix.split(/[\s,]+/).filter(Boolean);
          for (const tok of suffixTokens) {
            if (NUMBER_WORD_MAP[tok] !== undefined) {
              qty = NUMBER_WORD_MAP[tok];
              break;
            }
          }
        }

        matchedItems.push({ dish, quantity: qty });
        // Mask out matched phrase so substrings don't double-match
        workingText =
          workingText.slice(0, idx) +
          ' '.repeat(phrase.length) +
          workingText.slice(idx + phrase.length);
        break;
      }
    }
  }

  const instructions: string[] = [];
  if (
    normalized.includes('kam teekha') ||
    normalized.includes('kam tikha') ||
    normalized.includes('less spicy') ||
    normalized.includes('mild') ||
    normalized.includes('कम तीखा') ||
    normalized.includes('कम मिर्ची')
  ) {
    instructions.push('Less spicy (कम तीखा)');
  }
  if (
    normalized.includes('zyada teekha') ||
    normalized.includes('extra spicy') ||
    normalized.includes('spicy') ||
    normalized.includes('ज्यादा तीखा') ||
    normalized.includes('चटपटा')
  ) {
    instructions.push('Extra spicy (चटपटा)');
  }

  return {
    matchedItems,
    specialInstructions: instructions.join(', '),
    rawTranscript: transcript,
  };
}

export interface CustomerOrderHistoryStats {
  totalOrders: number;
  totalSpent: number;
  favouriteDishes: {
    dish: Dish;
    totalQuantity: number;
    orderCount: number;
  }[];
}

/**
 * Computes customer order statistics and favourite dishes strictly
 * from actual order history (never invents preferences).
 */
export function computeCustomerOrderStats(
  orders: OrderRecord[],
  dishes: Dish[]
): CustomerOrderHistoryStats {
  const totalOrders = orders.length;
  const totalSpent = orders.reduce((sum, ord) => sum + (ord.total || 0), 0);

  const tally = new Map<
    string,
    { dishId: string; dishName: string; totalQuantity: number; orderCount: number }
  >();

  for (const order of orders) {
    const seenInOrder = new Set<string>();
    for (const item of order.items || []) {
      const key = item.dishId || item.dishName.toLowerCase();
      const existing = tally.get(key) || {
        dishId: item.dishId,
        dishName: item.dishName,
        totalQuantity: 0,
        orderCount: 0,
      };
      existing.totalQuantity += item.quantity;
      if (!seenInOrder.has(key)) {
        existing.orderCount += 1;
        seenInOrder.add(key);
      }
      tally.set(key, existing);
    }
  }

  const favouriteDishes: {
    dish: Dish;
    totalQuantity: number;
    orderCount: number;
  }[] = [];

  for (const entry of tally.values()) {
    const foundDish =
      dishes.find((d) => d.id === entry.dishId) ||
      dishes.find((d) => d.name.toLowerCase() === entry.dishName.toLowerCase());
    if (foundDish) {
      favouriteDishes.push({
        dish: foundDish,
        totalQuantity: entry.totalQuantity,
        orderCount: entry.orderCount,
      });
    }
  }

  favouriteDishes.sort((a, b) => b.totalQuantity - a.totalQuantity);

  return {
    totalOrders,
    totalSpent,
    favouriteDishes,
  };
}

export interface HeroFoodSlide {
  id: 'sandwich' | 'burger' | 'chowmein' | 'roll';
  title: string;
  image: string;
  mobileImage: string;
  tabletImage: string;
  desktopImage: string;
  alt: string;
  objectPositionClass: string;
  activeScaleClass: string;
  inactiveScaleClass: string;
}

export const HERO_SLIDE_INTERVAL_MS = 2000;

export const HERO_FOOD_SLIDES: HeroFoodSlide[] = [
  {
    id: 'sandwich',
    title: 'Footlong Sandwich',
    image: '/images/hero/fusion_hero_sub_clean_plate_1794330219804.jpg',
    mobileImage: '/images/hero/fusion_hero_sub_clean_plate_1794330219804.jpg',
    tabletImage: '/images/hero/hero_sub_tablet_1794477581138.jpg',
    desktopImage: '/images/hero/hero_sub_desktop_1794477613501.jpg',
    alt: 'Fusion Food signature stacked footlong artisan sub sandwich with melted cheddar, fresh tomatoes, crisp lettuce, red onions, pickles, and house sauce on a glossy dark reflective surface',
    objectPositionClass: 'object-[50%_38%] sm:object-[50%_46%] lg:object-[50%_48%]',
    activeScaleClass: 'scale-[1.04] translate-y-0 sm:scale-[1.01] lg:scale-100',
    inactiveScaleClass: 'scale-[1.09] translate-y-1 sm:scale-[1.05] lg:scale-[1.04]',
  },
  {
    id: 'burger',
    title: 'Premium Burger',
    image: '/images/hero/fusion_hero_burger_clean_plate_1794331841990.jpg',
    mobileImage: '/images/hero/fusion_hero_burger_clean_plate_1794331841990.jpg',
    tabletImage: '/images/hero/hero_burger_tablet_1794477582751.jpg',
    desktopImage: '/images/hero/hero_burger_desktop_1794477616512.jpg',
    alt: 'Fusion Food gourmet double-stacked artisan burger with toasted sesame brioche bun, melted aged cheddar, crisp lettuce, ripe tomatoes, pickles, and signature sauce on a glossy dark reflective surface',
    objectPositionClass: 'object-[50%_22%] sm:object-[50%_28%] lg:object-[50%_30%]',
    activeScaleClass:
      'scale-[0.95] translate-y-[6.5%] sm:scale-[0.94] sm:translate-y-[5.5%] lg:scale-[0.95] lg:translate-y-[4.5%]',
    inactiveScaleClass:
      'scale-[1.0] translate-y-[7.5%] sm:scale-[0.98] sm:translate-y-[6.5%] lg:scale-[0.99] lg:translate-y-[5.5%]',
  },
  {
    id: 'chowmein',
    title: 'Chinese Chowmein',
    image: '/images/hero/fusion_hero_chowmein_clean_plate_1794331843349.jpg',
    mobileImage: '/images/hero/fusion_hero_chowmein_clean_plate_1794331843349.jpg',
    tabletImage: '/images/hero/hero_chowmein_tablet_1794477585610.jpg',
    desktopImage: '/images/hero/hero_chowmein_desktop_1794477629566.jpg',
    alt: 'Fusion Food freshly wok-tossed Chinese Hakka Chowmein with glossy noodles, julienned bell peppers, spring onions, and savory glaze in a matte-black ceramic bowl on a glossy dark reflective surface',
    objectPositionClass: 'object-[50%_38%] sm:object-[50%_48%] lg:object-[50%_48%]',
    activeScaleClass: 'scale-[1.04] translate-y-0 sm:scale-[1.01] lg:scale-100',
    inactiveScaleClass: 'scale-[1.09] translate-y-1 sm:scale-[1.05] lg:scale-[1.04]',
  },
  {
    id: 'roll',
    title: 'Premium Food Roll',
    image: '/images/hero/fusion_hero_roll_clean_plate_1794331844196.jpg',
    mobileImage: '/images/hero/fusion_hero_roll_clean_plate_1794331844196.jpg',
    tabletImage: '/images/hero/hero_roll_tablet_1794477586520.jpg',
    desktopImage: '/images/hero/hero_roll_desktop_1794477618813.jpg',
    alt: 'Fusion Food Indian-style Kathi food roll in golden flaky Lachha Paratha generously filled with char-grilled paneer and tikka chunks, red onions, fresh coriander, and mint-tandoori drizzle on a glossy dark reflective surface',
    objectPositionClass: 'object-[50%_40%] sm:object-[50%_46%] lg:object-[50%_48%]',
    activeScaleClass: 'scale-[1.04] translate-y-0 sm:scale-[1.01] lg:scale-100',
    inactiveScaleClass: 'scale-[1.09] translate-y-1 sm:scale-[1.05] lg:scale-[1.04]',
  },
];

export function getNextHeroSlideIndex(
  currentIndex: number,
  totalSlides: number = HERO_FOOD_SLIDES.length
): number {
  if (totalSlides <= 0) return 0;
  return (currentIndex + 1) % totalSlides;
}

/**
 * 24-Hour Order History Retention Window (24 hours in milliseconds)
 */
export const ORDER_HISTORY_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Returns true if the order was placed within the last 24 hours.
 */
export function isOrderWithin24Hours(
  order: Pick<OrderRecord, 'createdAt'>,
  nowMs: number = Date.now()
): boolean {
  if (!order?.createdAt) return false;
  const createdMs = new Date(order.createdAt).getTime();
  if (Number.isNaN(createdMs)) return false;
  const elapsedMs = nowMs - createdMs;
  return elapsedMs < ORDER_HISTORY_TTL_MS;
}

/**
 * Filters out any orders older than 24 hours or permanently deleted from History, sorted newest first.
 */
export function pruneExpired24HourOrders(
  orders: OrderRecord[],
  nowMs: number = Date.now(),
  deletedIds?: Set<string> | string[]
): OrderRecord[] {
  if (!Array.isArray(orders)) return [];
  const deletedSet = deletedIds
    ? deletedIds instanceof Set
      ? deletedIds
      : new Set(deletedIds)
    : null;
  return orders
    .filter(
      (ord) =>
        !ord.hiddenFromHistory &&
        (!deletedSet || !deletedSet.has(ord.id)) &&
        isOrderWithin24Hours(ord, nowMs)
    )
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
}

/**
 * Computes a strictly isolated storage scope key per Gmail account or per Cookie Visitor ID
 * so that one user's orders, cart, and address are never visible to any other user.
 */
export function getUserStorageScopeKey(
  userEmail?: string | null,
  visitorId?: string | null
): string {
  const cleanEmail = (userEmail || '').trim().toLowerCase();
  if (cleanEmail) {
    return `gmail:${cleanEmail}`;
  }
  const cleanVisitor = (visitorId || '').trim();
  if (cleanVisitor) {
    return `visitor:${cleanVisitor}`;
  }
  return 'visitor:isolated_default';
}

export interface OrderAgeAndExpiryInfo {
  orderedAgoLabel: string;
  expiresInLabel: string;
  timeFormatted: string;
  remainingMs: number;
}

/**
 * Formats how long ago an order was placed and how much time remains before its 24-hour auto-deletion.
 */
export function formatOrderAgeAndExpiry(
  createdAt: string,
  nowMs: number = Date.now()
): OrderAgeAndExpiryInfo {
  const createdDate = new Date(createdAt);
  const createdMs = createdDate.getTime();
  if (Number.isNaN(createdMs)) {
    return {
      orderedAgoLabel: 'Just now',
      expiresInLabel: '24h 0m left',
      timeFormatted: '',
      remainingMs: ORDER_HISTORY_TTL_MS,
    };
  }

  const elapsedMs = Math.max(0, nowMs - createdMs);
  const remainingMs = Math.max(0, ORDER_HISTORY_TTL_MS - elapsedMs);

  const elapsedMins = Math.floor(elapsedMs / 60000);
  const elapsedHours = Math.floor(elapsedMins / 60);
  let orderedAgoLabel = 'Just now';
  if (elapsedHours > 0) {
    const remMins = elapsedMins % 60;
    orderedAgoLabel =
      remMins > 0 ? `${elapsedHours}h ${remMins}m ago` : `${elapsedHours}h ago`;
  } else if (elapsedMins > 0) {
    orderedAgoLabel = `${elapsedMins}m ago`;
  }

  const remainingTotalMins = Math.ceil(remainingMs / 60000);
  const remHours = Math.floor(remainingTotalMins / 60);
  const remMinutes = remainingTotalMins % 60;
  const expiresInLabel =
    remHours > 0
      ? `${remHours}h ${remMinutes}m left`
      : `${Math.max(1, remMinutes)}m left`;

  const timeFormatted = createdDate.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    orderedAgoLabel,
    expiresInLabel,
    timeFormatted,
    remainingMs,
  };
}

