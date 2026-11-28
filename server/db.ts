import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AccountingOrderSummary,
  AdminDeliveryOrigin,
  AuditLogEntry,
  CustomerUser,
  Dish,
  FusionSettings,
  OrderRecord,
  RememberedCustomerProfileRecord,
  Restaurant,
  RetentionCleanupReport,
  SavedAddress,
  UserRole,
} from '../src/types/fusion.ts';
import {
  INITIAL_DISHES,
  INITIAL_RESTAURANTS,
  INITIAL_SETTINGS,
  MENU_VERSION,
} from '../src/data/initialData.ts';
import { normalizeWhatsAppNumber } from '../src/utils/ordering.ts';
import {
  DEFAULT_DELIVERY_DISTANCE_CONFIG,
  normalizeDeliveryDistanceConfig,
} from '../src/utils/deliveryRules.ts';
import {
  getSigningSecret,
  normalizeEmail,
  timingSafeCompareStrings,
} from './security.ts';

export const SESSION_DURATION_MS = 75 * 24 * 60 * 60 * 1000; // 75 days
export const DATA_RETENTION_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours (3 days)

export interface SessionRecord {
  token: string;
  userId: string;
  emailVerified?: boolean;
  createdAt: string;
  expiresAt: number;
}

export interface VisitorConsentPrefRecord {
  accepted: boolean;
  rememberCheckoutDetails: boolean;
  updatedAt: string;
  expiresAtMs: number;
}

export interface OwnerAuthRecord {
  email: string;
  passwordHash: string;
  updatedAt: string;
}

export interface StaffCredentialRecord {
  passwordHash: string;
  tokenEpoch: number;
  updatedAt: string;
}

export interface DatabaseSchema {
  menuVersion?: string;
  users: CustomerUser[];
  sessions: SessionRecord[];
  revokedTokens?: string[];
  userTokenEpochs?: Record<string, number>;
  ownerAuth?: OwnerAuthRecord;
  staffCredentials: Record<string, StaffCredentialRecord>;
  addresses: SavedAddress[];
  orders: OrderRecord[];
  rememberedCustomerProfiles?: RememberedCustomerProfileRecord[];
  visitorConsentPrefs?: Record<string, VisitorConsentPrefRecord>;
  accountingSummaries: AccountingOrderSummary[];
  auditLogs: AuditLogEntry[];
  lastRetentionRun?: RetentionCleanupReport;
  dishes: Dish[];
  restaurants: Restaurant[];
  settings: FusionSettings;
  whatsappDispatchSequence?: number;
  deliveryOrigin: AdminDeliveryOrigin;
}

export const FIXED_ORIGIN_PLUS_CODE = 'H85J+MF6, Kuchaikote, Bihar 841501, India';

export const DEFAULT_DELIVERY_ORIGIN: AdminDeliveryOrigin = {
  plusCode: FIXED_ORIGIN_PLUS_CODE,
  lat: 26.5591625,
  lng: 84.3311406,
  addressLabel: 'Fusion Restaurant — H85J+MF6, Kuchaikote, Bihar 841501, India',
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
  isConfigured: true,
};

const BUNDLED_DATA_DIR = path.resolve(process.cwd(), 'data');
const BUNDLED_DB_PATH = path.join(BUNDLED_DATA_DIR, 'fusion-db.json');
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const RUNTIME_DATA_DIR = IS_VERCEL
  ? path.join(os.tmpdir(), 'fusion-data')
  : BUNDLED_DATA_DIR;
const RUNTIME_DB_PATH = path.join(RUNTIME_DATA_DIR, 'fusion-db.json');

const KV_STORAGE_KEY = 'fusion:db:v1';

function getKvConfig(): { url: string; token: string } | null {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  )
    .trim()
    .replace(/\/$/, '');
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  if (url && token) {
    return { url, token };
  }
  return null;
}

export function getKvConfigPublicCheck(): boolean {
  return Boolean(getKvConfig());
}

