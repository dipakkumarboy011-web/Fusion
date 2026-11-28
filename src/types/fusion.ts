export type CategoryId =
  | 'all'
  | 'best-sellers'
  | 'combo-offers'
  | 'chinese-veg'
  | 'chinese-non-veg'
  | 'rice-biryani'
  | 'rolls'
  | 'soups'
  | 'beverages'
  | 'tawa-tandoor'
  | 'salad-raita'
  | 'dal'
  | 'indian-veg'
  | 'indian-non-veg'
  | 'mutton'
  | 'veg-starters'
  | 'non-veg-starters'
  | 'breakfast'
  | 'burgers'
  | 'pizza'
  | 'thali'
  | 'rice-meat-sides';

export interface FoodCategory {
  id: CategoryId;
  name: string;
  subtitle: string;
  image: string;
  dishCount: number;
}

export type SpiceLevel = 'Mild' | 'Medium' | 'Spicy' | 'Extra Fiery';

export type DishPortion = 'Half' | 'Full';

export interface AddonOption {
  id: string;
  name: string;
  price: number;
  isVeg: boolean;
}

export interface DishCustomizationConfig {
  allowSpiceLevel: boolean;
  allowExtraCheese: boolean;
  extraCheesePrice?: number;
  availableAddons: AddonOption[];
}

export interface Dish {
  id: string;
  name: string;
  description: string;
  price: number;
  halfPrice?: number;
  fullPrice?: number;
  halfLabel?: string;
  fullLabel?: string;
  unitLabel?: string;
  searchAliases?: string[];
  requiresPortionSelection?: boolean;
  isBestSeller?: boolean;
  bestSellerRank?: number;
  priceConfirmationNote?: string;
  categoryId: CategoryId;
  restaurantId: string;
  restaurantName: string;
  image: string;
  isVeg: boolean;
  rating: number;
  reviewCount: number;
  prepTimeMinutes: string;
  featured: boolean;
  available: boolean;
  isSampleInventory?: boolean;
  customizationConfig: DishCustomizationConfig;
}

export interface Restaurant {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  deliveryEstimate: string;
  deliveryFee: number;
  image: string;
  locationArea: string;
  featuredDishIds: string[];
}

export interface CustomizationSelection {
  portion?: DishPortion;
  spiceLevel?: SpiceLevel;
  extraCheese?: boolean;
  selectedAddons: AddonOption[];
  specialInstructions?: string;
}

export interface CartItem {
  cartItemId: string;
  dish: Dish;
  quantity: number;
  customization: CustomizationSelection;
  unitPrice: number;
}

export type AddressLabel = 'Home' | 'Work' | 'Other';

export interface SavedAddress {
  id: string;
  userId: string;
  visitorId?: string;
  label: AddressLabel;
  recipientName: string;
  phone: string;
  houseDetails: string;
  streetLocality: string;
  landmark: string;
  city: string;
  pinCode: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  isDefault: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type UserRole = 'customer' | 'admin' | 'owner';

export interface StaffPermissions {
  canManageOrders: boolean;
  canVerifyPayments: boolean;
  canManageMenu: boolean;
}

export interface CustomerUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  avatar: string;
  role: UserRole;
  permissions?: StaffPermissions;
  authProvider: 'google' | 'google_workspace_session' | 'staff_password' | 'owner_password';
  emailVerified?: boolean;
  rememberCheckoutDetails?: boolean;
  favouriteDishIds: string[];
  createdAt: string;
  lastActiveAt?: string;
  disabled?: boolean;
}

export type OrderStage =
  | 'Order Placed'
  | 'Order Accepted'
  | 'Preparing Food'
  | 'Ready for Pickup'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Rejected';

export type PaymentMethodType =
  | 'Cash on Delivery'
  | 'Online Payment (UPI)'
  | 'UPI Instant Pay';

export type PaymentVerificationStatus =
  | 'Awaiting Payment Screenshot'
  | 'Payment Under Verification'
  | 'Payment Verified'
  | 'Payment Rejected';

export interface AdminDeliveryOrigin {
  lat: number;
  lng: number;
  addressLabel: string;
  plusCode?: string;
  updatedAt: string;
  updatedBy?: string;
  isConfigured?: boolean;
}

