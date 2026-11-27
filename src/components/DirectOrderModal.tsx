import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Plus,
  Minus,
  MapPin,
  Navigation,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  MessageSquare,
  Clock,
  Copy,
  Check,
  Edit3,
  ShoppingBag,
  Banknote,
  CreditCard,
  ExternalLink,
} from 'lucide-react';
import type {
  DeliveryDistanceRulesConfig,
  Dish,
  OrderRecord,
  PaymentMethodType,
  SavedAddress,
} from '../types/fusion.ts';
import { IMG_CHEESE_NAAN } from '../data/initialData.ts';
import {
  buildWhatsAppClickToChatUrl,
  formatDisplayWhatsAppNumber,
  generateWhatsAppOrderMessage,
  normalizeWhatsAppNumber,
  parseDeliveryMinutes,
} from '../utils/ordering.ts';
import { playOrderFeedbackTone } from '../utils/accessibilityAudio.ts';
import {
  MAX_GPS_DETECTION_SECONDS,
  detectDeliveryLocation,
  getGpsProgressWidthClass,
  isAdminRestaurantAddressPolluted,
  isValidGpsCoordinates,
  type GpsCoordinatePoint,
} from '../utils/gpsLocation.ts';
import { FoodImage } from './FoodImage.tsx';
import {
  DeliveryEligibilityCard,
  type DeliveryCheckResponse,
} from './DeliveryEligibilityCard.tsx';
import { UpiPaymentFlow } from './UpiPaymentFlow.tsx';
import { GoogleMapLocationPicker } from './GoogleMapLocationPicker.tsx';
import {
  ValidationReminderModal,
  type ValidationReminderState,
} from './ValidationReminderModal.tsx';

export interface DirectCustomerProfile {
  name: string;
  addressText: string;
  lat?: number;
  lng?: number;
  consentToSave: boolean;
}

interface DirectOrderModalProps {
  isOpen: boolean;
  initialDish: Dish | null;
  contextDishes?: Dish[];
  contextTitle?: string;
  whatsappNumber: string;
  upiId?: string;
  mapsApiKey?: string;
  deliveryDistanceConfig?: DeliveryDistanceRulesConfig;
  savedProfile: DirectCustomerProfile;
  savedAddresses: SavedAddress[];
  selectedSavedAddress: SavedAddress | null;
  authToken?: string | null;
  visitorId?: string;
  isRestaurantOpen?: boolean;
  closedNotice?: string;
  onSaveWhatsappNumber?: (newNumber: string) => void;
  onSaveProfile: (profile: DirectCustomerProfile) => void;
  onOrderCreated: (order: OrderRecord) => void;
  onAddToCart?: (dish: Dish, quantity: number) => void;
  onClose: () => void;
}

const QUICK_INSTRUCTION_CHIPS = [
  { id: 'less-spicy', label: 'Less Spicy', value: 'Less spicy' },
  { id: 'medium-spicy', label: 'Medium Spicy', value: 'Medium spicy' },
  { id: 'extra-spicy', label: 'Extra Spicy', value: 'Extra spicy' },
  { id: 'extra-butter', label: 'Extra Butter', value: 'Extra butter' },
];