function createInitialDb(): DatabaseSchema {
  return {
    menuVersion: MENU_VERSION,
    users: [],
    sessions: [],
    revokedTokens: [],
    userTokenEpochs: {},
    staffCredentials: {},
    addresses: [],
    orders: [],
    rememberedCustomerProfiles: [],
    visitorConsentPrefs: {},
    accountingSummaries: [],
    auditLogs: [],
    dishes: INITIAL_DISHES,
    restaurants: INITIAL_RESTAURANTS,
    whatsappDispatchSequence: 0,
    settings: {
      ...INITIAL_SETTINGS,
      deliveryDistanceConfig: { ...DEFAULT_DELIVERY_DISTANCE_CONFIG },
      whatsappNumber:
        process.env.FUSION_WHATSAPP_NUMBER &&
        process.env.FUSION_WHATSAPP_NUMBER !== 'YOUR_PRIVATE_NUMBER'
          ? normalizeWhatsAppNumber(process.env.FUSION_WHATSAPP_NUMBER) ||
            INITIAL_SETTINGS.whatsappNumber
          : INITIAL_SETTINGS.whatsappNumber,
      secondaryWhatsappNumber:
        process.env.FUSION_SECONDARY_WHATSAPP_NUMBER &&
        process.env.FUSION_SECONDARY_WHATSAPP_NUMBER !== 'YOUR_PRIVATE_NUMBER'
          ? normalizeWhatsAppNumber(
              process.env.FUSION_SECONDARY_WHATSAPP_NUMBER
            ) || INITIAL_SETTINGS.secondaryWhatsappNumber
          : INITIAL_SETTINGS.secondaryWhatsappNumber,
    },
    deliveryOrigin: { ...DEFAULT_DELIVERY_ORIGIN },
  };
}