export interface DeliveryDistanceRulesConfig {
  minOrderAmount: number;
  tier2Amount: number;
  tier3Amount: number;
  tier4Amount: number;
  tier5Amount: number;
  extraKmStepAmount: number;
}

export interface OrderRecord {
  id: string;
  userId: string;
  visitorId?: string;
  hiddenFromHistory?: boolean;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  items: {
    dishId: string;
    dishName: string;
    isVeg: boolean;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    image: string;
    customizationSummary: string;
    portion?: DishPortion;
    extraCheese?: boolean;
    selectedAddonIds?: string[];
  }[];
  address: SavedAddress;
  specialInstructions: string;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethodType;
  paymentStatus: 'Pending Collection' | 'Paid Verified';
  paymentVerificationStatus?: PaymentVerificationStatus;
  deliveryDistanceKm?: number;
  eligibleDistanceKm?: number;
  distanceSource?: string;
  deliveryEligibilityStatus?: 'Eligible' | 'Outside Range' | 'Unverified';
  confirmationStatus: 'Pending WhatsApp Confirmation' | 'Confirmed by Restaurant' | 'Cancelled';
  stage: OrderStage;
  estimatedDeliveryMinutes: number;
  whatsappMessage: string;
  whatsappUrl: string;
  assignedWhatsappNumber?: string;
  createdAt: string;
  updatedAt: string;
  statusHistory: {
    stage: OrderStage;
    timestamp: string;
    note: string;
  }[];
}

export interface AccountingOrderSummary {
  orderId: string;
  createdAt: string;
  archivedAt: string;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethodType;
  paymentStatus: 'Pending Collection' | 'Paid Verified';
  paymentVerificationStatus?: PaymentVerificationStatus;
  stage: OrderStage;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorEmail: string;
  actorRole: UserRole | 'system' | 'cron' | 'anonymous';
  action: string;
  targetType: 'auth' | 'order' | 'payment' | 'settings' | 'location' | 'menu' | 'staff' | 'retention' | 'security';
  targetId?: string;
  outcome: 'success' | 'denied';
  details: string;
}

export interface RetentionCleanupReport {
  ranAt: string;
  retentionHours: number;
  deletedOrdersCount: number;
  archivedAccountingCount: number;
  preservedActiveOrdersCount: number;
  deletedAddressesCount: number;
  deletedCustomersCount: number;
  prunedSessionsCount: number;
  deletedRememberedProfilesCount?: number;
}

export type CookieConsentStatus = 'unset' | 'accepted' | 'declined';

export interface CookieConsentPreferences {
  status: CookieConsentStatus;
  rememberCheckoutDetails: boolean;
  updatedAt: string;
  expiresAtMs?: number;
}

export interface DirectCustomerProfile {
  name: string;
  phone: string;
  email: string;
  addressText: string;
  lat?: number;
  lng?: number;
  consentToSave: boolean;
  updatedAt?: string;
  expiresAtMs?: number;
}

export interface RememberedCustomerProfileRecord {
  id: string;
  ownerType: 'verified_email' | 'visitor';
  ownerKey: string;
  fullName: string;
  mobileNumber: string;
  email: string;
  deliveryAddress: string;
  lat?: number;
  lng?: number;
  rememberDetails: boolean;
  verifiedEmail?: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAtMs: number;
}

export interface FusionSettings {
  restaurantName: string;
  tagline: string;
  whatsappNumber: string;
  secondaryWhatsappNumber?: string;
  defaultDeliveryFee: number;
  freeDeliveryThreshold: number;
  taxRatePercent: number;
  codEnabled: boolean;
  upiEnabled: boolean;
  upiId: string;
  isAcceptingOrders: boolean;
  supportEmail: string;
  supportPhone: string;
  kitchenAddress: string;
  deliveryDistanceConfig?: DeliveryDistanceRulesConfig;
}

export interface CustomerReview {
  id: string;
  authorName: string;
  authorInitials: string;
  location: string;
  rating: number;
  comment: string;
  dishOrdered: string;
  dateLabel: string;
  isDemoContent: boolean;
}
