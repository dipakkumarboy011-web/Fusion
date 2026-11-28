import React, { useEffect, useState } from 'react';
import {
  X,
  CheckCircle2,
  MapPin,
  CreditCard,
  Banknote,
  MessageSquare,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Copy,
  Check,
  Navigation,
  Edit3,
  Loader2,
  Store,
  Plus,
} from 'lucide-react';
import type {
  CartItem,
  CookieConsentStatus,
  CustomerUser,
  DirectCustomerProfile,
  FusionSettings,
  OrderRecord,
  PaymentMethodType,
  RememberedCustomerProfileRecord,
  SavedAddress,
} from '../types/fusion.ts';
import {
  buildWhatsAppClickToChatUrl,
  calculateCartTotals,
  formatCustomizationSummary,
  generateWhatsAppOrderMessage,
} from '../utils/ordering.ts';
import {
  normalizeComparableAddress,
  normalizeMobileNumberInput,
  validateOptionalEmail,
  validateOptionalMobileNumber,
} from '../utils/customerMemory.ts';
import {
  MAX_GPS_DETECTION_SECONDS,
  RESTAURANT_ORIGIN_COORDINATES,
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
import { CustomerEmailVerifyInline } from './CustomerEmailVerifyInline.tsx';
import {
  ValidationReminderModal,
  type ValidationReminderState,
} from './ValidationReminderModal.tsx';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  settings: FusionSettings;
  mapsApiKey?: string;
  user: CustomerUser | null;
  authToken?: string | null;
  visitorToken?: string | null;
  selectedAddress: SavedAddress | null;
  savedAddresses: SavedAddress[];
  savedProfile?: DirectCustomerProfile;
  defaultCustomerName?: string;
  defaultAddressText?: string;
  cookieConsentStatus?: CookieConsentStatus;
  canRememberCheckoutDetails?: boolean;
  isRestaurantOpen?: boolean;
  closedNotice?: string;
  onVisitorIdentityIssued?: (visitorId: string, visitorToken: string) => void;
  onAcceptCookiesForMemory?: () => Promise<boolean> | boolean;
  onSaveProfile?: (
    profile: DirectCustomerProfile,
    options?: { updateSavedDefaultAddress?: boolean }
  ) => void;
  onClearRememberedProfile?: (options?: {
    stopRemembering?: boolean;
    clearAddresses?: boolean;
  }) => Promise<void> | void;
  onVerifiedCustomerAuth?: (data: {
    user: CustomerUser;
    token?: string;
    addresses: SavedAddress[];
    orders: OrderRecord[];
    rememberedProfile?: RememberedCustomerProfileRecord | null;
    firebaseUid?: string;
  }) => void;
  onOpenAuth: () => void;
  onOpenAddressModal: () => void;
  onSelectAddress: (addr: SavedAddress) => void;
  onBackToCart: () => void;
  onOrderCreated: (
    order: OrderRecord,
    options?: { updateSavedDefaultAddress?: boolean; rememberDetails?: boolean }
  ) => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  items,
  settings,
  mapsApiKey = '',
  user,
  authToken,
  visitorToken,
  selectedAddress,
  savedAddresses,
  savedProfile,
  defaultCustomerName = '',
  defaultAddressText = '',
  cookieConsentStatus = 'unset',
  canRememberCheckoutDetails = false,
  isRestaurantOpen = true,
  closedNotice,
  onVisitorIdentityIssued,
  onAcceptCookiesForMemory,
  onSaveProfile,
  onClearRememberedProfile,
  onVerifiedCustomerAuth,
  onSelectAddress,
  onBackToCart,
  onOrderCreated,
}) => {
  const cleanSavedAddresses = savedAddresses.filter(
    (addr) =>
      !isAdminRestaurantAddressPolluted(
        addr.formattedAddress || addr.streetLocality,
        addr.lat,
        addr.lng
      )
  );
  const validInitialSelectedAddress =
    selectedAddress &&
    !isAdminRestaurantAddressPolluted(
      selectedAddress.formattedAddress || selectedAddress.streetLocality,
      selectedAddress.lat,
      selectedAddress.lng
    )
      ? selectedAddress
      : null;
  const cleanDefaultAddressText = isAdminRestaurantAddressPolluted(
    savedProfile?.addressText || defaultAddressText,
    savedProfile?.lat,
    savedProfile?.lng
  )
    ? ''
    : savedProfile?.addressText || defaultAddressText;

  const canAutofillNow = Boolean(canRememberCheckoutDetails || user?.emailVerified);

  const hasValidInitialLocation = Boolean(
    canAutofillNow &&
      validInitialSelectedAddress &&
      (validInitialSelectedAddress.formattedAddress ||
        validInitialSelectedAddress.streetLocality) &&
      isValidGpsCoordinates(
        validInitialSelectedAddress.lat,
        validInitialSelectedAddress.lng
      )
  );

  // 3-Step Checkout Flow: 1. Review Order -> 2. Payment Method -> 3. Place Order
  const [checkoutStep, setCheckoutStep] = useState<1 | 2 | 3>(1);

  const [customerName, setCustomerName] = useState(
    canAutofillNow
      ? savedProfile?.name ||
          validInitialSelectedAddress?.recipientName ||
          user?.name ||
          defaultCustomerName ||
          ''
      : ''
  );
  const [customerPhone, setCustomerPhone] = useState(
    canAutofillNow
      ? savedProfile?.phone ||
          validInitialSelectedAddress?.phone ||
          user?.phone ||
          ''
      : ''
  );
  const [customerEmail, setCustomerEmail] = useState(
    canAutofillNow ? savedProfile?.email || user?.email || '' : ''
  );
  // Strictly independent customer location states (NEVER mixed with Admin restaurant location)
  const [customerDeliveryAddress, setCustomerDeliveryAddress] = useState(
    canAutofillNow
      ? validInitialSelectedAddress?.formattedAddress ||
          validInitialSelectedAddress?.streetLocality ||
          cleanDefaultAddressText ||
          ''
      : ''
  );
  const [rememberDetails, setRememberDetails] = useState<boolean>(
    Boolean(canRememberCheckoutDetails)
  );
  const [updateSavedDefaultAddress, setUpdateSavedDefaultAddress] =
    useState<boolean>(false);
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodType>('Cash on Delivery');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [isEditingAddress, setIsEditingAddress] = useState<boolean>(
    !hasValidInitialLocation
  );
  const [gpsSecondsLeft, setGpsSecondsLeft] = useState(
    MAX_GPS_DETECTION_SECONDS
  );
  const [gpsFeedback, setGpsFeedback] = useState<{
    text: string;
    tone: 'info' | 'success' | 'warn';
    iframeBlocked?: boolean;
  } | null>(null);
  const [customerCurrentGPSLocation, setCustomerCurrentGPSLocation] =
    useState<GpsCoordinatePoint | null>(null);
  const [customerSelectedDeliveryLocation, setCustomerSelectedDeliveryLocation] =
    useState<{ lat: number; lng: number } | null>(() =>
      hasValidInitialLocation && validInitialSelectedAddress
        ? {
            lat: validInitialSelectedAddress.lat,
            lng: validInitialSelectedAddress.lng,
          }
        : null
    );
  // Reuse verified existing delivery address from checkout without asking again
  const [locationConfirmed, setLocationConfirmed] = useState<boolean>(
    hasValidInitialLocation
  );
  const [deliveryCheck, setDeliveryCheck] =
    useState<DeliveryCheckResponse | null>(null);
  const [checkingDelivery, setCheckingDelivery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationReminder, setValidationReminder] =
    useState<ValidationReminderState | null>(null);
  const [clientOrderKey, setClientOrderKey] = useState<string>(
    () => `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  );
  const [createdOrder, setCreatedOrder] = useState<OrderRecord | null>(null);
  const [upiCreatedOrder, setUpiCreatedOrder] = useState<OrderRecord | null>(
    null
  );
  const [copiedMessage, setCopiedMessage] = useState(false);

  const handleQuickGps = async () => {
    setDetectingGps(true);
    setError(null);
    setLocationConfirmed(false);
    setCustomerCurrentGPSLocation(null);
    setGpsFeedback({
      text: 'Requesting your current GPS location...',
      tone: 'info',
    });

    const result = await detectDeliveryLocation({
      onProgress: (msg) => setGpsFeedback({ text: msg, tone: 'info' }),
    });

    setDetectingGps(false);

    if (result.ok && isValidGpsCoordinates(result.lat, result.lng)) {
      const gpsPoint: GpsCoordinatePoint = {
        lat: result.lat,
        lng: result.lng,
        accuracyMeters: result.accuracyMeters,
        address: result.formattedAddress,
      };
      setCustomerCurrentGPSLocation(gpsPoint);
      setCustomerSelectedDeliveryLocation({ lat: result.lat, lng: result.lng });
      setCustomerDeliveryAddress(result.formattedAddress);
      setIsEditingAddress(true);
      setLocationConfirmed(false);
      const poorAccuracy =
        typeof result.accuracyMeters === 'number' && result.accuracyMeters > 100;
      setGpsFeedback({
        text: poorAccuracy
          ? `Current location detected (±${Math.round(
              result.accuracyMeters!
            )}m). Adjust the pin on the map if needed, then click "Confirm Location".`
          : 'Current location detected. Review the map pin and click "Confirm Location".',
        tone: result.isApproximate || poorAccuracy ? 'warn' : 'success',
      });
    } else {
      setCustomerCurrentGPSLocation(null);
      setIsEditingAddress(true);
      setLocationConfirmed(false);
      setGpsFeedback({
        text:
          result.errorMessage ||
          'Location permission was denied or unavailable. Search your address or tap your location on the map below.',
        tone: 'warn',
        iframeBlocked: Boolean(result.permissionBlockedByIframe),
      });
    }
  };

  useEffect(() => {
    if (!detectingGps) {
      setGpsSecondsLeft(MAX_GPS_DETECTION_SECONDS);
      return;
    }
    setGpsSecondsLeft(MAX_GPS_DETECTION_SECONDS);
    const interval = window.setInterval(() => {
      setGpsSecondsLeft((prev) => (prev > 1 ? prev - 1 : 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [detectingGps]);

  useEffect(() => {
    if (isOpen) {
      setCheckoutStep(1);
      setCreatedOrder(null);
      setUpiCreatedOrder(null);
      setError(null);
      setValidationReminder(null);
      setUpdateSavedDefaultAddress(false);
      setRememberDetails(Boolean(canRememberCheckoutDetails));
      setClientOrderKey(
        `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
      );
      setGpsFeedback(null);

      if (canAutofillNow) {
        setCustomerName(
          (prev) =>
            prev ||
            savedProfile?.name ||
            validInitialSelectedAddress?.recipientName ||
            user?.name ||
            defaultCustomerName ||
            ''
        );
        setCustomerPhone(
          (prev) =>
            prev ||
            savedProfile?.phone ||
            validInitialSelectedAddress?.phone ||
            user?.phone ||
            ''
        );
        setCustomerEmail(
          (prev) => prev || savedProfile?.email || user?.email || ''
        );

        if (hasValidInitialLocation && validInitialSelectedAddress) {
          const addrStr =
            validInitialSelectedAddress.formattedAddress ||
            validInitialSelectedAddress.streetLocality;
          setCustomerDeliveryAddress((prev) =>
            prev && !isAdminRestaurantAddressPolluted(prev) ? prev : addrStr
          );
          setCustomerSelectedDeliveryLocation(
            (prev) =>
              prev || {
                lat: validInitialSelectedAddress.lat,
                lng: validInitialSelectedAddress.lng,
              }
          );
          setLocationConfirmed(true);
          setIsEditingAddress(false);
        } else {
          setCustomerDeliveryAddress((prev) => {
            if (prev && !isAdminRestaurantAddressPolluted(prev)) return prev;
            return cleanDefaultAddressText || '';
          });
          // Automatically trigger high-accuracy GPS detection for customer's real current location!
          void handleQuickGps();
        }
      } else {
        // Automatically trigger high-accuracy GPS detection for guest checkout!
        void handleQuickGps();
      }
    }
  }, [
    isOpen,
    canAutofillNow,
    canRememberCheckoutDetails,
    hasValidInitialLocation,
    validInitialSelectedAddress,
    user,
    savedProfile,
    defaultCustomerName,
    cleanDefaultAddressText,
  ]);

  if (!isOpen) return null;

  const totals = calculateCartTotals(
    items,
    settings.defaultDeliveryFee,
    settings.freeDeliveryThreshold,
    settings.taxRatePercent,
    0
  );

  const phoneCheck = validateOptionalMobileNumber(customerPhone);
  const emailCheck = validateOptionalEmail(customerEmail);
  const effectiveName = (
    customerName ||
    (canAutofillNow
      ? validInitialSelectedAddress?.recipientName || user?.name
      : '') ||
    ''
  ).trim();
  const effectivePhone = (
    phoneCheck.normalized ||
    (canAutofillNow
      ? validInitialSelectedAddress?.phone || user?.phone
      : '') ||
    ''
  ).trim();
  const effectiveEmail = emailCheck.normalized;
  const effectiveAddress = customerDeliveryAddress.trim();

  const existingSavedDefaultText = canAutofillNow
    ? validInitialSelectedAddress?.formattedAddress ||
      validInitialSelectedAddress?.streetLocality ||
      cleanDefaultAddressText ||
      ''
    : '';
  const hasSavedDefaultAddress = Boolean(existingSavedDefaultText.trim());
  const isAddressModifiedFromSaved =
    hasSavedDefaultAddress &&
    Boolean(effectiveAddress) &&
    normalizeComparableAddress(effectiveAddress) !==
      normalizeComparableAddress(existingSavedDefaultText);
  const hasAnySavedMemory = Boolean(
    canAutofillNow &&
      (savedProfile?.name ||
        savedProfile?.phone ||
        savedProfile?.email ||
        savedProfile?.addressText ||
        hasSavedDefaultAddress)
  );

  const effectiveAdminNumber = settings.whatsappNumber;

  const isDeliveryEligible =
    Boolean(deliveryCheck?.eligible) && !checkingDelivery;
  const activeCoords =
    customerSelectedDeliveryLocation || deliveryCheck?.resolvedCoords || null;
  const canProceedToPayment =
    isRestaurantOpen &&
    Boolean(effectiveName) &&
    effectiveAddress.length >= 3 &&
    locationConfirmed &&
    isDeliveryEligible;



  const handleConfirmLocationSelection = (
    addressValue: string,
    coords: { lat: number; lng: number }
  ) => {
    const cleanAddr = addressValue.trim();
    if (cleanAddr) {
      setCustomerDeliveryAddress(cleanAddr);
    }
    setCustomerSelectedDeliveryLocation(coords);
    setLocationConfirmed(true);
    setIsEditingAddress(false);
    setError(null);
    setGpsFeedback({
      text: 'Delivery address confirmed.',
      tone: 'success',
    });
    const addrChanged =
      hasSavedDefaultAddress &&
      Boolean(cleanAddr) &&
      normalizeComparableAddress(cleanAddr) !==
        normalizeComparableAddress(existingSavedDefaultText);
    if (
      validInitialSelectedAddress &&
      (!addrChanged || updateSavedDefaultAddress)
    ) {
      onSelectAddress({
        ...validInitialSelectedAddress,
        recipientName: effectiveName || validInitialSelectedAddress.recipientName,
        phone: effectivePhone || validInitialSelectedAddress.phone,
        streetLocality: cleanAddr || validInitialSelectedAddress.streetLocality,
        formattedAddress:
          cleanAddr || validInitialSelectedAddress.formattedAddress,
        lat: coords.lat,
        lng: coords.lng,
      });
    }
  };

  const focusInputById = (id: string) => {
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

  const validateBeforeContinue = (requirePaymentMethod = false): boolean => {
    if (!isRestaurantOpen) {
      setValidationReminder({
        kind: 'closed',
        title: 'Online Ordering Closed',
        message:
          closedNotice ||
          'Online ordering is currently unavailable. Ordering hours are 10:00 AM to 10:00 PM IST.',
        actionLabel: 'Got It',
      });
      return false;
    }
    if (!effectiveName) {
      setError('Please enter your name to continue.');
      setCheckoutStep(1);
      setValidationReminder({
        kind: 'name',
        title: 'Customer Name Required',
        message: 'Please enter your name to continue.',
        actionLabel: 'Enter Name',
        onAction: () => focusInputById('checkout-customer-name'),
      });
      return false;
    }
    if (!phoneCheck.valid) {
      setError(phoneCheck.error || 'Please enter a valid 10-digit mobile number.');
      setCheckoutStep(1);
      focusInputById('checkout-customer-phone');
      return false;
    }
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Please enter a valid email address.');
      setCheckoutStep(1);
      focusInputById('checkout-customer-email');
      return false;
    }
    if (!effectiveAddress || effectiveAddress.length < 3) {
      setError('Please complete your delivery address.');
      setIsEditingAddress(true);
      setCheckoutStep(1);
      setValidationReminder({
        kind: 'address',
        title: 'Delivery Address Required',
        message: 'Please complete your delivery address.',
        actionLabel: 'Enter Address',
        onAction: () => focusInputById('checkout-address-text'),
      });
      return false;
    }
    if (!locationConfirmed) {
      if (activeCoords || effectiveAddress.length >= 3) {
        setLocationConfirmed(true);
      } else {
        setError('Please enter your delivery address.');
        setIsEditingAddress(true);
        setCheckoutStep(1);
        setValidationReminder({
          kind: 'location',
          title: 'Confirm Delivery Location',
          message: 'Please confirm your delivery location before continuing.',
          actionLabel: 'Confirm Location',
          onAction: () => {
            if (activeCoords) {
              handleConfirmLocationSelection(effectiveAddress, activeCoords);
            } else {
              focusInputById('checkout-address-text');
            }
          },
        });
        return false;
      }
    }
    if (checkingDelivery) {
      setError('Checking delivery range for your address. Please wait a moment.');
      return false;
    }
    if (!isDeliveryEligible) {
      const msg =
        deliveryCheck?.messageEn ||
        'Please verify your delivery address and minimum order amount (₹80) first.';
      setError(msg);
      setCheckoutStep(1);
      setValidationReminder({
        kind: 'warning',
        title: 'Delivery Requirement',
        message: msg,
        actionLabel: 'Review Details',
      });
      return false;
    }
    if (requirePaymentMethod && !paymentMethod) {
      setError('Please select a payment method.');
      setCheckoutStep(2);
      setValidationReminder({
        kind: 'payment',
        title: 'Payment Method Required',
        message: 'Please select a payment method.',
        actionLabel: 'Select Payment',
      });
      return false;
    }
    return true;
  };

  const handleGoToStep2 = () => {
    setError(null);
    if (!validateBeforeContinue(false)) return;
    setCheckoutStep(2);
  };

  const submitOrderToBackend = async (
    overridePaymentMethod: PaymentMethodType
  ): Promise<OrderRecord | null> => {
    setError(null);
    if (items.length === 0) {
      setError('Your cart is empty.');
      return null;
    }
    if (!validateBeforeContinue(false)) {
      return null;
    }
    if (!overridePaymentMethod) {
      setValidationReminder({
        kind: 'payment',
        title: 'Payment Method Required',
        message: 'Please select a payment method.',
        actionLabel: 'Select Payment',
      });
      return null;
    }

    setSubmitting(true);
    const freshSubmissionKey = `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    setClientOrderKey(freshSubmissionKey);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      if (visitorToken) {
        headers['X-Visitor-Token'] = visitorToken;
      }
      const shouldPersistMemory = Boolean(
        rememberDetails && (canRememberCheckoutDetails || user?.emailVerified)
      );
      const shouldUpdateDefault =
        !hasSavedDefaultAddress || updateSavedDefaultAddress;

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          customerName: effectiveName,
          customerPhone: effectivePhone,
          customerEmail: effectiveEmail,
          rememberCheckoutDetails: shouldPersistMemory,
          updateDefaultAddress: shouldUpdateDefault,
          clientOrderKey: `${freshSubmissionKey}_${overridePaymentMethod}`,
          addressId:
            !isAddressModifiedFromSaved || shouldUpdateDefault
              ? validInitialSelectedAddress?.id
              : undefined,
          addressText: effectiveAddress,
          addressPayload: validInitialSelectedAddress
            ? {
                ...validInitialSelectedAddress,
                recipientName: effectiveName,
                phone: effectivePhone || validInitialSelectedAddress.phone,
                streetLocality: effectiveAddress,
                formattedAddress: effectiveAddress,
                lat: activeCoords?.lat,
                lng: activeCoords?.lng,
              }
            : {
                recipientName: effectiveName,
                phone: effectivePhone,
                streetLocality: effectiveAddress,
                formattedAddress: effectiveAddress,
                lat: activeCoords?.lat,
                lng: activeCoords?.lng,
              },
          specialInstructions,
          paymentMethod: overridePaymentMethod,
          items: items.map((item) => ({
            dishId: item.dish.id,
            dishName: item.dish.name,
            isVeg: item.dish.isVeg,
            quantity: item.quantity,
            portion: item.customization.portion,
            extraCheese: Boolean(item.customization.extraCheese),
            selectedAddonIds: item.customization.selectedAddons.map((a) => a.id),
            spiceLevel: item.customization.spiceLevel,
            image: item.dish.image,
            customizationSummary: formatCustomizationSummary(item.customization),
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const errMsg =
          data.error || 'Could not place order. Please review your details.';
        setError(errMsg);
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

      if (data.visitorId && data.visitorToken) {
        onVisitorIdentityIssued?.(data.visitorId, data.visitorToken);
      }

      if (shouldPersistMemory) {
        onSaveProfile?.(
          {
            name: effectiveName,
            phone: effectivePhone,
            email: effectiveEmail,
            addressText: effectiveAddress,
            lat: activeCoords?.lat,
            lng: activeCoords?.lng,
            consentToSave: true,
          },
          { updateSavedDefaultAddress: shouldUpdateDefault }
        );
      }

      const savedOrder: OrderRecord = data.order;
      onOrderCreated(savedOrder, {
        updateSavedDefaultAddress: shouldUpdateDefault,
        rememberDetails: shouldPersistMemory,
      });
      return savedOrder;
    } catch {
      setError(
        'Unable to connect to the server right now. Please try again.'
      );
      return null;
    } finally {
      setSubmitting(false);
    }
  };

  const handlePlaceCodOrder = async () => {
    const saved = await submitOrderToBackend('Cash on Delivery');
    if (saved) {
      setCreatedOrder(saved);
      // DIRECT REDIRECT TO WHATSAPP ON PLACE ORDER!
      const directUrl =
        saved.whatsappUrl ||
        buildWhatsAppClickToChatUrl(
          effectiveAdminNumber,
          saved.whatsappMessage || codWhatsappMessage
        );
      try {
        const win = window.open(directUrl, '_blank');
        if (!win || win.closed || typeof win.closed === 'undefined') {
          window.location.href = directUrl;
        }
      } catch {
        window.location.href = directUrl;
      }
    }
  };

  const handleCreateUpiOrder = async (): Promise<OrderRecord | null> => {
    const saved = await submitOrderToBackend('Online Payment (UPI)');
    if (saved) {
      setUpiCreatedOrder(saved);
    }
    return saved;
  };

  const handleCopyMessage = async (msg: string) => {
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedMessage(true);
      window.setTimeout(() => setCopiedMessage(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const codWhatsappMessage = createdOrder?.whatsappMessage
    ? createdOrder.whatsappMessage
    : generateWhatsAppOrderMessage({
        orderId: createdOrder?.id,
        customerName: effectiveName || 'Valued Customer',
        customerPhone: effectivePhone,
        items: items.map((i) => ({
          name: i.dish.name,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          customizationSummary: formatCustomizationSummary(i.customization),
        })),
        address: {
          label: validInitialSelectedAddress?.label || 'Home',
          houseDetails: validInitialSelectedAddress?.houseDetails || '',
          streetLocality: effectiveAddress || 'Address pending',
          landmark: validInitialSelectedAddress?.landmark || '',
          city: validInitialSelectedAddress?.city || '',
          pinCode: validInitialSelectedAddress?.pinCode || '',
          formattedAddress: effectiveAddress || 'Address pending',
          lat: activeCoords?.lat,
          lng: activeCoords?.lng,
        },
        deliveryDistanceKm:
          createdOrder?.deliveryDistanceKm ?? deliveryCheck?.distanceKm ?? null,
        specialInstructions,
        subtotal: totals.subtotal,
        deliveryFee: totals.deliveryFee,
        tax: totals.tax,
        discount: totals.discount,
        total: totals.total,
        paymentMethod: 'Cash on Delivery',
        orderDate: createdOrder?.createdAt,
      });

  const codWhatsappUrl =
    createdOrder?.whatsappUrl ||
    buildWhatsAppClickToChatUrl(effectiveAdminNumber, codWhatsappMessage);

  const isOnlinePaymentSelected =
    paymentMethod === 'Online Payment (UPI)' ||
    paymentMethod === 'UPI Instant Pay';
  const completedOrder = createdOrder || upiCreatedOrder;
  const orderCompleted = Boolean(completedOrder);
  const step3ItemCount = completedOrder
    ? completedOrder.items.reduce((acc, item) => acc + item.quantity, 0)
    : totals.itemCount;
  const step3DisplayTotal = completedOrder ? completedOrder.total : totals.total;

  const stepItems: { num: 1 | 2 | 3; label: string }[] = [
    { num: 1, label: 'Review Order' },
    { num: 2, label: 'Payment Method' },
    { num: 3, label: 'Place Order' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div
        data-testid="checkout-modal-surface"
        className="relative w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white border border-[#E6DCD3] text-[#18110D] shadow-2xl overflow-hidden"
      >
        {/* Clean White Header (matches CartDrawer) */}
        <div className="px-5 sm:px-6 py-4 bg-white border-b border-[#EFE8E1] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (checkoutStep > 1 && !orderCompleted) {
                  setError(null);
                  setCheckoutStep((prev) => (prev === 3 ? 2 : 1));
                } else {
                  onBackToCart();
                }
              }}
              aria-label={
                checkoutStep > 1 && !orderCompleted
                  ? 'Previous step'
                  : 'Back to cart'
              }
              className="w-9 h-9 rounded-full bg-[#FAF6F2] hover:bg-[#F3EAE2] border border-[#E6DCD3] text-[#18110D] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2
                id="checkout-modal-title"
                className="text-lg font-extrabold text-[#18110D] tracking-tight truncate"
              >
                Checkout
              </h2>
              <p className="text-xs text-[#7D6859] truncate">
                Step {checkoutStep} of 3 · {stepItems[checkoutStep - 1].label}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="w-9 h-9 rounded-full bg-[#FAF6F2] hover:bg-[#F3EAE2] border border-[#E6DCD3] text-[#5C493C] flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean 3-Step Indicator Bar */}
        <div className="px-5 sm:px-6 py-3 bg-[#FAF6F2] border-b border-[#EFE8E1]">
          <div className="grid grid-cols-3 gap-2">
            {stepItems.map((s) => {
              const isActive = checkoutStep === s.num;
              const isCompleted = checkoutStep > s.num || orderCompleted;
              const canJumpBack = s.num < checkoutStep && !orderCompleted;
              return (
                <button
                  key={s.num}
                  type="button"
                  disabled={!canJumpBack}
                  onClick={() => {
                    if (canJumpBack) {
                      setError(null);
                      setCheckoutStep(s.num);
                    }
                  }}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors ${
                    isActive
                      ? 'bg-white border-[#F26522] text-[#18110D] shadow-sm'
                      : isCompleted
                      ? 'bg-white border-emerald-200 text-[#18110D]'
                      : 'bg-transparent border-transparent text-[#8A7566]'
                  } ${canJumpBack ? 'cursor-pointer hover:border-[#F26522]/60' : 'cursor-default'}`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                      isActive
                        ? 'bg-[#F26522] text-white'
                        : isCompleted
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#E6DCD3] text-[#6E5A4C]'
                    }`}
                  >
                    {isCompleted && !isActive ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      s.num
                    )}
                  </span>
                  <span className="text-xs font-bold truncate">{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable White / Warm-Paper Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-[#FAF6F2] space-y-4">
          {!isRestaurantOpen && (
            <div
              data-testid="checkout-closed-notice"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 font-semibold leading-relaxed"
            >
              {closedNotice ||
                'Online ordering is currently unavailable. Ordering hours are 10:00 AM to 10:00 PM IST.'}
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-semibold">
              {error}
            </div>
          )}

          {/* ==================== STEP 1: REVIEW ORDER ==================== */}
          {checkoutStep === 1 && (
            <div className="space-y-4">
              {/* Food Items & Bill Summary Card */}
              <div className="rounded-2xl bg-white border border-[#E6DCD3] p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#18110D]">
                    Order Summary ({totals.itemCount}{' '}
                    {totals.itemCount === 1 ? 'item' : 'items'})
                  </h3>
                  <button
                    type="button"
                    onClick={onBackToCart}
                    className="text-xs font-semibold text-[#F26522] hover:underline"
                  >
                    Edit Cart
                  </button>
                </div>

                <div className="divide-y divide-[#EFE8E1]">
                  {items.map((item) => {
                    const custom = formatCustomizationSummary(
                      item.customization
                    );
                    return (
                      <div
                        key={item.cartItemId}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <FoodImage
                            src={item.dish.image}
                            alt={item.dish.name}
                            className="w-12 h-12 rounded-xl shrink-0 border border-[#EFE8E1]"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#18110D] truncate">
                              {item.dish.name}
                            </p>
                            <p className="text-xs text-[#6E5A4C] tabular-nums">
                              Qty: {item.quantity} × ₹{item.unitPrice}
                            </p>
                            {custom && (
                              <p className="text-[11px] text-[#8A7566] truncate">
                                {custom}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="text-sm font-bold text-[#18110D] tabular-nums shrink-0">
                          ₹{item.unitPrice * item.quantity}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-[#EFE8E1] space-y-1.5 text-xs text-[#5C493C]">
                  <div className="flex justify-between">
                    <span>Item Subtotal</span>
                    <span className="font-semibold text-[#18110D] tabular-nums">
                      ₹{totals.subtotal}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline pt-2 border-t border-[#EFE8E1] text-sm font-extrabold text-[#18110D]">
                    <span>Total Payable</span>
                    <span className="text-base text-[#F26522] tabular-nums">
                      ₹{totals.total}
                    </span>
                  </div>
                </div>
              </div>

              {/* Customer Name, Mobile Number, Email & Optional Instructions */}
              <div className="rounded-2xl bg-white border border-[#E6DCD3] p-4 space-y-3 shadow-sm">
                <div>
                  <label
                    htmlFor="checkout-customer-name"
                    className="block text-xs font-bold text-[#18110D] mb-1.5"
                  >
                    Your Name *
                  </label>
                  <input
                    id="checkout-customer-name"
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DFD3C8] text-sm text-[#18110D] placeholder-[#9B8878] focus:outline-none focus:border-[#F26522]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="checkout-customer-phone"
                    className="block text-xs font-bold text-[#18110D] mb-1.5"
                  >
                    Mobile Number
                  </label>
                  <input
                    id="checkout-customer-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={customerPhone}
                    onChange={(e) =>
                      setCustomerPhone(e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 16))
                    }
                    placeholder="Enter 10-digit mobile number"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DFD3C8] text-sm text-[#18110D] placeholder-[#9B8878] focus:outline-none focus:border-[#F26522]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="checkout-customer-email"
                    className="block text-xs font-bold text-[#18110D] mb-1.5"
                  >
                    Email Address (Optional)
                  </label>
                  <input
                    id="checkout-customer-email"
                    type="email"
                    autoComplete="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="e.g. name@gmail.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DFD3C8] text-sm text-[#18110D] placeholder-[#9B8878] focus:outline-none focus:border-[#F26522]"
                  />
                  {!user?.emailVerified && onVerifiedCustomerAuth && (
                    <CustomerEmailVerifyInline
                      email={customerEmail}
                      theme="light"
                      visitorToken={visitorToken}
                      onVerifiedSuccess={(verified) => {
                        onVerifiedCustomerAuth(verified);
                        const rem = verified.rememberedProfile;
                        if (rem) {
                          if (rem.fullName) setCustomerName(rem.fullName);
                          if (rem.mobileNumber) setCustomerPhone(rem.mobileNumber);
                          if (rem.email) setCustomerEmail(rem.email);
                          if (rem.deliveryAddress) {
                            setCustomerDeliveryAddress(rem.deliveryAddress);
                            if (
                              typeof rem.lat === 'number' &&
                              typeof rem.lng === 'number'
                            ) {
                              setCustomerSelectedDeliveryLocation({
                                lat: rem.lat,
                                lng: rem.lng,
                              });
                              setLocationConfirmed(true);
                              setIsEditingAddress(false);
                            }
                          }
                        }
                      }}
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="checkout-instructions"
                    className="block text-xs font-bold text-[#18110D] mb-1.5"
                  >
                    Special Instructions (Optional)
                  </label>
                  <input
                    id="checkout-instructions"
                    type="text"
                    value={specialInstructions}
                    onChange={(e) => setSpecialInstructions(e.target.value)}
                    placeholder="e.g. Less spicy, call on arrival"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DFD3C8] text-sm text-[#18110D] placeholder-[#9B8878] focus:outline-none focus:border-[#F26522]"
                  />
                </div>
              </div>

              {/* Delivery Address Section — Reuses Existing Address Without Duplicate Prompt */}
              <div className="rounded-2xl bg-white border border-[#E6DCD3] p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#F26522] shrink-0" />
                    <h3 className="text-sm font-extrabold text-[#18110D]">
                      Delivery Address
                    </h3>
                    {locationConfirmed && effectiveAddress && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </div>

                  {locationConfirmed && effectiveAddress && (
                    <button
                      type="button"
                      data-testid="checkout-edit-address-btn"
                      onClick={() => setIsEditingAddress((prev) => !prev)}
                      className="text-xs font-bold text-[#F26522] hover:underline inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>
                        {isEditingAddress ? 'Done' : 'Edit Address'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Confirmed Address Display (No Duplicate Location Request) */}
                {!isEditingAddress && locationConfirmed && effectiveAddress ? (
                  <div
                    data-testid="checkout-reused-address-card"
                    className="rounded-xl bg-[#FAF6F2] border border-[#E6DCD3] p-3.5 space-y-2.5"
                  >
                    {/* Explicit Dual Location Clarity Box: Admin Store vs Customer Delivery */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[#18110D]">
                        <div className="flex items-center gap-1.5 font-extrabold text-amber-800">
                          <Store className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>Store / Kitchen Location (Admin)</span>
                        </div>
                        <p className="text-[11px] mt-1 text-[#5A3816] font-medium leading-snug">
                          {RESTAURANT_ORIGIN_COORDINATES.address}
                        </p>
                        <span className="text-[10px] text-amber-700 font-bold block mt-0.5">
                          ✓ खाना इसी किचन से तैयार होकर निकलेगा (Dispatch Kitchen)
                        </span>
                      </div>

                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#18110D]">
                        <div className="flex items-center gap-1.5 font-extrabold text-emerald-800">
                          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>Your Delivery Destination (Customer)</span>
                        </div>
                        <p className="text-[11px] mt-1 font-bold text-emerald-950 leading-snug">
                          {effectiveAddress}
                        </p>
                        <span className="text-[10px] text-emerald-700 font-bold block mt-0.5">
                          ✓ खाना आपके इस पते पर पहुँचेगा (Customer Delivery)
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-[#6E5A4C]">
                      Using your confirmed delivery location. Click "Edit Address" only if you want to change it.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <button
                      type="button"
                      data-testid="checkout-use-current-location-btn"
                      onClick={() => void handleQuickGps()}
                      disabled={detectingGps}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-75 transition-colors"
                    >
                      <Navigation
                        className={`w-4 h-4 shrink-0 ${detectingGps ? 'animate-spin' : ''}`}
                      />
                      <span>
                        {detectingGps
                          ? `Detecting GPS Location... (${gpsSecondsLeft}s)`
                          : 'Use My Current Location'}
                      </span>
                    </button>

                    {customerCurrentGPSLocation && (
                      <div
                        data-testid="checkout-current-gps-card"
                        className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sky-900 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-sky-600" />
                            <span>Your Current Location</span>
                          </span>
                          {typeof customerCurrentGPSLocation.accuracyMeters ===
                            'number' && (
                            <span className="text-[11px] text-sky-800 tabular-nums">
                              ±{customerCurrentGPSLocation.accuracyMeters}m
                            </span>
                          )}
                        </div>
                        <p className="text-[#18110D] font-medium leading-snug">
                          {customerCurrentGPSLocation.address ||
                            `${customerCurrentGPSLocation.lat.toFixed(5)}, ${customerCurrentGPSLocation.lng.toFixed(5)}`}
                        </p>
                      </div>
                    )}

                    <GoogleMapLocationPicker
                      mapsApiKey={mapsApiKey}
                      lat={customerSelectedDeliveryLocation?.lat ?? null}
                      lng={customerSelectedDeliveryLocation?.lng ?? null}
                      currentGpsLocation={customerCurrentGPSLocation}
                      onCurrentGpsDetected={(gps) => {
                        setCustomerCurrentGPSLocation(gps);
                      }}
                      title="Select & Confirm Your Delivery Location"
                      heightClass="h-52"
                      showConfirmButton={true}
                      isConfirmed={locationConfirmed}
                      theme="light"
                      englishOnly={true}
                      onLocationPicked={(loc) => {
                        setCustomerDeliveryAddress(loc.formattedAddress);
                        setCustomerSelectedDeliveryLocation({
                          lat: loc.lat,
                          lng: loc.lng,
                        });
                        setLocationConfirmed(false);
                        setError(null);
                        setGpsFeedback({
                          text: `Location selected: ${loc.formattedAddress}. Click "Confirm Location" to continue.`,
                          tone: 'info',
                        });
                      }}
                      onConfirmLocation={(loc) => {
                        handleConfirmLocationSelection(
                          customerDeliveryAddress.trim() || loc.formattedAddress,
                          { lat: loc.lat, lng: loc.lng }
                        );
                      }}
                    />

                    <div>
                      <label
                        htmlFor="checkout-address-text"
                        className="block text-xs font-bold text-[#18110D] mb-1"
                      >
                        House / Street / Landmark *
                      </label>
                      <textarea
                        id="checkout-address-text"
                        rows={2}
                        value={customerDeliveryAddress}
                        onChange={(e) => {
                          setCustomerDeliveryAddress(e.target.value);
                          setCustomerSelectedDeliveryLocation(null);
                          setLocationConfirmed(false);
                        }}
                        placeholder="Enter house or flat number, street, landmark, and area"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DFD3C8] text-sm text-[#18110D] placeholder-[#9B8878] focus:outline-none focus:border-[#F26522]"
                      />
                    </div>

                    {!locationConfirmed &&
                      effectiveAddress.length >= 3 &&
                      activeCoords && (
                        <button
                          type="button"
                          data-testid="checkout-confirm-manual-location-btn"
                          onClick={() =>
                            handleConfirmLocationSelection(
                              effectiveAddress,
                              activeCoords
                            )
                          }
                          className="w-full py-2.5 px-4 rounded-xl bg-[#F26522] hover:bg-[#E04F16] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Confirm Location</span>
                        </button>
                      )}

                    {gpsFeedback && (
                      <div
                        className={`p-2.5 rounded-xl border text-xs font-medium space-y-1.5 ${
                          gpsFeedback.tone === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : gpsFeedback.tone === 'warn'
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-[#FAF6F2] border-[#E6DCD3] text-[#5C493C]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span>{gpsFeedback.text}</span>
                          {detectingGps && (
                            <span className="text-[11px] font-bold text-[#F26522] shrink-0 tabular-nums">
                              ~{gpsSecondsLeft}s left
                            </span>
                          )}
                        </div>
                        {detectingGps && (
                          <div className="w-full h-1.5 rounded-full bg-[#EFE8E1] overflow-hidden">
                            <div
                              className={`h-full rounded-full bg-[#F26522] transition-all duration-1000 ease-linear ${getGpsProgressWidthClass(
                                gpsSecondsLeft
                              )}`}
                            />
                          </div>
                        )}
                        {gpsFeedback.iframeBlocked &&
                          typeof window !== 'undefined' && (
                            <a
                              href={window.location.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-[#E04F16] text-white font-bold text-[11px] transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open in New Tab for Live GPS</span>
                            </a>
                          )}
                      </div>
                    )}

                    {cleanSavedAddresses.length > 0 && (
                      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
                        {cleanSavedAddresses.map((addr) => (
                          <button
                            key={addr.id}
                            type="button"
                            onClick={() => {
                              onSelectAddress(addr);
                              setCustomerName(
                                addr.recipientName || customerName
                              );
                              const addrText =
                                addr.formattedAddress || addr.streetLocality;
                              setCustomerDeliveryAddress(addrText);
                              if (isValidGpsCoordinates(addr.lat, addr.lng)) {
                                setCustomerSelectedDeliveryLocation({
                                  lat: addr.lat,
                                  lng: addr.lng,
                                });
                                setLocationConfirmed(true);
                                setIsEditingAddress(false);
                              } else {
                                setCustomerSelectedDeliveryLocation(null);
                                setLocationConfirmed(false);
                              }
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap transition-colors ${
                              selectedAddress?.id === addr.id
                                ? 'bg-[#FFF5ED] border-[#F26522] text-[#18110D]'
                                : 'bg-[#FAF6F2] border-[#E6DCD3] text-[#5C493C] hover:border-[#F26522]/50'
                            }`}
                          >
                            {addr.label}: {addr.streetLocality}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Address Overwrite Protection & Consent Controls */}
                    {isAddressModifiedFromSaved && (
                      <label className="flex items-start gap-2 pt-2 border-t border-[#EFE8E1] cursor-pointer text-xs text-[#18110D]">
                        <input
                          type="checkbox"
                          data-testid="checkout-update-default-address-checkbox"
                          checked={updateSavedDefaultAddress}
                          onChange={(e) =>
                            setUpdateSavedDefaultAddress(e.target.checked)
                          }
                          className="w-4 h-4 rounded accent-[#F26522] mt-0.5"
                        />
                        <span>
                          Also update my saved default address with this new location
                        </span>
                      </label>
                    )}
                  </div>
                )}

                {/* Remember Checkout Details Consent & Quick Clear Control */}
                <div className="pt-2.5 border-t border-[#EFE8E1] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer text-xs text-[#5C493C]">
                      <input
                        type="checkbox"
                        data-testid="checkout-remember-details-checkbox"
                        checked={rememberDetails}
                        onChange={async (e) => {
                          const next = e.target.checked;
                          setRememberDetails(next);
                          if (
                            next &&
                            !canRememberCheckoutDetails &&
                            !user?.emailVerified &&
                            onAcceptCookiesForMemory
                          ) {
                            await onAcceptCookiesForMemory();
                          }
                        }}
                        className="w-4 h-4 rounded accent-[#F26522]"
                      />
                      <span>
                        Remember my checkout details for faster future orders
                      </span>
                    </label>

                    {hasAnySavedMemory && onClearRememberedProfile && (
                      <button
                        type="button"
                        data-testid="checkout-clear-saved-btn"
                        onClick={() => {
                          void onClearRememberedProfile({ stopRemembering: true });
                          setCustomerName('');
                          setCustomerPhone('');
                          setCustomerEmail('');
                          setRememberDetails(false);
                        }}
                        className="text-[11px] font-bold text-[#C83E0B] hover:underline shrink-0"
                      >
                        Clear Saved Info
                      </button>
                    )}
                  </div>

                  {rememberDetails &&
                    !canRememberCheckoutDetails &&
                    !user?.emailVerified && (
                      <p className="text-[11px] text-[#7D6859]">
                        {cookieConsentStatus === 'declined'
                          ? 'Optional cookies are declined. Accept cookies or verify your email above to remember details.'
                          : 'Cookie consent is required to remember checkout details in this browser.'}
                      </p>
                    )}
                </div>
              </div>

              {/* Delivery Distance & Minimum Order Eligibility Status (White, English-only) */}
              <DeliveryEligibilityCard
                subtotal={totals.subtotal}
                lat={customerSelectedDeliveryLocation?.lat ?? null}
                lng={customerSelectedDeliveryLocation?.lng ?? null}
                addressText={effectiveAddress}
                config={settings.deliveryDistanceConfig}
                theme="light"
                englishOnly={true}
                onStatusChange={(res, isChecking) => {
                  setDeliveryCheck(res);
                  setCheckingDelivery(isChecking);
                }}
                onCoordsResolved={(coords) => {
                  setCustomerSelectedDeliveryLocation((prev) => prev || coords);
                }}
                onRequestGps={() => {
                  setIsEditingAddress(true);
                  void handleQuickGps();
                }}
              />
            </div>
          )}

          {/* ==================== STEP 2: SELECT PAYMENT METHOD ==================== */}
          {checkoutStep === 2 && (
            <div className="space-y-4">
              {/* Compact Delivery & Payable Recap (No duplicate location prompt) */}
              <div className="rounded-2xl bg-white border border-[#E6DCD3] p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7D6859]">
                    Delivering To
                  </p>
                  <p className="text-sm font-bold text-[#18110D] truncate">
                    {effectiveName} · {effectiveAddress}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7D6859]">
                    Total Payable
                  </p>
                  <p className="text-lg font-extrabold text-[#F26522] tabular-nums">
                    ₹{totals.total}
                  </p>
                </div>
              </div>

              {/* Two Clean Payment Options */}
              <div className="rounded-2xl bg-white border border-[#E6DCD3] p-4 space-y-3 shadow-sm">
                <h3 className="text-sm font-extrabold text-[#18110D]">
                  Select Payment Method
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {settings.codEnabled && (
                    <button
                      type="button"
                      data-testid="checkout-payment-cod-btn"
                      onClick={() => setPaymentMethod('Cash on Delivery')}
                      className={`p-4 rounded-xl border text-left flex items-start gap-3 transition-all ${
                        paymentMethod === 'Cash on Delivery'
                          ? 'bg-[#FFF5ED] border-[#F26522] ring-1 ring-[#F26522]/30 text-[#18110D]'
                          : 'bg-white border-[#E6DCD3] hover:border-[#D2C2B4] text-[#18110D]'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          paymentMethod === 'Cash on Delivery'
                            ? 'bg-[#F26522] text-white'
                            : 'bg-[#FAF6F2] text-[#F26522]'
                        }`}
                      >
                        <Banknote className="w-5 h-5" />
                      </span>
                      <div>
                        <p className="text-sm font-bold text-[#18110D]">
                          Cash on Delivery
                        </p>
                        <p className="text-xs text-[#6E5A4C] mt-0.5">
                          Pay cash when your order arrives
                        </p>
                      </div>
                    </button>
                  )}

                  {settings.upiEnabled && (
                    <button
                      type="button"
                      data-testid="checkout-payment-upi-btn"
                      onClick={() => setPaymentMethod('Online Payment (UPI)')}
                      className={`p-4 rounded-xl border text-left flex items-start gap-3 transition-all ${
                        isOnlinePaymentSelected
                          ? 'bg-[#FFF5ED] border-[#F26522] ring-1 ring-[#F26522]/30 text-[#18110D]'
                          : 'bg-white border-[#E6DCD3] hover:border-[#D2C2B4] text-[#18110D]'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isOnlinePaymentSelected
                            ? 'bg-[#F26522] text-white'
                            : 'bg-[#FAF6F2] text-[#F26522]'
                        }`}
                      >
                        <CreditCard className="w-5 h-5" />
                      </span>
                      <div>
                        <p className="text-sm font-bold text-[#18110D]">
                          Online Payment (UPI QR)
                        </p>
                        <p className="text-xs text-[#6E5A4C] mt-0.5">
                          Scan Fusion UPI QR code to pay
                        </p>
                      </div>
                    </button>
                  )}
                </div>
              </div>

              {/* Clean Scannable QR Code + Total Payable Beside It */}
              {isOnlinePaymentSelected && (
                <UpiPaymentFlow
                  mode="qr-only"
                  amount={upiCreatedOrder ? upiCreatedOrder.total : totals.total}
                  subtotal={
                    upiCreatedOrder ? upiCreatedOrder.subtotal : totals.subtotal
                  }
                  deliveryFee={
                    upiCreatedOrder
                      ? upiCreatedOrder.deliveryFee
                      : totals.deliveryFee
                  }
                  tax={upiCreatedOrder ? upiCreatedOrder.tax : totals.tax}
                  discount={
                    upiCreatedOrder ? upiCreatedOrder.discount : totals.discount
                  }
                  items={items.map((i) => ({
                    name: i.dish.name,
                    quantity: i.quantity,
                    unitPrice: i.unitPrice,
                    customizationSummary: formatCustomizationSummary(
                      i.customization
                    ),
                  }))}
                  specialInstructions={specialInstructions}
                  upiId={settings.upiId}
                  whatsappNumber={effectiveAdminNumber}
                  customerName={effectiveName || 'Valued Customer'}
                  customerPhone={effectivePhone}
                  deliveryAddress={effectiveAddress}
                  lat={activeCoords?.lat ?? null}
                  lng={activeCoords?.lng ?? null}
                  distanceKm={deliveryCheck?.distanceKm ?? null}
                  canProceedToOrder={canProceedToPayment}
                  isRestaurantOpen={isRestaurantOpen}
                  closedNotice={closedNotice}
                  isSubmittingOrder={submitting}
                  createdOrder={upiCreatedOrder}
                  onCreateUpiOrder={handleCreateUpiOrder}
                  onValidationBlocked={() => {
                    validateBeforeContinue(true);
                  }}
                />
              )}
            </div>
          )}

          {/* ==================== STEP 3: PLACE ORDER ==================== */}
          {checkoutStep === 3 && (
            <div className="space-y-4">
              {/* Final Order Overview Card */}
              <div className="rounded-2xl bg-white border border-[#E6DCD3] p-4 space-y-2.5 shadow-sm text-sm">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#EFE8E1]">
                  <span className="font-extrabold text-[#18110D]">
                    Final Order Details
                  </span>
                  {!orderCompleted && (
                    <button
                      type="button"
                      onClick={() => setCheckoutStep(1)}
                      className="text-xs font-semibold text-[#F26522] hover:underline"
                    >
                      Edit Details
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[#7D6859] block">Customer</span>
                    <span className="font-bold text-[#18110D]">
                      {effectiveName}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#7D6859] block">Payment Method</span>
                    <span className="font-bold text-[#18110D]">
                      {isOnlinePaymentSelected
                        ? 'Online Payment (UPI QR)'
                        : 'Cash on Delivery'}
                    </span>
                  </div>
                </div>

                <div className="text-xs">
                  <span className="text-[#7D6859] block">Delivery Address</span>
                  <span className="font-semibold text-[#18110D] leading-snug">
                    {effectiveAddress}
                  </span>
                </div>

                <div className="pt-2 border-t border-[#EFE8E1] flex items-center justify-between text-sm">
                  <span className="font-bold text-[#5C493C]">
                    Total Payable ({step3ItemCount}{' '}
                    {step3ItemCount === 1 ? 'item' : 'items'})
                  </span>
                  <span className="text-lg font-extrabold text-[#F26522] tabular-nums">
                    ₹{step3DisplayTotal}
                  </span>
                </div>
              </div>

              {/* CASH ON DELIVERY FLOW */}
              {!isOnlinePaymentSelected ? (
                !createdOrder ? (
                  <div className="rounded-2xl bg-white border border-[#E6DCD3] p-5 space-y-4 shadow-sm">
                    <div className="space-y-1">
                      <h3 className="text-base font-extrabold text-[#18110D]">
                        Confirm Cash on Delivery Order
                      </h3>
                      <p className="text-xs text-[#6E5A4C]">
                        Click Place Order below to confirm your order and send the complete details on WhatsApp.
                      </p>
                    </div>

                    <button
                      type="button"
                      data-testid="checkout-cod-place-order-btn"
                      disabled={submitting || !isRestaurantOpen}
                      onClick={() => void handlePlaceCodOrder()}
                      className="w-full py-3.5 px-5 rounded-full bg-[#F26522] hover:bg-[#E04F16] disabled:bg-[#E6DCD3] disabled:text-[#8A7566] disabled:cursor-not-allowed text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-colors"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Placing Order...</span>
                        </>
                      ) : !isRestaurantOpen ? (
                        <span>Ordering Closed (Opens 10:00 AM IST)</span>
                      ) : (
                        <span>Place Order · ₹{totals.total}</span>
                      )}
                    </button>
                  </div>
                ) : (
                  <div
                    data-testid="cod-order-placed-card"
                    className="rounded-2xl bg-white border border-[#E6DCD3] p-5 space-y-4 shadow-sm"
                  >
                    <div className="rounded-xl bg-[#FAF6F2] border border-[#E6DCD3] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[#18110D]">
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                          <span className="text-sm font-bold">
                            Order #{createdOrder.id} Placed
                          </span>
                        </div>
                        <span className="text-xs font-bold text-[#F26522]">
                          Cash on Delivery
                        </span>
                      </div>
                      <p className="text-xs text-emerald-800 font-semibold">
                        ✓ Your order has been placed and sent to WhatsApp.
                      </p>
                    </div>

                    {/* My Location Section */}
                    <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                          <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>My Location</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsEditingAddress((prev) => !prev)}
                          className="text-xs font-bold text-emerald-700 hover:underline inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isEditingAddress ? 'Done' : 'Edit Location'}</span>
                        </button>
                      </div>
                      <p className="text-xs text-[#18110D] font-semibold leading-snug">
                        {effectiveAddress || 'No delivery address specified'}
                      </p>
                      {isEditingAddress && (
                        <div className="space-y-2 pt-2 border-t border-emerald-200">
                          <input
                            type="text"
                            value={customerDeliveryAddress}
                            onChange={(e) => setCustomerDeliveryAddress(e.target.value)}
                            placeholder="Enter new delivery address or landmark"
                            className="w-full px-3 py-2 rounded-xl bg-white border border-emerald-300 text-xs text-[#18110D] focus:outline-none focus:border-emerald-600"
                          />
                          <button
                            type="button"
                            onClick={() => void handleQuickGps()}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1"
                          >
                            <Navigation className="w-3 h-3" />
                            <span>Re-detect GPS Location</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {isRestaurantOpen ? (
                      <div className="flex flex-col gap-2.5">
                        <a
                          href={codWhatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="cod-continue-whatsapp-btn"
                          className="w-full py-3.5 px-5 rounded-full bg-[#25D366] hover:bg-[#20BD5A] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-colors"
                        >
                          <MessageSquare className="w-4 h-4 shrink-0" />
                          <span>Re-open WhatsApp</span>
                        </a>

                        <button
                          type="button"
                          data-testid="checkout-order-another-btn"
                          onClick={() => {
                            setCreatedOrder(null);
                            setClientOrderKey(
                              `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
                            );
                            setCheckoutStep(1);
                          }}
                          className="w-full py-2.5 px-4 rounded-xl bg-[#F4ECE4] hover:bg-[#EAE0D6] text-[#18110D] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#F26522]" />
                          <span>Order More Items</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled
                        data-testid="cod-continue-whatsapp-btn"
                        className="w-full py-3.5 px-5 rounded-full bg-[#E6DCD3] text-[#8A7566] font-bold text-sm flex items-center justify-center gap-2 cursor-not-allowed"
                      >
                        <MessageSquare className="w-4 h-4 shrink-0" />
                        <span>Ordering Closed (Opens 10:00 AM IST)</span>
                      </button>
                    )}

                    <div className="flex items-center justify-between gap-2 text-xs text-[#7D6859]">
                      <span>Pay ₹{step3DisplayTotal} upon delivery.</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyMessage(codWhatsappMessage)}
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
                )
              ) : (
                /* ONLINE PAYMENT (UPI QR) CONFIRMATION FLOW */
                <UpiPaymentFlow
                  mode="confirm-only"
                  onViewQr={() => setCheckoutStep(2)}
                  amount={upiCreatedOrder ? upiCreatedOrder.total : totals.total}
                  subtotal={
                    upiCreatedOrder ? upiCreatedOrder.subtotal : totals.subtotal
                  }
                  deliveryFee={
                    upiCreatedOrder
                      ? upiCreatedOrder.deliveryFee
                      : totals.deliveryFee
                  }
                  tax={upiCreatedOrder ? upiCreatedOrder.tax : totals.tax}
                  discount={
                    upiCreatedOrder ? upiCreatedOrder.discount : totals.discount
                  }
                  items={items.map((i) => ({
                    name: i.dish.name,
                    quantity: i.quantity,
                    unitPrice: i.unitPrice,
                    customizationSummary: formatCustomizationSummary(
                      i.customization
                    ),
                  }))}
                  specialInstructions={specialInstructions}
                  upiId={settings.upiId}
                  whatsappNumber={effectiveAdminNumber}
                  customerName={effectiveName || 'Valued Customer'}
                  customerPhone={effectivePhone}
                  deliveryAddress={effectiveAddress}
                  lat={activeCoords?.lat ?? null}
                  lng={activeCoords?.lng ?? null}
                  distanceKm={deliveryCheck?.distanceKm ?? null}
                  canProceedToOrder={canProceedToPayment}
                  isRestaurantOpen={isRestaurantOpen}
                  closedNotice={closedNotice}
                  disabledReason={
                    !locationConfirmed
                      ? 'Please confirm your delivery location before continuing.'
                      : !isDeliveryEligible
                      ? deliveryCheck?.messageEn ||
                        'Please verify your delivery address and minimum order amount (₹80).'
                      : null
                  }
                  isSubmittingOrder={submitting}
                  createdOrder={upiCreatedOrder}
                  onCreateUpiOrder={handleCreateUpiOrder}
                  onValidationBlocked={() => {
                    validateBeforeContinue(true);
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* Clean White Footer Actions for Steps 1 & 2 (and Close on completion) */}
        {checkoutStep === 1 && (
          <div className="px-5 sm:px-6 py-4 bg-white border-t border-[#EFE8E1] flex items-center justify-between gap-3">
            <div>
              <span className="text-[11px] text-[#7D6859] block">
                Total Payable
              </span>
              <span className="text-lg font-extrabold text-[#18110D] tabular-nums">
                ₹{totals.total}
              </span>
            </div>

            <button
              type="button"
              data-testid="checkout-continue-to-payment-btn"
              onClick={handleGoToStep2}
              disabled={checkingDelivery || !isRestaurantOpen}
              className="px-6 py-3 rounded-full bg-[#F26522] hover:bg-[#E04F16] disabled:bg-[#E6DCD3] disabled:text-[#8A7566] disabled:cursor-not-allowed text-white font-bold text-sm inline-flex items-center gap-2 shadow-md transition-colors"
            >
              <span>
                {!isRestaurantOpen
                  ? 'Ordering Closed'
                  : checkingDelivery
                  ? 'Checking Delivery...'
                  : 'Continue to Payment'}
              </span>
              {isRestaurantOpen && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        )}

        {checkoutStep === 2 && (
          <div className="px-5 sm:px-6 py-4 bg-white border-t border-[#EFE8E1] flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setCheckoutStep(1);
              }}
              className="px-4 py-2.5 rounded-full bg-[#FAF6F2] hover:bg-[#F3EAE2] border border-[#E6DCD3] text-[#18110D] font-bold text-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <button
              type="button"
              data-testid="checkout-continue-to-place-order-btn"
              disabled={!isRestaurantOpen}
              onClick={() => {
                setError(null);
                if (!validateBeforeContinue(true)) return;
                setCheckoutStep(3);
              }}
              className="px-6 py-3 rounded-full bg-[#F26522] hover:bg-[#E04F16] disabled:bg-[#E6DCD3] disabled:text-[#8A7566] disabled:cursor-not-allowed text-white font-bold text-sm inline-flex items-center gap-2 shadow-md transition-colors"
            >
              <span>
                {isRestaurantOpen
                  ? 'Continue to Place Order'
                  : 'Ordering Closed'}
              </span>
              {isRestaurantOpen && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        )}

        {checkoutStep === 3 && orderCompleted && (
          <div className="px-5 sm:px-6 py-3.5 bg-white border-t border-[#EFE8E1] flex items-center justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-full bg-[#FAF6F2] hover:bg-[#F3EAE2] border border-[#E6DCD3] text-[#18110D] font-bold text-xs transition-colors"
            >
              Done
            </button>
          </div>
        )}
      </div>

      <ValidationReminderModal
        reminder={validationReminder}
        onClose={() => setValidationReminder(null)}
      />
    </div>
  );
};