function parseTimestampMs(iso?: string): number | null {
  if (!iso) return null;
  const parsed = new Date(iso).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

function isRecordOlderThanRetention(iso: string | undefined, nowMs: number): boolean {
  const ms = parseTimestampMs(iso);
  if (ms === null) return false;
  return nowMs - ms >= DATA_RETENTION_TTL_MS;
}

function normalizeUserRecord(user: CustomerUser): CustomerUser {
  const email = normalizeEmail(user.email);
  return {
    ...user,
    email,
    role: 'customer',
    permissions: undefined,
    favouriteDishIds: Array.isArray(user.favouriteDishIds) ? user.favouriteDishIds : [],
    lastActiveAt: user.lastActiveAt || user.createdAt || new Date().toISOString(),
    disabled: Boolean(user.disabled),
  };
}

function hydrateAndUpgradeDb(parsed: Partial<DatabaseSchema>): {
  db: DatabaseSchema;
  changed: boolean;
} {
  const needsMenuUpgrade = parsed.menuVersion !== MENU_VERSION;

  let syncedDishes: Dish[];
  if (needsMenuUpgrade || !parsed.dishes || parsed.dishes.length === 0) {
    const customAdminDishes = (parsed.dishes || []).filter(
      (d) => d.isSampleInventory === false
    );
    syncedDishes = [...customAdminDishes, ...INITIAL_DISHES];
  } else {
    syncedDishes = parsed.dishes.map((d) => {
      const canonical = INITIAL_DISHES.find((init) => init.id === d.id);
      if (canonical && d.isSampleInventory !== false) {
        return {
          ...canonical,
          available: d.available,
        };
      }
      return d;
    });
  }

  const rawAddresses = parsed.addresses || [];
  const cleanedAddresses = rawAddresses.filter((addr) => {
    const combined = `${addr.formattedAddress || ''} ${addr.streetLocality || ''}`.toLowerCase();
    if (combined.includes('h85j+mf6')) {
      return false;
    }
    if (
      typeof addr.lat === 'number' &&
      typeof addr.lng === 'number' &&
      Math.abs(addr.lat - 12.9716) < 0.002 &&
      Math.abs(addr.lng - 77.5946) < 0.002 &&
      !combined.includes('bengaluru') &&
      !combined.includes('bangalore') &&
      !combined.includes('indiranagar')
    ) {
      return false;
    }
    return true;
  });
  const needsAddressCleanup = cleanedAddresses.length !== rawAddresses.length;

  const envWhatsapp =
    process.env.FUSION_WHATSAPP_NUMBER &&
    process.env.FUSION_WHATSAPP_NUMBER !== 'YOUR_PRIVATE_NUMBER'
      ? normalizeWhatsAppNumber(process.env.FUSION_WHATSAPP_NUMBER)
      : '';

  const envSecondaryWhatsapp =
    process.env.FUSION_SECONDARY_WHATSAPP_NUMBER &&
    process.env.FUSION_SECONDARY_WHATSAPP_NUMBER !== 'YOUR_PRIVATE_NUMBER'
      ? normalizeWhatsAppNumber(process.env.FUSION_SECONDARY_WHATSAPP_NUMBER)
      : '';

  const needsZeroFeeUpgrade =
    parsed.settings?.defaultDeliveryFee !== 0 ||
    parsed.settings?.freeDeliveryThreshold !== 0 ||
    parsed.settings?.taxRatePercent !== 0;

  const loadedDb: DatabaseSchema = {
    menuVersion: MENU_VERSION,
    users: (parsed.users || []).map((u) => normalizeUserRecord(u)),
    sessions: (parsed.sessions || []).filter((s) => s.expiresAt > Date.now()),
    revokedTokens: (parsed.revokedTokens || []).slice(-200),
    userTokenEpochs: parsed.userTokenEpochs || {},
    staffCredentials: {},
    addresses: cleanedAddresses.map((addr) => ({
      ...addr,
      createdAt: addr.createdAt || addr.updatedAt || new Date().toISOString(),
      updatedAt: addr.updatedAt || addr.createdAt || new Date().toISOString(),
    })),
    orders: parsed.orders || [],
    rememberedCustomerProfiles: Array.isArray(parsed.rememberedCustomerProfiles)
      ? parsed.rememberedCustomerProfiles
      : [],
    visitorConsentPrefs:
      parsed.visitorConsentPrefs && typeof parsed.visitorConsentPrefs === 'object'
        ? parsed.visitorConsentPrefs
        : {},
    accountingSummaries: (parsed.accountingSummaries || []).slice(-5000),
    auditLogs: (parsed.auditLogs || []).slice(0, 500),
    lastRetentionRun: parsed.lastRetentionRun,
    dishes: syncedDishes,
    restaurants: needsMenuUpgrade
      ? INITIAL_RESTAURANTS
      : parsed.restaurants && parsed.restaurants.length > 0
        ? parsed.restaurants.map((r) => ({ ...r, deliveryFee: 0 }))
        : INITIAL_RESTAURANTS,
    whatsappDispatchSequence:
      typeof parsed.whatsappDispatchSequence === 'number' &&
      Number.isFinite(parsed.whatsappDispatchSequence) &&
      parsed.whatsappDispatchSequence >= 0
        ? Math.floor(parsed.whatsappDispatchSequence)
        : 0,
    settings: {
      ...INITIAL_SETTINGS,
      ...(parsed.settings || {}),
      defaultDeliveryFee: 0,
      freeDeliveryThreshold: 0,
      taxRatePercent: 0,
      deliveryDistanceConfig: normalizeDeliveryDistanceConfig(
        parsed.settings?.deliveryDistanceConfig
      ),
      upiId:
        parsed.settings?.upiId && parsed.settings.upiId !== 'fusionkitchen@upi'
          ? parsed.settings.upiId
          : INITIAL_SETTINGS.upiId,
      whatsappNumber:
        normalizeWhatsAppNumber(
          envWhatsapp ||
            parsed.settings?.whatsappNumber ||
            INITIAL_SETTINGS.whatsappNumber
        ) || INITIAL_SETTINGS.whatsappNumber,
      secondaryWhatsappNumber:
        normalizeWhatsAppNumber(
          envSecondaryWhatsapp ||
            parsed.settings?.secondaryWhatsappNumber ||
            INITIAL_SETTINGS.secondaryWhatsappNumber ||
            ''
        ) || INITIAL_SETTINGS.secondaryWhatsappNumber,
    },
    deliveryOrigin: { ...DEFAULT_DELIVERY_ORIGIN },
  };

  return {
    db: loadedDb,
    changed: needsMenuUpgrade || needsAddressCleanup || needsZeroFeeUpgrade,
  };
}

function writeLocalDbFile(data: DatabaseSchema): void {
  try {
    if (!fs.existsSync(RUNTIME_DATA_DIR)) {
      fs.mkdirSync(RUNTIME_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(RUNTIME_DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Local DB write skipped:', err instanceof Error ? err.message : err);
  }
}

function loadInitialLocalDatabase(): DatabaseSchema {
  const sourcePath = fs.existsSync(RUNTIME_DB_PATH)
    ? RUNTIME_DB_PATH
    : fs.existsSync(BUNDLED_DB_PATH)
      ? BUNDLED_DB_PATH
      : null;

  if (!sourcePath) {
    const initial = createInitialDb();
    writeLocalDbFile(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(sourcePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    const { db: hydrated, changed } = hydrateAndUpgradeDb(parsed);
    if (changed || (!IS_VERCEL && !fs.existsSync(RUNTIME_DB_PATH))) {
      writeLocalDbFile(hydrated);
    }
    return hydrated;
  } catch (err) {
    console.error('Error loading database, reinitializing:', err);
    return createInitialDb();
  }
}

export let db: DatabaseSchema = loadInitialLocalDatabase();
let lastKvSyncMs = 0;
const KV_SYNC_TTL_MS = 2000;

export async function syncDatabaseFromRemoteIfConfigured(): Promise<void> {
  const kv = getKvConfig();
  if (!kv) return;

  const now = Date.now();
  if (now - lastKvSyncMs < KV_SYNC_TTL_MS) return;

  try {
    const res = await fetch(`${kv.url}/get/${encodeURIComponent(KV_STORAGE_KEY)}`, {
      headers: { Authorization: `Bearer ${kv.token}` },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { result?: string | null };
    lastKvSyncMs = now;
    if (data.result) {
      const parsed = JSON.parse(data.result) as Partial<DatabaseSchema>;
      const { db: hydrated } = hydrateAndUpgradeDb(parsed);
      db = hydrated;
    } else {
      await persistDatabaseToRemote();
    }
  } catch (err) {
    console.warn('Remote KV sync skipped:', err instanceof Error ? err.message : err);
  }
}

async function persistDatabaseToRemote(): Promise<void> {
  const kv = getKvConfig();
  if (!kv) return;
  try {
    await fetch(`${kv.url}/set/${encodeURIComponent(KV_STORAGE_KEY)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kv.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(JSON.stringify(db)),
      signal: AbortSignal.timeout(3000),
    });
    lastKvSyncMs = Date.now();
  } catch (err) {
    console.warn('Remote KV write skipped:', err instanceof Error ? err.message : err);
  }
}

export function saveDatabase(): void {
  writeLocalDbFile(db);
  if (getKvConfig()) {
    void persistDatabaseToRemote();
  }
}

export async function saveDatabaseAsync(): Promise<void> {
  writeLocalDbFile(db);
  if (getKvConfig()) {
    await persistDatabaseToRemote();
  }
}

export function recordAuditLog(
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
): AuditLogEntry {
  const created: AuditLogEntry = {
    id: `aud_${crypto.randomUUID().slice(0, 10)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  if (!Array.isArray(db.auditLogs)) {
    db.auditLogs = [];
  }
  db.auditLogs.unshift(created);
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(0, 500);
  }
  return created;
}

/**
 * 72-Hour (3-Day) Automatic Data Retention Enforcement:
 * - Preserves ALL active orders (stage !== 'Delivered' && stage !== 'Rejected')
 * - Archives anonymized non-PII accounting totals for completed/rejected orders >72h old
 * - Permanently deletes expired completed/rejected orders, expired unreferenced saved addresses,
 *   and expired inactive customer accounts (>72h) from DB storage.
 */
export function pruneExpiredDataFromDb(
  nowMs: number = Date.now(),
  persist: boolean = true
): RetentionCleanupReport {
  if (!Array.isArray(db.accountingSummaries)) {
    db.accountingSummaries = [];
  }
  const existingSummaryIds = new Set(
    db.accountingSummaries.map((s) => s.orderId)
  );
  const archivedIso = new Date(nowMs).toISOString();

  let deletedOrdersCount = 0;
  let archivedAccountingCount = 0;
  let preservedActiveOrdersCount = 0;

  const survivingOrders: OrderRecord[] = [];
  for (const order of db.orders) {
    const isTerminal = order.stage === 'Delivered' || order.stage === 'Rejected';
    if (!isTerminal) {
      preservedActiveOrdersCount += 1;
      survivingOrders.push(order);
      continue;
    }

    const refTimestamp = order.updatedAt || order.createdAt;
    if (isRecordOlderThanRetention(refTimestamp, nowMs)) {
      deletedOrdersCount += 1;
      if (!existingSummaryIds.has(order.id)) {
        db.accountingSummaries.push({
          orderId: order.id,
          createdAt: order.createdAt,
          archivedAt: archivedIso,
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          tax: order.tax,
          discount: order.discount,
          total: order.total,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          paymentVerificationStatus: order.paymentVerificationStatus,
          stage: order.stage,
        });
        existingSummaryIds.add(order.id);
        archivedAccountingCount += 1;
      }
    } else {
      survivingOrders.push(order);
    }
  }

  if (db.accountingSummaries.length > 5000) {
    db.accountingSummaries = db.accountingSummaries.slice(-5000);
  }
  db.orders = survivingOrders;

  const activeReferencedAddressIds = new Set<string>();
  const usersWithSurvivingOrders = new Set<string>();
  for (const order of survivingOrders) {
    if (order.address?.id) {
      activeReferencedAddressIds.add(order.address.id);
    }
    if (order.userId) {
      usersWithSurvivingOrders.add(order.userId);
    }
    if (order.customerEmail) {
      usersWithSurvivingOrders.add(normalizeEmail(order.customerEmail));
    }
  }

  const beforeAddresses = db.addresses.length;
  db.addresses = db.addresses.filter((addr) => {
    if (activeReferencedAddressIds.has(addr.id)) {
      return true;
    }
    const ts = addr.updatedAt || addr.createdAt;
    return !isRecordOlderThanRetention(ts, nowMs);
  });
  const deletedAddressesCount = beforeAddresses - db.addresses.length;

  const usersWithAddresses = new Set<string>();
  for (const addr of db.addresses) {
    if (addr.userId) {
      usersWithAddresses.add(addr.userId);
    }
  }

  const deletedUserIds = new Set<string>();
  const survivingUsers: CustomerUser[] = [];
  for (const user of db.users) {
    if (user.role !== 'customer') {
      survivingUsers.push(user);
      continue;
    }
    const hasOrders =
      usersWithSurvivingOrders.has(user.id) ||
      (Boolean(user.email) &&
        usersWithSurvivingOrders.has(normalizeEmail(user.email)));
    const hasAddresses = usersWithAddresses.has(user.id);
    const inactiveRef = user.lastActiveAt || user.createdAt;
    if (!hasOrders && !hasAddresses && isRecordOlderThanRetention(inactiveRef, nowMs)) {
      deletedUserIds.add(user.id);
    } else {
      survivingUsers.push(user);
    }
  }
  db.users = survivingUsers;
  const deletedCustomersCount = deletedUserIds.size;

  const beforeSessions = db.sessions.length;
  db.sessions = db.sessions.filter(
    (s) => s.expiresAt > nowMs && !deletedUserIds.has(s.userId)
  );
  const prunedSessionsCount = beforeSessions - db.sessions.length;

  if (!Array.isArray(db.rememberedCustomerProfiles)) {
    db.rememberedCustomerProfiles = [];
  }
  const beforeRemembered = db.rememberedCustomerProfiles.length;
  db.rememberedCustomerProfiles = db.rememberedCustomerProfiles.filter((prof) => {
    if (typeof prof.expiresAtMs === 'number' && prof.expiresAtMs <= nowMs) {
      return false;
    }
    const ts = prof.updatedAt || prof.createdAt;
    return !isRecordOlderThanRetention(ts, nowMs);
  });
  const deletedRememberedProfilesCount =
    beforeRemembered - db.rememberedCustomerProfiles.length;

  if (!db.visitorConsentPrefs || typeof db.visitorConsentPrefs !== 'object') {
    db.visitorConsentPrefs = {};
  }
  let prunedConsentPrefsCount = 0;
  for (const [vid, pref] of Object.entries(db.visitorConsentPrefs)) {
    if (
      !pref ||
      (typeof pref.expiresAtMs === 'number' && pref.expiresAtMs <= nowMs) ||
      isRecordOlderThanRetention(pref.updatedAt, nowMs)
    ) {
      delete db.visitorConsentPrefs[vid];
      prunedConsentPrefsCount += 1;
    }
  }

  const report: RetentionCleanupReport = {
    ranAt: archivedIso,
    retentionHours: 72,
    deletedOrdersCount,
    archivedAccountingCount,
    preservedActiveOrdersCount,
    deletedAddressesCount,
    deletedCustomersCount,
    prunedSessionsCount,
    deletedRememberedProfilesCount,
  };
  db.lastRetentionRun = report;

  if (
    persist &&
    (deletedOrdersCount > 0 ||
      deletedAddressesCount > 0 ||
      deletedCustomersCount > 0 ||
      prunedSessionsCount > 0 ||
      deletedRememberedProfilesCount > 0 ||
      prunedConsentPrefsCount > 0)
  ) {
    saveDatabase();
  }

  return report;
}

export function pruneExpiredOrdersFromDb(): void {
  pruneExpiredDataFromDb(Date.now(), true);
}

interface SignedSessionPayload {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  emailVerified?: boolean;
  epoch: number;
  exp: number;
  jti: string;
}

export function getUserTokenEpoch(userId: string): number {
  const fromEpochs = db.userTokenEpochs?.[userId];
  const fromStaff = db.staffCredentials?.[userId]?.tokenEpoch;
  return Math.max(1, fromEpochs || 1, fromStaff || 1);
}

export function bumpUserTokenEpoch(userId: string): number {
  if (!db.userTokenEpochs) db.userTokenEpochs = {};
  const next = getUserTokenEpoch(userId) + 1;
  db.userTokenEpochs[userId] = next;
  if (db.staffCredentials?.[userId]) {
    db.staffCredentials[userId].tokenEpoch = next;
  }
  db.sessions = db.sessions.filter((s) => s.userId !== userId);
  return next;
}

export function createSignedSessionToken(
  user: CustomerUser,
  emailVerified: boolean = false
): string {
  const normalized = normalizeEmail(user.email);
  const payload: SignedSessionPayload = {
    uid: user.id,
    email: normalized,
    name: user.name,
    role: 'customer',
    emailVerified: Boolean(emailVerified),
    epoch: getUserTokenEpoch(user.id),
    exp: Date.now() + SESSION_DURATION_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `fsn1.${encodedPayload}.${signature}`;
}

export function verifySignedSessionToken(token: string): SignedSessionPayload | null {
  if (!token.startsWith('fsn1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  if (!timingSafeCompareStrings(providedSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as SignedSessionPayload;
    if (!parsed.uid || !parsed.email || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Date.now()) {
      return null;
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    if (db.revokedTokens?.includes(tokenHash)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  db.sessions = db.sessions.filter((s) => s.token !== token);
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  if (!db.revokedTokens) db.revokedTokens = [];
  if (!db.revokedTokens.includes(tokenHash)) {
    db.revokedTokens.push(tokenHash);
    if (db.revokedTokens.length > 200) {
      db.revokedTokens = db.revokedTokens.slice(-200);
    }
  }
  saveDatabase();
}

export function resolveSessionWithVerification(
  token: string
): { user: CustomerUser; emailVerified: boolean } | null {
  if (!token) return null;

  const verified = verifySignedSessionToken(token);
  if (verified) {
    const verifiedEmail = normalizeEmail(verified.email);

    const existing = db.users.find(
      (u) => u.id === verified.uid || normalizeEmail(u.email) === verifiedEmail
    );

    if (existing) {
      if (existing.disabled) return null;
      const currentEpoch = getUserTokenEpoch(existing.id);
      if ((verified.epoch || 1) < currentEpoch) {
        return null;
      }

      existing.role = 'customer';
      existing.permissions = undefined;
      return {
        user: existing,
        emailVerified: Boolean(verified.emailVerified),
      };
    }

    const hydratedUser: CustomerUser = {
      id: verified.uid,
      name: verified.name || verifiedEmail.split('@')[0],
      email: verifiedEmail,
      phone: '',
      avatar: '',
      role: 'customer',
      permissions: undefined,
      authProvider: 'google_workspace_session',
      emailVerified: Boolean(verified.emailVerified),
      favouriteDishIds: [],
      createdAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
    };
    db.users.push(hydratedUser);
    return {
      user: hydratedUser,
      emailVerified: Boolean(verified.emailVerified),
    };
  }

  // Fallback to persisted session records
  const now = Date.now();
  const sessionIndex = db.sessions.findIndex((s) => s.token === token);
  if (sessionIndex === -1) return null;

  const session = db.sessions[sessionIndex];
  if (session.expiresAt < now) {
    db.sessions.splice(sessionIndex, 1);
    saveDatabase();
    return null;
  }

  const user = db.users.find((u) => u.id === session.userId);
  if (!user || user.disabled) return null;
  return {
    user,
    emailVerified: Boolean(session.emailVerified),
  };
}

export function resolveUserFromSessionToken(token: string): CustomerUser | null {
  return resolveSessionWithVerification(token)?.user || null;
}

export function isServerlessRuntime(): boolean {
  return IS_VERCEL;
}