export const DirectOrderModal: React.FC<DirectOrderModalProps> = ({
  isOpen,
  initialDish,
  contextDishes = [],
  contextTitle,
  whatsappNumber,
  upiId,
  mapsApiKey = '',
  deliveryDistanceConfig,
  savedProfile,
  savedAddresses,
  selectedSavedAddress,
  authToken,
  visitorId,
  isRestaurantOpen = true,
  closedNotice,
  onSaveWhatsappNumber,
  onSaveProfile,
  onOrderCreated,
  onAddToCart,
  onClose,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [activeDish, setActiveDish] = useState<Dish | null>(initialDish);
  const [quantity, setQuantity] = useState<number>(1);
  const [extraItems, setExtraItems] = useState<{ dish: Dish; quantity: number }[]>([]);
  const [specialInstructions, setSpecialInstructions] = useState<string>('');

  // Never load the private Admin restaurant address (H85J+MF6) or broken placeholders into customer state
  const cleanSavedAddresses = savedAddresses.filter(
    (addr) =>
      !isAdminRestaurantAddressPolluted(
        addr.formattedAddress || addr.streetLocality,
        addr.lat,
        addr.lng
      )
  );
  const cleanSelectedSavedAddress =
    selectedSavedAddress &&
    !isAdminRestaurantAddressPolluted(
      selectedSavedAddress.formattedAddress ||
        selectedSavedAddress.streetLocality,
      selectedSavedAddress.lat,
      selectedSavedAddress.lng
    )
      ? selectedSavedAddress
      : null;
  const cleanSavedProfileAddress = isAdminRestaurantAddressPolluted(
    savedProfile.addressText,
    savedProfile.lat,
    savedProfile.lng
  )
    ? ''
    : savedProfile.addressText || '';
  const cleanSavedProfileLat = isAdminRestaurantAddressPolluted(
    savedProfile.addressText,
    savedProfile.lat,
    savedProfile.lng
  )
    ? undefined
    : savedProfile.lat;
  const cleanSavedProfileLng = isAdminRestaurantAddressPolluted(
    savedProfile.addressText,
    savedProfile.lat,
    savedProfile.lng
  )
    ? undefined
    : savedProfile.lng;

  // Step 2: Name & Strictly Separated Customer Location States
  const [customerName, setCustomerName] = useState<string>(savedProfile.name || '');
  const [addressText, setAddressText] = useState<string>(
    cleanSavedProfileAddress ||
      cleanSelectedSavedAddress?.formattedAddress ||
      cleanSelectedSavedAddress?.streetLocality ||
      ''
  );
  // Customer's ACTUAL live GPS position from navigator.geolocation.getCurrentPosition()
  const [customerCurrentGPSLocation, setCustomerCurrentGPSLocation] = useState<
    (GpsCoordinatePoint & { formattedAddress?: string }) | null
  >(null);
  // Customer's SELECTED delivery pin coordinates (never seeded from Admin restaurant coordinates)
  const [detectedCoords, setDetectedCoords] = useState<{
    lat?: number;
    lng?: number;
  }>({
    lat: cleanSavedProfileLat ?? cleanSelectedSavedAddress?.lat,
    lng: cleanSavedProfileLng ?? cleanSelectedSavedAddress?.lng,
  });

  // Address Mode: 'saved' if customer already has a clean saved address, otherwise 'choose' | 'manual'
  const [addressMode, setAddressMode] = useState<'saved' | 'choose' | 'manual'>(
    cleanSavedProfileAddress || cleanSelectedSavedAddress ? 'saved' : 'choose'
  );
  const [showInlineMap, setShowInlineMap] = useState(true);
  const [locationConfirmed, setLocationConfirmed] = useState<boolean>(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [gpsSecondsLeft, setGpsSecondsLeft] = useState(MAX_GPS_DETECTION_SECONDS);
  const [gpsStatusMessage, setGpsStatusMessage] = useState<string | null>(null);
  const [iframeBlockedGps, setIframeBlockedGps] = useState(false);

  useEffect(() => {
    if (!isDetectingGps) {
      setGpsSecondsLeft(MAX_GPS_DETECTION_SECONDS);
      return;
    }
    setGpsSecondsLeft(MAX_GPS_DETECTION_SECONDS);
    const interval = window.setInterval(() => {
      setGpsSecondsLeft((prev) => (prev > 1 ? prev - 1 : 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isDetectingGps]);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [consentToSave, setConsentToSave] = useState<boolean>(true);
  const [step2Error, setStep2Error] = useState<string | null>(null);
  const [deliveryCheck, setDeliveryCheck] =
    useState<DeliveryCheckResponse | null>(null);
  const [checkingDelivery, setCheckingDelivery] = useState(false);

  // Step 3: Payment Method, Submission & Admin Redirect WhatsApp Number state
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodType>('Cash on Delivery');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step3Error, setStep3Error] = useState<string | null>(null);
  const [validationReminder, setValidationReminder] =
    useState<ValidationReminderState | null>(null);
  const [clientOrderKey, setClientOrderKey] = useState<string>(
    () => `dir_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  );
  const [submittedOrder, setSubmittedOrder] = useState<{
    order: OrderRecord;
    whatsappUrl: string;
    whatsappMessage: string;
  } | null>(null);
  const [upiCreatedOrder, setUpiCreatedOrder] = useState<OrderRecord | null>(
    null
  );
  const [copiedMessage, setCopiedMessage] = useState(false);

  const [savedAdminNumber, setSavedAdminNumber] = useState<string>(() => {
    try {
      const localNum =
        localStorage.getItem('fusion_admin_whatsapp_number_v1') || '';
      return normalizeWhatsAppNumber(localNum || whatsappNumber);
    } catch {
      return normalizeWhatsAppNumber(whatsappNumber);
    }
  });
  const [adminNumberInput, setAdminNumberInput] = useState<string>(() => {
    const norm = normalizeWhatsAppNumber(whatsappNumber);
    if (norm.length === 12 && norm.startsWith('91')) {
      return norm.slice(2);
    }
    return norm;
  });
  const [isEditingAdminNumber, setIsEditingAdminNumber] = useState<boolean>(
    () => !normalizeWhatsAppNumber(whatsappNumber)
  );
  const [adminNumberError, setAdminNumberError] = useState<string | null>(null);
  const [adminNumberSavedBanner, setAdminNumberSavedBanner] =
    useState<boolean>(false);

  useEffect(() => {
    const incomingNorm = normalizeWhatsAppNumber(whatsappNumber);
    if (incomingNorm) {
      setSavedAdminNumber(incomingNorm);
      setAdminNumberInput(
        incomingNorm.length === 12 && incomingNorm.startsWith('91')
          ? incomingNorm.slice(2)
          : incomingNorm
      );
      setIsEditingAdminNumber(false);
    }
  }, [whatsappNumber]);

  // Sync when modal opens with a new dish
  useEffect(() => {
    if (isOpen && initialDish) {
      setStep(1);
      setActiveDish(initialDish);
      setQuantity(1);
      setExtraItems([]);
      setSpecialInstructions('');
      setSubmittedOrder(null);
      setUpiCreatedOrder(null);
      setPaymentMethod('Cash on Delivery');
      setStep2Error(null);
      setStep3Error(null);
      setValidationReminder(null);
      setClientOrderKey(
        `dir_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
      );
      setGpsError(null);
      setGpsStatusMessage(null);
      setAdminNumberError(null);

      let currentSavedNum = normalizeWhatsAppNumber(whatsappNumber);
      try {
        const fromStorage =
          localStorage.getItem('fusion_admin_whatsapp_number_v1') || '';
        if (normalizeWhatsAppNumber(fromStorage)) {
          currentSavedNum = normalizeWhatsAppNumber(fromStorage);
        }
      } catch {
        // ignore
      }
      setSavedAdminNumber(currentSavedNum);
      if (currentSavedNum) {
        setAdminNumberInput(
          currentSavedNum.length === 12 && currentSavedNum.startsWith('91')
            ? currentSavedNum.slice(2)
            : currentSavedNum
        );
        setIsEditingAdminNumber(false);
      } else {
        setIsEditingAdminNumber(true);
      }

      const bestName =
        savedProfile.name ||
        cleanSelectedSavedAddress?.recipientName ||
        '';
      const bestAddress =
        cleanSavedProfileAddress ||
        cleanSelectedSavedAddress?.formattedAddress ||
        cleanSelectedSavedAddress?.streetLocality ||
        '';

      setCustomerName(bestName);
      setAddressText(bestAddress);
      const initLat = cleanSavedProfileLat ?? cleanSelectedSavedAddress?.lat;
      const initLng = cleanSavedProfileLng ?? cleanSelectedSavedAddress?.lng;
      setCustomerCurrentGPSLocation(null);
      setIframeBlockedGps(false);
      setDetectedCoords(
        isValidGpsCoordinates(initLat, initLng)
          ? { lat: initLat, lng: initLng }
          : {}
      );
      setLocationConfirmed(false);
      setDeliveryCheck(null);
      setShowInlineMap(true);
      setAddressMode(bestAddress ? 'saved' : 'choose');
    }
    // Only reset when the modal opens or a different dish is selected
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialDish?.id]);

  if (!isOpen || !activeDish) return null;

  const allOrderItems = [
    {
      dish: activeDish,
      quantity,
    },
    ...extraItems.filter((e) => e.dish.id !== activeDish.id && e.quantity > 0),
  ];

  const totalAmount = allOrderItems.reduce(
    (sum, i) => sum + i.dish.price * i.quantity,
    0
  );
  const estimatedDeliveryMinutes = parseDeliveryMinutes(
    activeDish.prepTimeMinutes,
    30
  );

  const effectiveCustomerPhone = (cleanSelectedSavedAddress?.phone || '').trim();

  const previewWhatsAppMessage = generateWhatsAppOrderMessage({
    orderId: submittedOrder?.order.id,
    customerName: customerName.trim() || 'Valued Customer',
    customerPhone: effectiveCustomerPhone,
    items: allOrderItems.map((i) => ({
      name: i.dish.name,
      quantity: i.quantity,
      unitPrice: i.dish.price,
    })),
    address: {
      label: 'Home',
      houseDetails: '',
      streetLocality: addressText.trim() || 'Address pending',
      landmark: '',
      city: '',
      pinCode: '',
      formattedAddress: addressText.trim() || 'Address pending',
      lat: detectedCoords.lat ?? deliveryCheck?.resolvedCoords?.lat,
      lng: detectedCoords.lng ?? deliveryCheck?.resolvedCoords?.lng,
    },
    deliveryDistanceKm: deliveryCheck?.distanceKm ?? null,
    specialInstructions,
    subtotal: totalAmount,
    deliveryFee: 0,
    tax: 0,
    discount: 0,
    total: totalAmount,
    paymentMethod,
    orderDate: submittedOrder?.order.createdAt,
  });

  const effectiveAdminNumber =
    normalizeWhatsAppNumber(adminNumberInput) ||
    savedAdminNumber ||
    normalizeWhatsAppNumber(whatsappNumber);

  const liveWhatsAppClickUrl = buildWhatsAppClickToChatUrl(
    effectiveAdminNumber,
    submittedOrder?.whatsappMessage || previewWhatsAppMessage
  );

  const persistAdminWhatsappNumber = async (rawNum: string): Promise<string> => {
    const normalized = normalizeWhatsAppNumber(rawNum);
    if (!normalized) {
      setAdminNumberError(
        'Please enter a valid 10-digit WhatsApp number (e.g. 9876543210).'
      );
      return '';
    }
    setAdminNumberError(null);
    setSavedAdminNumber(normalized);
    setIsEditingAdminNumber(false);
    setAdminNumberSavedBanner(true);
    setTimeout(() => setAdminNumberSavedBanner(false), 3500);
    try {
      localStorage.setItem('fusion_admin_whatsapp_number_v1', normalized);
    } catch {
      // ignore
    }
    onSaveWhatsappNumber?.(normalized);
    try {
      await fetch('/api/settings/whatsapp-number', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ whatsappNumber: normalized }),
      });
    } catch {
      // ignore network error; localStorage is already saved
    }
    playOrderFeedbackTone('add');
    return normalized;
  };

  // Direct Device GPS Detection (strictly independent from Admin restaurant location)
  const handleDetectGpsLocation = async () => {
    playOrderFeedbackTone('tap');
    setGpsError(null);
    setIframeBlockedGps(false);
    setStep2Error(null);
    setIsDetectingGps(true);
    setGpsStatusMessage('Detecting your current GPS location...');

    const result = await detectDeliveryLocation({
      onProgress: (msg) => setGpsStatusMessage(msg),
    });

    setIsDetectingGps(false);

    if (result.ok && isValidGpsCoordinates(result.lat, result.lng)) {
      setCustomerCurrentGPSLocation({
        lat: result.lat,
        lng: result.lng,
        accuracyMeters: result.accuracyMeters,
        formattedAddress: result.formattedAddress,
      });
      setDetectedCoords({ lat: result.lat, lng: result.lng });
      setAddressText(result.formattedAddress);
      setAddressMode('manual');
      setShowInlineMap(true);
      setLocationConfirmed(false);
      const poorAccuracy =
        typeof result.accuracyMeters === 'number' && result.accuracyMeters > 100;
      if (result.isApproximate || poorAccuracy) {
        setGpsStatusMessage(null);
        setGpsError(
          poorAccuracy
            ? `GPS accuracy is ~${Math.round(
                result.accuracyMeters!
              )}m. Please adjust the marker on the map to your exact door, then tap "Confirm Location".`
            : result.statusMessage
        );
      } else {
        setGpsError(null);
        setGpsStatusMessage(
          `${result.statusMessage} — Review the marker and tap "Confirm Location".`
        );
      }
      playOrderFeedbackTone('add');
    } else {
      // NEVER copy Admin restaurant coordinates on GPS failure
      setCustomerCurrentGPSLocation(null);
      setIframeBlockedGps(Boolean(result.permissionBlockedByIframe));
      setGpsStatusMessage(null);
      setAddressMode('manual');
      setShowInlineMap(true);
      setLocationConfirmed(false);
      setGpsError(
        result.errorMessage ||
          'GPS permission denied or unavailable. Search your location or drop a pin on the map below.'
      );
    }
  };

  const isDeliveryEligible =
    Boolean(deliveryCheck?.eligible) && !checkingDelivery;
  const canProceedVerifiedLocation = isDeliveryEligible && locationConfirmed;

  const focusDirectField = (id: string) => {
    window.setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if ('focus' in el && typeof (el as HTMLElement).focus === 'function') {
          (el as HTMLElement).focus();
        }
      }
    }, 60);
  };

  const confirmDirectLocationQuick = () => {
    const resolved =
      detectedCoords.lat && detectedCoords.lng
        ? { lat: detectedCoords.lat, lng: detectedCoords.lng }
        : deliveryCheck?.resolvedCoords;
    if (resolved) {
      setDetectedCoords(resolved);
      setLocationConfirmed(true);
      setStep2Error(null);
      setGpsStatusMessage('Delivery location confirmed!');
    } else {
      setAddressMode('manual');
      setShowInlineMap(true);
      focusDirectField('direct-order-address-input');
    }
  };

  const submitConfirmedOrder = async (
    cleanName: string,
    cleanAddr: string,
    overridePaymentMethod: PaymentMethodType = 'Cash on Delivery'
  ): Promise<OrderRecord | null> => {
    if (!isRestaurantOpen) {
      const msg =
        closedNotice ||
        'Online ordering is currently unavailable. Ordering hours are 10:00 AM to 10:00 PM IST.';
      setStep3Error(msg);
      setValidationReminder({
        kind: 'closed',
        title: 'Online Ordering Closed',
        message: msg,
        actionLabel: 'Got It',
      });
      return null;
    }
    if (isSubmitting) return null;
    if (overridePaymentMethod === 'Cash on Delivery' && submittedOrder) {
      return submittedOrder.order;
    }
    if (overridePaymentMethod !== 'Cash on Delivery' && upiCreatedOrder) {
      return upiCreatedOrder;
    }

    const targetAdminNumber =
      savedAdminNumber || normalizeWhatsAppNumber(whatsappNumber) || '919664253541';

    setStep3Error(null);
    setIsSubmitting(true);
    playOrderFeedbackTone('success');

    const resolvedLat = detectedCoords.lat ?? deliveryCheck?.resolvedCoords?.lat;
    const resolvedLng = detectedCoords.lng ?? deliveryCheck?.resolvedCoords?.lng;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      if (visitorId) {
        headers['X-Visitor-Id'] = visitorId;
      }

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerName: cleanName,
          customerPhone: effectiveCustomerPhone,
          addressText: cleanAddr,
          adminWhatsappNumber: targetAdminNumber,
          visitorId,
          clientOrderKey: `${clientOrderKey}_${overridePaymentMethod}`,
          paymentMethod: overridePaymentMethod,
          items: allOrderItems.map((i) => ({
            dishId: i.dish.id,
            dishName: i.dish.name,
            isVeg: i.dish.isVeg,
            quantity: i.quantity,
            unitPrice: i.dish.price,
            image: i.dish.image,
          })),
          specialInstructions: specialInstructions.trim(),
          estimatedDeliveryMinutes,
          isDirectOrder: true,
          addressPayload: {
            recipientName: cleanName,
            streetLocality: cleanAddr,
            formattedAddress: cleanAddr,
            lat: resolvedLat,
            lng: resolvedLng,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.order) {
        const errMsg =
          data.error ||
          'Could not verify delivery eligibility. Please check minimum order (₹80) and address.';
        setStep3Error(errMsg);
        if (data.code === 'RESTAURANT_CLOSED') {
          setValidationReminder({
            kind: 'closed',
            title: 'Online Ordering Closed',
            message: errMsg,
            actionLabel: 'Got It',
          });
        }
        return null;
      }

      if (overridePaymentMethod === 'Cash on Delivery') {
        setSubmittedOrder({
          order: data.order,
          whatsappUrl: buildWhatsAppClickToChatUrl(
            targetAdminNumber,
            data.whatsappMessage || previewWhatsAppMessage
          ),
          whatsappMessage: data.whatsappMessage || previewWhatsAppMessage,
        });
      } else {
        setUpiCreatedOrder(data.order);
      }
      onOrderCreated(data.order);
      return data.order as OrderRecord;
    } catch {
      setStep3Error(
        'Could not connect to server to verify your order. Please try again.'
      );
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleProceedFromStep2 = () => {
    if (!isRestaurantOpen) {
      setValidationReminder({
        kind: 'closed',
        title: 'Online Ordering Closed',
        message:
          closedNotice ||
          'Online ordering is currently unavailable. Ordering hours are 10:00 AM to 10:00 PM IST.',
        actionLabel: 'Got It',
      });
      return;
    }

    const cleanName = customerName.trim();
    const cleanAddr = addressText.trim();

    if (!cleanName) {
      setStep2Error('Please enter your name to continue.');
      setStep(2);
      setValidationReminder({
        kind: 'name',
        title: 'Customer Name Required',
        message: 'Please enter your name to continue.',
        actionLabel: 'Enter Name',
        onAction: () => focusDirectField('direct-order-customer-name'),
      });
      return;
    }
    if (!cleanAddr || cleanAddr.length < 3) {
      setStep2Error('Please complete your delivery address.');
      setStep(2);
      setAddressMode('manual');
      setValidationReminder({
        kind: 'address',
        title: 'Delivery Address Required',
        message: 'Please complete your delivery address.',
        actionLabel: 'Enter Address',
        onAction: () => focusDirectField('direct-order-address-input'),
      });
      return;
    }
    if (!locationConfirmed) {
      setStep2Error('Please confirm your delivery location before continuing.');
      setStep(2);
      setValidationReminder({
        kind: 'location',
        title: 'Confirm Delivery Location',
        message: 'Please confirm your delivery location before continuing.',
        actionLabel: 'Confirm Location',
        onAction: () => confirmDirectLocationQuick(),
      });
      return;
    }
    if (deliveryCheck && !deliveryCheck.eligible) {
      setStep2Error(deliveryCheck.messageEn);
      setStep(2);
      setValidationReminder({
        kind: 'warning',
        title: 'Delivery Requirement',
        message: deliveryCheck.messageEn,
        actionLabel: 'Review Details',
      });
      return;
    }

    setStep2Error(null);
    playOrderFeedbackTone('add');

    if (consentToSave) {
      onSaveProfile({
        name: cleanName,
        addressText: cleanAddr,
        lat: detectedCoords.lat ?? deliveryCheck?.resolvedCoords?.lat,
        lng: detectedCoords.lng ?? deliveryCheck?.resolvedCoords?.lng,
        consentToSave: true,
      });
    }

    setStep(3);
  };

  const handleConfirmWhatsAppOrder = async (
    e?: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>
  ) => {
    if (!isRestaurantOpen) {
      e?.preventDefault();
      setValidationReminder({
        kind: 'closed',
        title: 'Online Ordering Closed',
        message:
          closedNotice ||
          'Online ordering is currently unavailable. Ordering hours are 10:00 AM to 10:00 PM IST.',
        actionLabel: 'Got It',
      });
      return;
    }
    const cleanName = customerName.trim();
    const cleanAddr = addressText.trim();
    if (!cleanName) {
      e?.preventDefault();
      setStep(2);
      setValidationReminder({
        kind: 'name',
        title: 'Customer Name Required',
        message: 'Please enter your name to continue.',
        actionLabel: 'Enter Name',
        onAction: () => focusDirectField('direct-order-customer-name'),
      });
      return;
    }
    if (!cleanAddr || cleanAddr.length < 3) {
      e?.preventDefault();
      setStep(2);
      setValidationReminder({
        kind: 'address',
        title: 'Delivery Address Required',
        message: 'Please complete your delivery address.',
        actionLabel: 'Enter Address',
        onAction: () => focusDirectField('direct-order-address-input'),
      });
      return;
    }
    if (!locationConfirmed) {
      e?.preventDefault();
      setStep(2);
      setValidationReminder({
        kind: 'location',
        title: 'Confirm Delivery Location',
        message: 'Please confirm your delivery location before continuing.',
        actionLabel: 'Confirm Location',
        onAction: () => confirmDirectLocationQuick(),
      });
      return;
    }
    if (!isDeliveryEligible) {
      e?.preventDefault();
      const msg =
        deliveryCheck?.messageEn ||
        'Please verify your delivery location and ₹80 minimum order amount first.';
      setStep3Error(msg);
      setValidationReminder({
        kind: 'warning',
        title: 'Delivery Requirement',
        message: msg,
        actionLabel: 'Review Details',
      });
      return;
    }

    let targetAdminNumber = savedAdminNumber;
    if (normalizeWhatsAppNumber(adminNumberInput)) {
      targetAdminNumber = await persistAdminWhatsappNumber(adminNumberInput);
    }

    if (!targetAdminNumber) {
      e?.preventDefault();
      setIsEditingAdminNumber(true);
      setAdminNumberError(
        'Please enter and save the 10-digit WhatsApp dispatch number above first.'
      );
      return;
    }

    if (consentToSave) {
      onSaveProfile({
        name: cleanName,
        addressText: cleanAddr,
        lat: detectedCoords.lat ?? deliveryCheck?.resolvedCoords?.lat,
        lng: detectedCoords.lng ?? deliveryCheck?.resolvedCoords?.lng,
        consentToSave: true,
      });
    }

    const order = await submitConfirmedOrder(
      cleanName,
      cleanAddr,
      'Cash on Delivery'
    );
    if (!order) {
      e?.preventDefault();
    }
  };

  const toggleQuickInstruction = (val: string) => {
    playOrderFeedbackTone('tap');
    setSpecialInstructions((prev) => {
      if (prev.toLowerCase().includes(val.toLowerCase())) {
        return prev
          .replace(new RegExp(val, 'gi'), '')
          .replace(/,\s*,/g, ',')
          .replace(/^,\s*|\s*,\s*$/g, '')
          .trim();
      }
      return prev ? `${prev}, ${val}` : val;
    });
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Express Food Order"
      >
        <motion.div
          initial={{ y: 36, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 36, opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className={`relative w-full max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col ${
            step === 3
              ? 'bg-white border-t sm:border border-[#E6DCD3] text-[#18110D]'
              : 'bg-[#160F0B] border-t sm:border border-[#F26522]/35 text-[#F9F4EF]'
          }`}
        >
          {/* TOP BAR: 3-STEP PROGRESS PILLS + CLOSE */}
          <div
            className={`px-4 sm:px-6 pt-4 pb-3 border-b flex items-center justify-between gap-2 ${
              step === 3
                ? 'bg-white border-[#EFE8E1]'
                : 'bg-[#1F1510] border-[#332219]'
            }`}
          >
            <div className="flex items-center gap-1.5 sm:gap-2">
              {[
                { num: 1, label: '1. Select Dish' },
                { num: 2, label: '2. Delivery Details' },
                { num: 3, label: '3. Payment & Place' },
              ].map((s) => {
                const isActive = step === s.num;
                const isDone =
                  step > s.num || Boolean(submittedOrder || upiCreatedOrder);
                return (
                  <button
                    key={s.num}
                    type="button"
                    onClick={() => {
                      if (s.num < step && !submittedOrder && !upiCreatedOrder) {
                        playOrderFeedbackTone('tap');
                        setStep(s.num as 1 | 2 | 3);
                      } else if (
                        s.num === 3 &&
                        step !== 3 &&
                        !submittedOrder &&
                        !upiCreatedOrder
                      ) {
                        handleProceedFromStep2();
                      }
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1 ${
                      isActive
                        ? 'bg-[#F26522] text-white shadow-sm'
                        : isDone
                        ? step === 3
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : step === 3
                        ? 'bg-[#FAF6F2] text-[#7D6859]'
                        : 'bg-[#281C15] text-[#9E8A78]'
                    }`}
                  >
                    {isDone ? <Check className="w-3 h-3" /> : null}
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close order modal"
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                step === 3
                  ? 'bg-[#FAF6F2] hover:bg-[#F3EAE2] border border-[#E6DCD3] text-[#5C493C]'
                  : 'bg-[#2A1D16] hover:bg-[#3A281E] text-[#E5D5C5]'
              }`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* BODY CONTENT */}
          <div
            className={`p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 ${
              step === 3 ? 'bg-[#FAF6F2]' : ''
            }`}
          >
            {/* ==================== ADMIN WHATSAPP REDIRECT NUMBER SAVER BAR (Hidden on clean white Step 3) ==================== */}
            {!submittedOrder && step !== 3 && (
              <div className="rounded-2xl bg-[#1A241E] border border-[#25D366]/40 p-3.5 space-y-2.5">
                {savedAdminNumber && !isEditingAdminNumber ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-full bg-[#25D366]/20 border border-[#25D366]/50 flex items-center justify-center text-[#25D366] shrink-0">
                        <MessageSquare className="w-3.5 h-3.5 fill-current" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] text-emerald-300 font-bold uppercase tracking-wider">
                          WhatsApp Dispatch Number
                        </p>
                        <p className="text-sm font-mono font-extrabold text-white truncate">
                          {formatDisplayWhatsAppNumber(savedAdminNumber)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playOrderFeedbackTone('tap');
                        setIsEditingAdminNumber(true);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#25D366]/20 hover:bg-[#25D366]/30 border border-[#25D366]/50 text-xs font-bold text-emerald-200 flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Change Number</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="admin-redirect-whatsapp-input"
                        className="text-xs sm:text-sm font-extrabold text-emerald-300 flex items-center gap-1.5"
                      >
                        <MessageSquare className="w-4 h-4 text-[#25D366] fill-current shrink-0" />
                        <span>Set WhatsApp Dispatch Number</span>
                      </label>
                      {savedAdminNumber && (
                        <button
                          type="button"
                          onClick={() => setIsEditingAdminNumber(false)}
                          className="text-[11px] text-[#C4B29F] hover:text-white underline"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-[#D6C5B5] leading-snug">
                      Enter the 10-digit WhatsApp number to receive automated order details:
                    </p>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <div className="flex-1 flex items-center rounded-xl bg-[#0F1712] border border-[#25D366]/50 px-3 py-2.5">
                        <span className="text-sm font-mono font-bold text-emerald-400 pr-2 border-r border-emerald-500/30 mr-2 select-none">
                          +91
                        </span>
                        <input
                          id="admin-redirect-whatsapp-input"
                          type="tel"
                          inputMode="numeric"
                          value={adminNumberInput}
                          onChange={(e) => {
                            setAdminNumberInput(e.target.value);
                            if (adminNumberError) setAdminNumberError(null);
                          }}
                          placeholder="10-digit WhatsApp number (e.g. 9876543210)"
                          className="w-full bg-transparent text-sm sm:text-base font-mono font-bold text-white placeholder-[#7D9485] focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void persistAdminWhatsappNumber(adminNumberInput)}
                        className="px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#2BE070] text-[#071A0E] font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 shrink-0 shadow-md"
                      >
                        <Check className="w-4 h-4 stroke-[2.5]" />
                        <span>Save Number</span>
                      </button>
                    </div>
                    {adminNumberError && (
                      <p className="text-xs font-bold text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded-xl px-3 py-2">
                        {adminNumberError}
                      </p>
                    )}
                  </div>
                )}
                {adminNumberSavedBanner && (
                  <p className="text-xs font-bold text-emerald-300 flex items-center gap-1 pt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      Number saved! Orders will redirect to{' '}
                      {formatDisplayWhatsAppNumber(savedAdminNumber)}.
                    </span>
                  </p>
                )}
              </div>
            )}

            {/* ==================== STEP 1: SELECT DISH ==================== */}
            {step === 1 && (
              <div className="space-y-5">
                {/* Context Switcher if opened from a Category or Restaurant Card */}
                {contextDishes.length > 1 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#F26522]">
                      {contextTitle || 'Select Dish'}:
                    </p>
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                      {contextDishes.map((d) => {
                        const selected = d.id === activeDish.id;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => {
                              playOrderFeedbackTone('tap');
                              setActiveDish(d);
                            }}
                            className={`flex items-center gap-2 px-3 py-2 rounded-2xl border text-left shrink-0 transition-all ${
                              selected
                                ? 'bg-[#F26522]/20 border-[#F26522] text-white shadow-md'
                                : 'bg-[#1F1510] border-[#332219] text-[#C4B29F] hover:border-[#52392B]'
                            }`}
                          >
                            <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0">
                              <FoodImage
                                src={d.image}
                                alt={d.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div>
                              <p className="text-xs font-bold leading-tight">{d.name}</p>
                              <p className="text-[11px] font-mono text-[#F26522] font-bold">
                                ₹{d.price}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Large Food Showcase Card */}
                <div className="bg-[#1F1510] border border-[#38261C] rounded-3xl p-4 flex flex-col sm:flex-row items-center gap-4 shadow-xl">
                  <div className="w-full sm:w-36 h-44 sm:h-36 rounded-2xl overflow-hidden shrink-0 relative border border-[#422D21]">
                    <FoodImage
                      src={activeDish.image}
                      alt={activeDish.name}
                      className="w-full h-full object-cover"
                    />
                    <span
                      className={`absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wider bg-black/80 backdrop-blur-sm ${
                        activeDish.isVeg
                          ? 'text-emerald-400 border border-emerald-500/40'
                          : 'text-red-400 border border-red-500/40'
                      }`}
                    >
                      {activeDish.isVeg ? '● VEG' : '▲ NON-VEG'}
                    </span>
                  </div>

                  <div className="flex-1 text-center sm:text-left space-y-2 w-full">
                    <div className="inline-flex items-center gap-1.5 text-xs text-[#C4B29F] bg-[#281C15] px-2.5 py-1 rounded-full">
                      <Clock className="w-3.5 h-3.5 text-[#F26522]" />
                      <span>
                        Delivery: ~{estimatedDeliveryMinutes} mins ({activeDish.restaurantName})
                      </span>
                    </div>

                    <h2 className="font-serif-display text-2xl sm:text-3xl font-bold text-white leading-tight">
                      {activeDish.name}
                    </h2>

                    <div className="flex items-baseline justify-center sm:justify-start gap-2 pt-1">
                      <span className="font-mono text-2xl sm:text-3xl font-extrabold text-[#F26522]">
                        ₹{activeDish.price * quantity}
                      </span>
                      {quantity > 1 && (
                        <span className="text-xs text-[#9E8A78] font-mono">
                          (₹{activeDish.price} × {quantity})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* ACCESSIBLE QUANTITY SELECTOR (+/-) */}
                <div className="bg-[#1F1510] border border-[#38261C] rounded-3xl p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-base font-bold text-white">Quantity</p>
                    <p className="text-xs text-[#9E8A78]">
                      Select number of portions
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        playOrderFeedbackTone('tap');
                        setQuantity((q) => Math.max(1, q - 1));
                      }}
                      aria-label="Decrease quantity"
                      className="w-12 h-12 rounded-2xl bg-[#2C1E16] hover:bg-[#3B281E] active:scale-95 border border-[#4D362A] text-white flex items-center justify-center text-xl font-bold transition-transform shadow-md"
                    >
                      <Minus className="w-5 h-5" />
                    </button>

                    <span
                      className="font-mono text-2xl font-extrabold text-white min-w-[2.5rem] text-center"
                      aria-live="polite"
                    >
                      {quantity}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        playOrderFeedbackTone('add');
                        setQuantity((q) => Math.min(25, q + 1));
                      }}
                      aria-label="Increase quantity"
                      className="w-12 h-12 rounded-2xl bg-[#F26522] hover:bg-[#FF7433] active:scale-95 text-white flex items-center justify-center text-xl font-bold transition-transform shadow-lg shadow-[#F26522]/30"
                    >
                      <Plus className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Optional 1-Tap Accompaniment (Add Extra Cheese Naan) */}
                {activeDish.id !== 'extra-cheese-naan' && (
                  <div className="bg-[#1C130E] border border-[#2F2017] rounded-2xl p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-white">
                        Pair with Extra Cheese Naan?
                      </p>
                      <p className="text-xs text-[#9E8A78]">+₹99 per naan</p>
                    </div>
                    {extraItems.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          playOrderFeedbackTone('add');
                          setExtraItems([
                            {
                              dish: {
                                ...activeDish,
                                id: 'extra-cheese-naan',
                                name: 'Extra Cheese Naan',
                                price: 99,
                                isVeg: true,
                                image: IMG_CHEESE_NAAN,
                              },
                              quantity: 2,
                            },
                          ]);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-[#2A1D16] hover:bg-[#F26522] text-xs font-bold text-white border border-[#4D362A] transition-colors shrink-0"
                      >
                        + Add 2 Naan
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          playOrderFeedbackTone('tap');
                          setExtraItems([]);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold shrink-0"
                      >
                        ✓ 2 Naan Added (Remove)
                      </button>
                    )}
                  </div>
                )}

                {/* Optional 1-Tap Spice / Cooking Note Chips */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#C4B29F]">
                    Special Instructions (Optional):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_INSTRUCTION_CHIPS.map((chip) => {
                      const active = specialInstructions
                        .toLowerCase()
                        .includes(chip.value.toLowerCase());
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => toggleQuickInstruction(chip.value)}
                          className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${
                            active
                              ? 'bg-[#F26522]/20 border-[#F26522] text-white'
                              : 'bg-[#1F1510] border-[#332219] text-[#C4B29F] hover:border-[#4D362A]'
                          }`}
                        >
                          {active ? '✓ ' : ''}
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Returning Customer Instant Express Banner if Name + Address already saved */}
                {customerName.trim() && addressText.trim().length >= 3 && (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Saved Delivery Details ({customerName})</span>
                      </p>
                      <p className="text-xs text-[#D6C5B5] truncate mt-0.5">
                        {addressText}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        handleProceedFromStep2();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 shadow-md"
                    >
                      Skip to Confirm →
                    </button>
                  </div>
                )}

                {/* CONTINUE BUTTON + COMPACT ADD-TO-CART ICON BESIDE IT */}
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      playOrderFeedbackTone('add');
                      setStep(2);
                    }}
                    className="flex-1 py-4 px-5 rounded-2xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] active:scale-[0.99] text-white font-extrabold text-base sm:text-lg shadow-xl shadow-[#F26522]/30 flex items-center justify-center gap-2.5 transition-all"
                  >
                    <span>Continue · ₹{totalAmount}</span>
                    <ArrowRight className="w-5 h-5 shrink-0" />
                  </button>

                  {onAddToCart && (
                    <button
                      type="button"
                      onClick={() => {
                        onAddToCart(activeDish, quantity);
                        for (const extra of extraItems) {
                          if (extra.quantity > 0) {
                            onAddToCart(extra.dish, extra.quantity);
                          }
                        }
                      }}
                      title="Add to Cart"
                      aria-label={`Add ${quantity} ${activeDish.name} to cart`}
                      className="relative w-14 h-14 rounded-2xl bg-[#261B14] hover:bg-[#35261C] active:scale-95 border border-[#F26522]/50 text-[#F9F4EF] flex items-center justify-center shrink-0 shadow-lg transition-all"
                    >
                      <ShoppingBag className="w-5 h-5 text-[#F26522]" />
                      <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#F26522] text-white text-[11px] font-extrabold flex items-center justify-center shadow">
                        +
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* ==================== STEP 2: DELIVERY DETAILS ==================== */}
            {step === 2 && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-serif-display text-2xl font-bold text-white">
                    Delivery Details
                  </h2>
                  <p className="text-xs text-[#C4B29F] mt-0.5">
                    No account login or phone number required
                  </p>
                </div>

                {step2Error && (
                  <div className="p-3.5 rounded-2xl bg-red-500/15 border border-red-500/40 text-red-200 text-sm font-semibold">
                    {step2Error}
                  </div>
                )}

                {/* 1. CUSTOMER NAME */}
                <div className="bg-[#1F1510] border border-[#38261C] rounded-3xl p-4 space-y-2.5">
                  <label
                    htmlFor="direct-order-customer-name"
                    className="block text-sm font-bold text-white"
                  >
                    Your Name *
                  </label>
                  <input
                    id="direct-order-customer-name"
                    type="text"
                    value={customerName}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      if (step2Error) setStep2Error(null);
                    }}
                    placeholder="Enter your full name (e.g. Rahul Sharma)"
                    className="w-full px-4 py-3.5 rounded-2xl bg-[#120C09] border border-[#422D21] text-base font-semibold text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
                  />
                </div>

                {/* 2. SMART DELIVERY LOCATION */}
                <div className="bg-[#1F1510] border border-[#38261C] rounded-3xl p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="direct-order-address-input"
                      className="block text-sm font-bold text-white"
                    >
                      Delivery Address *
                    </label>
                    {addressMode === 'saved' && addressText && (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold">
                        ✓ Saved Address
                      </span>
                    )}
                  </div>

                  {/* CASE A: Existing Saved Address Automatically Selected */}
                  {addressMode === 'saved' && addressText ? (
                    <div className="space-y-3">
                      <div className="p-4 rounded-2xl bg-[#140D0A] border border-emerald-500/50 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <MapPin className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                          <p className="text-sm sm:text-base font-semibold text-white leading-snug">
                            {addressText}
                          </p>
                        </div>
                      </div>

                      {/* Saved addresses switcher if user has multiple clean saved addresses */}
                      {cleanSavedAddresses.length > 1 && (
                        <div className="flex flex-wrap gap-2">
                          {cleanSavedAddresses.map((addr) => (
                            <button
                              key={addr.id}
                              type="button"
                              onClick={() => {
                                playOrderFeedbackTone('tap');
                                setAddressText(addr.formattedAddress || addr.streetLocality);
                                setDetectedCoords(
                                  isValidGpsCoordinates(addr.lat, addr.lng)
                                    ? { lat: addr.lat, lng: addr.lng }
                                    : {}
                                );
                                setLocationConfirmed(false);
                              }}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                                addressText === (addr.formattedAddress || addr.streetLocality)
                                  ? 'bg-[#F26522]/20 border-[#F26522] text-white'
                                  : 'bg-[#160F0B] border-[#332219] text-[#C4B29F]'
                              }`}
                            >
                              {addr.label}: {addr.streetLocality}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            playOrderFeedbackTone('tap');
                            setShowInlineMap((v) => !v);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#2A1D16] hover:bg-[#38271E] border border-[#F26522]/50 text-xs font-bold text-[#FF8A4C] inline-flex items-center gap-1.5"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>
                            {showInlineMap ? 'Hide Google Map' : 'Pick on Google Maps'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            playOrderFeedbackTone('tap');
                            setAddressMode('manual');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#2A1D16] hover:bg-[#38271E] border border-[#4D362A] text-xs font-bold text-[#F9F4EF] inline-flex items-center gap-1.5"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#F26522]" />
                          <span>Edit Address</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleDetectGpsLocation}
                          disabled={isDetectingGps}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-bold text-emerald-200 inline-flex items-center gap-1.5 disabled:opacity-75"
                        >
                          <Navigation
                            className={`w-3.5 h-3.5 ${isDetectingGps ? 'animate-spin' : ''}`}
                          />
                          <span>
                            {isDetectingGps
                              ? `Detecting... (${gpsSecondsLeft}s)`
                              : 'Use My Current Location · मेरी वर्तमान लोकेशन चुनें'}
                          </span>
                        </button>
                      </div>

                      {showInlineMap && (
                        <GoogleMapLocationPicker
                          mapsApiKey={mapsApiKey}
                          lat={detectedCoords.lat ?? deliveryCheck?.resolvedCoords?.lat ?? null}
                          lng={detectedCoords.lng ?? deliveryCheck?.resolvedCoords?.lng ?? null}
                          currentGpsLocation={customerCurrentGPSLocation}
                          title="Select & Confirm Delivery Location"
                          heightClass="h-52"
                          showConfirmButton={true}
                          isConfirmed={locationConfirmed}
                          onCurrentGpsDetected={(gps) => {
                            if (!gps) {
                              setCustomerCurrentGPSLocation(null);
                              return;
                            }
                            setCustomerCurrentGPSLocation({
                              ...gps,
                              formattedAddress: gps.address,
                            });
                            setDetectedCoords({ lat: gps.lat, lng: gps.lng });
                            if (gps.address) {
                              setAddressText(gps.address);
                            }
                            setAddressMode('manual');
                            setLocationConfirmed(false);
                            setGpsError(null);
                            setGpsStatusMessage(
                              'Current GPS location detected. Review the marker and tap "Confirm Location".'
                            );
                          }}
                          onLocationPicked={(loc) => {
                            setAddressText(loc.formattedAddress);
                            setDetectedCoords({ lat: loc.lat, lng: loc.lng });
                            setLocationConfirmed(false);
                            setGpsError(null);
                            setGpsStatusMessage(
                              `Location selected: ${loc.formattedAddress}. Tap "Confirm Location" below.`
                            );
                          }}
                          onConfirmLocation={(loc) => {
                            if (loc.formattedAddress && !addressText.trim()) {
                              setAddressText(loc.formattedAddress);
                            }
                            setDetectedCoords({ lat: loc.lat, lng: loc.lng });
                            setLocationConfirmed(true);
                            setStep2Error(null);
                            setGpsError(null);
                            setGpsStatusMessage('Delivery location confirmed!');
                          }}
                        />
                      )}

                      {gpsStatusMessage && (
                        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs font-semibold space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span>{gpsStatusMessage}</span>
                            {isDetectingGps && (
                              <span className="text-[11px] font-bold text-emerald-300 shrink-0 tabular-nums">
                                ~{gpsSecondsLeft}s left
                              </span>
                            )}
                          </div>
                          {isDetectingGps && (
                            <div className="w-full h-1.5 rounded-full bg-[#120C09] overflow-hidden">
                              <div
                                className={`h-full rounded-full bg-gradient-to-r from-emerald-400 to-[#F26522] transition-all duration-1000 ease-linear ${getGpsProgressWidthClass(
                                  gpsSecondsLeft
                                )}`}
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {gpsError && (
                        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-semibold">
                          {gpsError}
                        </div>
                      )}
                    </div>
                  ) : (
                    /* CASE B: No Saved Address or User Chose to Change Address */
                    <div className="space-y-3.5">
                      <button
                        type="button"
                        data-testid="direct-use-current-location-btn"
                        onClick={handleDetectGpsLocation}
                        disabled={isDetectingGps}
                        className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 active:scale-[0.99] text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition-all disabled:opacity-80"
                      >
                        <Navigation
                          className={`w-4 h-4 shrink-0 ${isDetectingGps ? 'animate-spin' : ''}`}
                        />
                        <span>
                          {isDetectingGps
                            ? `Detecting GPS Location... (${gpsSecondsLeft}s)`
                            : 'Use My Current Location · मेरी वर्तमान लोकेशन चुनें'}
                        </span>
                      </button>

                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] text-[#A89382]">
                          Adjust the map marker or search your area below, then confirm.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            playOrderFeedbackTone('tap');
                            setShowInlineMap((v) => !v);
                          }}
                          className="text-[11px] font-bold text-[#FF8A4C] hover:underline shrink-0"
                        >
                          {showInlineMap ? 'Hide Map' : 'Show Map'}
                        </button>
                      </div>

                      {customerCurrentGPSLocation && (
                        <div
                          data-testid="direct-current-gps-card"
                          className="p-3 rounded-xl bg-sky-500/10 border border-sky-400/35 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-sky-300 flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" />
                              Your Current Location
                            </span>
                            {typeof customerCurrentGPSLocation.accuracyMeters === 'number' && (
                              <span className="text-[10px] font-semibold text-sky-200/80 tabular-nums">
                                GPS ±{Math.round(customerCurrentGPSLocation.accuracyMeters)}m
                              </span>
                            )}
                          </div>
                          <p className="text-[#F5EAE0] font-medium leading-snug">
                            {customerCurrentGPSLocation.formattedAddress ||
                              `GPS (${customerCurrentGPSLocation.lat.toFixed(5)}, ${customerCurrentGPSLocation.lng.toFixed(5)})`}
                          </p>
                        </div>
                      )}

                      {showInlineMap && (
                        <GoogleMapLocationPicker
                          mapsApiKey={mapsApiKey}
                          lat={detectedCoords.lat ?? deliveryCheck?.resolvedCoords?.lat ?? null}
                          lng={detectedCoords.lng ?? deliveryCheck?.resolvedCoords?.lng ?? null}
                          currentGpsLocation={customerCurrentGPSLocation}
                          title="Select & Confirm Your Delivery Location"
                          heightClass="h-52"
                          showConfirmButton={true}
                          isConfirmed={locationConfirmed}
                          onCurrentGpsDetected={(gps) => {
                            if (!gps) {
                              setCustomerCurrentGPSLocation(null);
                              return;
                            }
                            setCustomerCurrentGPSLocation({
                              ...gps,
                              formattedAddress: gps.address,
                            });
                            setDetectedCoords({ lat: gps.lat, lng: gps.lng });
                            if (gps.address) {
                              setAddressText(gps.address);
                            }
                            setLocationConfirmed(false);
                            setGpsError(null);
                            setGpsStatusMessage(
                              'Current GPS location detected. Review the marker and tap "Confirm Location".'
                            );
                          }}
                          onLocationPicked={(loc) => {
                            setAddressText(loc.formattedAddress);
                            setDetectedCoords({ lat: loc.lat, lng: loc.lng });
                            setLocationConfirmed(false);
                            setGpsError(null);
                            setGpsStatusMessage(
                              `Location selected: ${loc.formattedAddress}. Tap "Confirm Location" below.`
                            );
                          }}
                          onConfirmLocation={(loc) => {
                            if (loc.formattedAddress && !addressText.trim()) {
                              setAddressText(loc.formattedAddress);
                            }
                            setDetectedCoords({ lat: loc.lat, lng: loc.lng });
                            setLocationConfirmed(true);
                            setStep2Error(null);
                            setGpsError(null);
                            setGpsStatusMessage('Delivery location confirmed!');
                          }}
                        />
                      )}

                      {gpsStatusMessage && (
                        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs font-semibold space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span>{gpsStatusMessage}</span>
                            {isDetectingGps && (
                              <span className="text-[11px] font-bold text-emerald-300 shrink-0 tabular-nums">
                                ~{gpsSecondsLeft}s left
                              </span>
                            )}
                          </div>
                          {isDetectingGps && (
                            <div className="w-full h-1.5 rounded-full bg-[#120C09] overflow-hidden">
                              <div
                                className={`h-full rounded-full bg-gradient-to-r from-emerald-400 to-[#F26522] transition-all duration-1000 ease-linear ${getGpsProgressWidthClass(
                                  gpsSecondsLeft
                                )}`}
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {gpsError && (
                        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-semibold space-y-2">
                          <p>{gpsError}</p>
                          {iframeBlockedGps && typeof window !== 'undefined' && (
                            <a
                              href={window.location.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>
                                Open in Full Browser Tab for Live GPS · लाइव GPS के लिए नई टैब में खोलें
                              </span>
                            </a>
                          )}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label
                          htmlFor="direct-order-address-input"
                          className="block text-xs font-semibold text-[#C4B29F]"
                        >
                          Or enter your delivery address / paste Google Maps link below:
                        </label>
                        <textarea
                          id="direct-order-address-input"
                          rows={3}
                          value={addressText}
                          onChange={(e) => {
                            setAddressText(e.target.value);
                            setDetectedCoords({});
                            setLocationConfirmed(false);
                            if (step2Error) setStep2Error(null);
                          }}
                          placeholder="House / Flat No., Street, Landmark, Area, or paste Google Maps Share link..."
                          className="w-full px-4 py-3 rounded-2xl bg-[#120C09] border border-[#422D21] text-base font-medium text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
                        />

                        {!locationConfirmed &&
                          addressText.trim().length >= 3 &&
                          (detectedCoords.lat || deliveryCheck?.resolvedCoords) && (
                            <button
                              type="button"
                              onClick={() => {
                                const resolved =
                                  detectedCoords.lat && detectedCoords.lng
                                    ? { lat: detectedCoords.lat, lng: detectedCoords.lng }
                                    : deliveryCheck?.resolvedCoords;
                                if (resolved) {
                                  setDetectedCoords(resolved);
                                }
                                setLocationConfirmed(true);
                                setStep2Error(null);
                                setGpsStatusMessage('Delivery location confirmed!');
                              }}
                              className="w-full py-2.5 px-4 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Confirm Location · लोकेशन कन्फर्म करें</span>
                            </button>
                          )}
                      </div>
                    </div>
                  )}

                  {/* Consent to save Name & Address for future orders */}
                  <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={consentToSave}
                      onChange={(e) => setConsentToSave(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#F26522]"
                    />
                    <span className="text-xs text-[#C4B29F]">
                      Save my name and address for faster checkout next time
                    </span>
                  </label>
                </div>

                {/* SMART DELIVERY DISTANCE & MINIMUM ORDER CARD */}
                <DeliveryEligibilityCard
                  subtotal={totalAmount}
                  lat={detectedCoords.lat ?? null}
                  lng={detectedCoords.lng ?? null}
                  addressText={addressText}
                  config={deliveryDistanceConfig}
                  compact
                  onStatusChange={(res, isChecking) => {
                    setDeliveryCheck(res);
                    setCheckingDelivery(isChecking);
                  }}
                  onCoordsResolved={(coords) => {
                    setDetectedCoords((prev) =>
                      prev.lat && prev.lng ? prev : coords
                    );
                  }}
                  onRequestGps={() => void handleDetectGpsLocation()}
                />

                {/* Step 2 Navigation Buttons */}
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      playOrderFeedbackTone('tap');
                      setStep(1);
                    }}
                    className="px-4 py-4 rounded-2xl bg-[#261B14] hover:bg-[#34241B] text-[#E5D5C5] font-bold text-sm flex items-center gap-1.5 shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>

                  <button
                    type="button"
                    data-testid="direct-step2-continue-btn"
                    onClick={handleProceedFromStep2}
                    disabled={checkingDelivery || !isRestaurantOpen}
                    className="flex-1 py-4 px-6 rounded-2xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] disabled:from-[#3A2B22] disabled:to-[#2E2119] disabled:text-[#9E8878] disabled:cursor-not-allowed text-white font-extrabold text-base sm:text-lg shadow-xl shadow-[#F26522]/30 flex items-center justify-center gap-2 transition-all"
                  >
                    <span>
                      {!isRestaurantOpen
                        ? 'Ordering Closed'
                        : checkingDelivery
                        ? 'Checking Distance...'
                        : 'Continue'}
                    </span>
                    {isRestaurantOpen && <ArrowRight className="w-5 h-5" />}
                  </button>
                </div>
              </div>
            )}

            {/* ==================== STEP 3: CLEAN WHITE PAYMENT REVIEW & ORDER PLACEMENT ==================== */}
            {step === 3 && (
              <div className="space-y-4 text-[#18110D]">
                <div>
                  <h2 className="text-xl font-extrabold text-[#18110D]">
                    Review &amp; Place Order
                  </h2>
                  <p className="text-xs text-[#6E5A4C]">
                    Confirm your order details and select a payment method below.
                  </p>
                </div>

                {/* White Order Summary Card */}
                <div className="bg-white border border-[#E6DCD3] rounded-2xl p-4 space-y-3 shadow-sm">
                  <div className="divide-y divide-[#EFE8E1]">
                    {allOrderItems.map((item) => (
                      <div
                        key={item.dish.id}
                        className="py-2.5 first:pt-0 last:pb-0 flex items-center gap-3"
                      >
                        <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-[#EFE8E1]">
                          <FoodImage
                            src={item.dish.image}
                            alt={item.dish.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="text-sm font-bold text-[#18110D] truncate">
                            {item.dish.name}
                          </h3>
                          <p className="text-xs text-[#6E5A4C] tabular-nums">
                            Qty: {item.quantity} × ₹{item.dish.price}
                          </p>
                        </div>
                        <div className="text-right font-bold text-sm text-[#18110D] tabular-nums">
                          ₹{item.dish.price * item.quantity}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2.5 border-t border-[#EFE8E1] flex items-center justify-between">
                    <span className="text-sm font-extrabold text-[#18110D]">
                      Total Payable
                    </span>
                    <span className="text-lg font-extrabold text-[#F26522] tabular-nums">
                      ₹{totalAmount}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-[#FAF6F2] border border-[#E6DCD3] space-y-1 text-xs">
                    <p className="text-[#18110D] font-bold">
                      Customer: {customerName}
                    </p>
                    <p className="text-[#5C493C] leading-snug">
                      Delivery Address:{' '}
                      <span className="font-semibold text-[#18110D]">
                        {addressText}
                      </span>
                    </p>
                    {specialInstructions && (
                      <p className="text-[#5C493C]">
                        Special Instructions:{' '}
                        <span className="font-semibold text-[#18110D]">
                          {specialInstructions}
                        </span>
                      </p>
                    )}
                    <p className="text-emerald-700 font-semibold pt-0.5 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>
                        Estimated Delivery: {estimatedDeliveryMinutes} minutes
                      </span>
                    </p>
                  </div>
                </div>

                {step3Error && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                    {step3Error}
                  </div>
                )}

                {/* Payment Method Selector: Cash on Delivery vs Online Payment (UPI QR) */}
                {!submittedOrder && !upiCreatedOrder && (
                  <div className="bg-white border border-[#E6DCD3] rounded-2xl p-4 space-y-3 shadow-sm">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#7D6859] block">
                      Select Payment Method
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('Cash on Delivery')}
                        className={`p-3.5 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                          paymentMethod === 'Cash on Delivery'
                            ? 'bg-[#FFF5ED] border-[#F26522] text-[#18110D]'
                            : 'bg-white border-[#E6DCD3] text-[#5C493C]'
                        }`}
                      >
                        <Banknote className="w-4 h-4 text-[#F26522] shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-[#18110D]">
                            Cash on Delivery
                          </p>
                          <p className="text-[11px] text-[#6E5A4C]">
                            Pay at your doorstep
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setPaymentMethod('Online Payment (UPI)')
                        }
                        className={`p-3.5 rounded-xl border text-left flex items-center gap-2.5 transition-all ${
                          paymentMethod === 'Online Payment (UPI)'
                            ? 'bg-[#FFF5ED] border-[#F26522] text-[#18110D]'
                            : 'bg-white border-[#E6DCD3] text-[#5C493C]'
                        }`}
                      >
                        <CreditCard className="w-4 h-4 text-[#F26522] shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-[#18110D]">
                            Online Payment (UPI QR)
                          </p>
                          <p className="text-[11px] text-[#6E5A4C]">
                            Scan QR to pay online
                          </p>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {/* Online Payment (UPI QR) Flow */}
                {paymentMethod === 'Online Payment (UPI)' && (
                  <UpiPaymentFlow
                    mode="full"
                    amount={totalAmount}
                    subtotal={totalAmount}
                    deliveryFee={0}
                    tax={0}
                    discount={0}
                    items={allOrderItems.map((i) => ({
                      name: i.dish.name,
                      quantity: i.quantity,
                      unitPrice: i.dish.price,
                    }))}
                    specialInstructions={specialInstructions}
                    upiId={upiId}
                    whatsappNumber={effectiveAdminNumber}
                    customerName={customerName.trim() || 'Valued Customer'}
                    customerPhone={effectiveCustomerPhone}
                    deliveryAddress={addressText.trim()}
                    lat={
                      detectedCoords.lat ??
                      deliveryCheck?.resolvedCoords?.lat ??
                      null
                    }
                    lng={
                      detectedCoords.lng ??
                      deliveryCheck?.resolvedCoords?.lng ??
                      null
                    }
                    distanceKm={deliveryCheck?.distanceKm ?? null}
                    canProceedToOrder={
                      isRestaurantOpen &&
                      Boolean(customerName.trim()) &&
                      addressText.trim().length >= 3 &&
                      canProceedVerifiedLocation
                    }
                    isRestaurantOpen={isRestaurantOpen}
                    closedNotice={closedNotice}
                    disabledReason={
                      !locationConfirmed
                        ? 'Please confirm your delivery location before continuing.'
                        : !isDeliveryEligible
                        ? deliveryCheck?.messageEn ||
                          'Please verify delivery location and ₹80 minimum order.'
                        : null
                    }
                    isSubmittingOrder={isSubmitting}
                    createdOrder={upiCreatedOrder}
                    onCreateUpiOrder={() =>
                      submitConfirmedOrder(
                        customerName.trim(),
                        addressText.trim(),
                        'Online Payment (UPI)'
                      )
                    }
                    onValidationBlocked={() => handleProceedFromStep2()}
                  />
                )}

                {/* Cash on Delivery Place Order / Continue to WhatsApp */}
                {paymentMethod === 'Cash on Delivery' &&
                  (!submittedOrder ? (
                    <div className="space-y-3">
                      <button
                        type="button"
                        disabled={
                          isSubmitting ||
                          checkingDelivery ||
                          !isRestaurantOpen
                        }
                        onClick={(e) => void handleConfirmWhatsAppOrder(e)}
                        className="w-full py-3.5 px-5 rounded-full bg-[#F26522] hover:bg-[#E04F16] disabled:bg-[#E6DCD3] disabled:text-[#8A7566] disabled:cursor-not-allowed text-white font-bold text-sm shadow-md flex items-center justify-center gap-2 transition-colors"
                      >
                        <span>
                          {!isRestaurantOpen
                            ? 'Ordering Closed (Opens 10:00 AM IST)'
                            : isSubmitting
                            ? 'Placing Order...'
                            : `Place Order · ₹${totalAmount}`}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div
                      data-testid="order-confirmed-step-3"
                      className="rounded-2xl bg-white border border-[#E6DCD3] p-5 space-y-4 shadow-sm"
                    >
                      <div className="rounded-xl bg-[#FAF6F2] border border-[#E6DCD3] p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-[#18110D]">
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                            <span className="text-sm font-bold">
                              Order #{submittedOrder.order.id} Placed
                            </span>
                          </div>
                          <span className="text-xs font-bold text-[#F26522]">
                            Cash on Delivery
                          </span>
                        </div>
                        <p className="text-xs text-[#5C493C]">
                          Tap below to send your complete order details on WhatsApp.
                        </p>
                      </div>

                      {isRestaurantOpen ? (
                        <a
                          href={liveWhatsAppClickUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-3.5 px-5 rounded-full bg-[#F26522] hover:bg-[#E04F16] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-colors"
                        >
                          <MessageSquare className="w-4 h-4 shrink-0" />
                          <span>Continue to WhatsApp</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="w-full py-3.5 px-5 rounded-full bg-[#E6DCD3] text-[#8A7566] font-bold text-sm flex items-center justify-center gap-2 cursor-not-allowed"
                        >
                          <MessageSquare className="w-4 h-4 shrink-0" />
                          <span>Ordering Closed (Opens 10:00 AM IST)</span>
                        </button>
                      )}

                      <div className="flex items-center justify-between text-xs text-[#7D6859]">
                        <span>Pay ₹{totalAmount} upon delivery.</span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                submittedOrder.whatsappMessage
                              );
                              setCopiedMessage(true);
                              window.setTimeout(
                                () => setCopiedMessage(false),
                                2000
                              );
                            } catch {
                              // ignore
                            }
                          }}
                          className="text-[#F26522] hover:underline font-semibold inline-flex items-center gap-1"
                        >
                          {copiedMessage ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Order Message</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}

                {!submittedOrder && !upiCreatedOrder && (
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="text-xs font-bold text-[#5C493C] hover:text-[#18110D] flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Edit Delivery Details</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </motion.div>

        <ValidationReminderModal
          reminder={validationReminder}
          onClose={() => setValidationReminder(null)}
        />
      </div>
    </AnimatePresence>
  );
};
