import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
  query,
  orderBy,
  type DocumentData,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AddressLabel,
  CustomerUser,
  OrderRecord,
  SavedAddress,
} from '../types/fusion.ts';
import { pruneExpired24HourOrders } from '../utils/ordering.ts';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app = initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });
export const firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const RETENTION_72H_MS = 72 * 60 * 60 * 1000;

async function testConnection() {
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function sanitizeFirestoreId(rawId: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || `doc_${Date.now().toString(36)}`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      result[k] = v;
    }
  }
  return result as T;
}

export async function signInWithFirebaseGoogle(): Promise<FirebaseUser> {
  const cred = await signInWithPopup(firebaseAuth, googleAuthProvider);
  return cred.user;
}

export async function signOutFromFirebase(): Promise<void> {
  try {
    await signOut(firebaseAuth);
  } catch {
    // Ignore sign-out errors if no active Firebase session
  }
}

export function subscribeToFirebaseAuth(
  callback: (fbUser: FirebaseUser | null) => void
): () => void {
  return onAuthStateChanged(firebaseAuth, callback);
}

export interface UserPrivateProfileDoc {
  uid: string;
  name: string;
  email: string;
  phone: string;
  avatar: string;
  favouriteDishIds: string[];
}

export async function syncUserProfileToFirestore(
  fbUser: FirebaseUser,
  updates?: Partial<Pick<CustomerUser, 'name' | 'phone' | 'favouriteDishIds'>>
): Promise<void> {
  if (!fbUser?.uid || !fbUser.email || !fbUser.emailVerified) return;
  const uid = sanitizeFirestoreId(fbUser.uid);
  const path = `users/${uid}/private/info`;
  const ref = doc(firestoreDb, 'users', uid, 'private', 'info');

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const safeName = String(
    updates?.name || fbUser.displayName || fbUser.email.split('@')[0] || 'Fusion Guest'
  )
    .trim()
    .slice(0, 100);
  const safeAvatar =
    typeof fbUser.photoURL === 'string' && fbUser.photoURL.startsWith('https://')
      ? fbUser.photoURL.slice(0, 1000)
      : '';

  if (!existingSnap.exists()) {
    const payload = {
      uid,
      name: safeName,
      email: fbUser.email.trim().toLowerCase().slice(0, 254),
      phone: String(updates?.phone || '').trim().slice(0, 30),
      avatar: safeAvatar,
      favouriteDishIds: Array.isArray(updates?.favouriteDishIds)
        ? updates.favouriteDishIds.slice(0, 100)
        : [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(ref, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const existingData = existingSnap.data() as DocumentData;
  const updatePayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates?.name && updates.name.trim()) {
    updatePayload.name = updates.name.trim().slice(0, 100);
  } else if (!existingData.name && safeName) {
    updatePayload.name = safeName;
  }
  if (typeof updates?.phone === 'string') {
    updatePayload.phone = updates.phone.trim().slice(0, 30);
  }
  if (Array.isArray(updates?.favouriteDishIds)) {
    updatePayload.favouriteDishIds = updates.favouriteDishIds.slice(0, 100);
  }
  if (safeAvatar && existingData.avatar !== safeAvatar) {
    updatePayload.avatar = safeAvatar;
  }

  try {
    await updateDoc(ref, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveAddressToFirestore(
  uid: string,
  address: SavedAddress
): Promise<void> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified) return;

  const safeUid = sanitizeFirestoreId(uid);
  const safeAddrId = sanitizeFirestoreId(address.id);
  const path = `users/${safeUid}/addresses/${safeAddrId}`;
  const ref = doc(firestoreDb, 'users', safeUid, 'addresses', safeAddrId);

  const formattedAddress = String(
    address.formattedAddress || address.streetLocality || address.city || 'Delivery Address'
  )
    .trim()
    .slice(0, 500);
  if (formattedAddress.length < 3) return;

  const lat = Number.isFinite(address.lat)
    ? Math.min(90, Math.max(-90, address.lat))
    : 0;
  const lng = Number.isFinite(address.lng)
    ? Math.min(180, Math.max(-180, address.lng))
    : 0;
  const label: AddressLabel = ['Home', 'Work', 'Other'].includes(address.label)
    ? address.label
    : 'Home';

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(ref, {
        id: safeAddrId,
        userId: safeUid,
        label,
        recipientName: String(address.recipientName || 'Customer').trim().slice(0, 100) || 'Customer',
        phone: String(address.phone || '').trim().slice(0, 30),
        houseDetails: String(address.houseDetails || '').trim().slice(0, 200),
        streetLocality: String(address.streetLocality || formattedAddress).trim().slice(0, 300),
        landmark: String(address.landmark || '').trim().slice(0, 200),
        city: String(address.city || '').trim().slice(0, 100),
        pinCode: String(address.pinCode || '').trim().slice(0, 20),
        formattedAddress,
        lat,
        lng,
        isDefault: Boolean(address.isDefault),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  try {
    await updateDoc(ref, {
      label,
      recipientName: String(address.recipientName || 'Customer').trim().slice(0, 100) || 'Customer',
      phone: String(address.phone || '').trim().slice(0, 30),
      houseDetails: String(address.houseDetails || '').trim().slice(0, 200),
      streetLocality: String(address.streetLocality || formattedAddress).trim().slice(0, 300),
      landmark: String(address.landmark || '').trim().slice(0, 200),
      city: String(address.city || '').trim().slice(0, 100),
      pinCode: String(address.pinCode || '').trim().slice(0, 20),
      formattedAddress,
      lat,
      lng,
      isDefault: Boolean(address.isDefault),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAddressFromFirestore(
  uid: string,
  addressId: string
): Promise<void> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified) return;

  const safeUid = sanitizeFirestoreId(uid);
  const safeAddrId = sanitizeFirestoreId(addressId);
  const path = `users/${safeUid}/addresses/${safeAddrId}`;
  try {
    await deleteDoc(doc(firestoreDb, 'users', safeUid, 'addresses', safeAddrId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveOrderToFirestore(
  uid: string,
  order: OrderRecord
): Promise<void> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified) return;

  const safeUid = sanitizeFirestoreId(uid);
  const safeOrderId = sanitizeFirestoreId(order.id);
  const path = `users/${safeUid}/orders/${safeOrderId}`;
  const ref = doc(firestoreDb, 'users', safeUid, 'orders', safeOrderId);

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (existingSnap.exists()) {
    return;
  }

  const createdMs = Date.parse(order.createdAt) || Date.now();
  const expiresAtMs = createdMs + RETENTION_72H_MS;

  const cleanAddress = stripUndefined({
    id: String(order.address?.id || `addr_${safeOrderId}`),
    userId: safeUid,
    label: order.address?.label || 'Home',
    recipientName: String(order.address?.recipientName || order.customerName || 'Customer').slice(0, 100),
    phone: String(order.address?.phone || order.customerPhone || '').slice(0, 30),
    houseDetails: String(order.address?.houseDetails || '').slice(0, 200),
    streetLocality: String(order.address?.streetLocality || '').slice(0, 300),
    landmark: String(order.address?.landmark || '').slice(0, 200),
    city: String(order.address?.city || '').slice(0, 100),
    pinCode: String(order.address?.pinCode || '').slice(0, 20),
    formattedAddress: String(order.address?.formattedAddress || order.address?.streetLocality || 'Delivery Address').slice(0, 500),
    lat: Number.isFinite(order.address?.lat) ? order.address.lat : 0,
    lng: Number.isFinite(order.address?.lng) ? order.address.lng : 0,
    isDefault: Boolean(order.address?.isDefault ?? true),
  });

  const cleanItems = (order.items || []).slice(0, 50).map((item) =>
    stripUndefined({
      dishId: String(item.dishId || ''),
      dishName: String(item.dishName || '').slice(0, 140),
      isVeg: Boolean(item.isVeg),
      quantity: Math.max(1, Number(item.quantity) || 1),
      unitPrice: Math.max(0, Number(item.unitPrice) || 0),
      lineTotal: Math.max(0, Number(item.lineTotal) || 0),
      image: String(item.image || ''),
      customizationSummary: String(item.customizationSummary || '').slice(0, 200),
      portion: item.portion,
      extraCheese: item.extraCheese,
      selectedAddonIds: item.selectedAddonIds,
    })
  );

  const payload = stripUndefined({
    id: safeOrderId,
    userId: safeUid,
    hiddenFromHistory: Boolean(order.hiddenFromHistory),
    customerName: String(order.customerName || 'Customer').trim().slice(0, 100) || 'Customer',
    customerEmail: String(order.customerEmail || fbUser.email || '').trim().slice(0, 254),
    customerPhone: String(order.customerPhone || '').trim().slice(0, 40),
    items: cleanItems,
    address: cleanAddress,
    specialInstructions: String(order.specialInstructions || '').trim().slice(0, 400),
    subtotal: Math.max(1, Number(order.subtotal) || 1),
    deliveryFee: Math.max(0, Number(order.deliveryFee) || 0),
    tax: Math.max(0, Number(order.tax) || 0),
    discount: Math.max(0, Number(order.discount) || 0),
    total: Math.max(1, Number(order.total) || 1),
    paymentMethod: order.paymentMethod,
    paymentStatus: 'Pending Collection',
    paymentVerificationStatus: order.paymentVerificationStatus,
    confirmationStatus: order.confirmationStatus,
    stage: 'Order Placed',
    estimatedDeliveryMinutes: Math.min(240, Math.max(5, Number(order.estimatedDeliveryMinutes) || 30)),
    deliveryDistanceKm:
      typeof order.deliveryDistanceKm === 'number' && Number.isFinite(order.deliveryDistanceKm)
        ? Math.min(100, Math.max(0, order.deliveryDistanceKm))
        : undefined,
    whatsappMessage: String(order.whatsappMessage || '').slice(0, 3000),
    whatsappUrl: String(order.whatsappUrl || 'https://wa.me/919664253541').slice(0, 3500),
    orderCreatedAtIso: String(order.createdAt || new Date().toISOString()).slice(0, 64),
    orderUpdatedAtIso: String(order.updatedAt || new Date().toISOString()).slice(0, 64),
    expiresAtMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markOrderHiddenInFirestore(
  uid: string,
  orderId: string
): Promise<void> {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified) return;

  const safeUid = sanitizeFirestoreId(uid);
  const safeOrderId = sanitizeFirestoreId(orderId);
  const path = `users/${safeUid}/orders/${safeOrderId}`;
  try {
    const ref = doc(firestoreDb, 'users', safeUid, 'orders', safeOrderId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      hiddenFromHistory: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToUserFirestoreData(
  uid: string,
  callbacks: {
    onProfile: (profile: UserPrivateProfileDoc) => void;
    onAddresses: (addresses: SavedAddress[]) => void;
    onOrders: (orders: OrderRecord[]) => void;
  }
): () => void {
  const fbUser = firebaseAuth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified) {
    return () => {};
  }

  const safeUid = sanitizeFirestoreId(uid);
  const profilePath = `users/${safeUid}/private/info`;
  const addressesPath = `users/${safeUid}/addresses`;
  const ordersPath = `users/${safeUid}/orders`;

  const unsubProfile = onSnapshot(
    doc(firestoreDb, 'users', safeUid, 'private', 'info'),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      callbacks.onProfile({
        uid: String(d.uid || safeUid),
        name: String(d.name || ''),
        email: String(d.email || ''),
        phone: String(d.phone || ''),
        avatar: String(d.avatar || ''),
        favouriteDishIds: Array.isArray(d.favouriteDishIds)
          ? d.favouriteDishIds.filter((x): x is string => typeof x === 'string')
          : [],
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, profilePath);
    }
  );

  const unsubAddresses = onSnapshot(
    collection(firestoreDb, 'users', safeUid, 'addresses'),
    (snap) => {
      const list: SavedAddress[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id || docSnap.id),
          userId: String(d.userId || safeUid),
          label: (['Home', 'Work', 'Other'].includes(d.label) ? d.label : 'Home') as AddressLabel,
          recipientName: String(d.recipientName || ''),
          phone: String(d.phone || ''),
          houseDetails: String(d.houseDetails || ''),
          streetLocality: String(d.streetLocality || ''),
          landmark: String(d.landmark || ''),
          city: String(d.city || ''),
          pinCode: String(d.pinCode || ''),
          formattedAddress: String(d.formattedAddress || ''),
          lat: Number(d.lat) || 0,
          lng: Number(d.lng) || 0,
          isDefault: Boolean(d.isDefault),
        };
      });
      callbacks.onAddresses(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, addressesPath);
    }
  );

  const unsubOrders = onSnapshot(
    query(
      collection(firestoreDb, 'users', safeUid, 'orders'),
      orderBy('orderCreatedAtIso', 'desc')
    ),
    (snap) => {
      const nowMs = Date.now();
      const validOrders: OrderRecord[] = [];

      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const expiresAtMs = Number(d.expiresAtMs) || 0;
        if (expiresAtMs > 0 && expiresAtMs <= nowMs) {
          // 72h retention expired -> delete from Firestore automatically
          void deleteDoc(
            doc(firestoreDb, 'users', safeUid, 'orders', docSnap.id)
          ).catch(() => {});
          continue;
        }

        const createdAtIso = String(d.orderCreatedAtIso || new Date().toISOString());
        const updatedAtIso = String(d.orderUpdatedAtIso || createdAtIso);
        validOrders.push({
          id: String(d.id || docSnap.id),
          userId: String(d.userId || safeUid),
          hiddenFromHistory: Boolean(d.hiddenFromHistory),
          customerName: String(d.customerName || ''),
          customerEmail: String(d.customerEmail || ''),
          customerPhone: String(d.customerPhone || ''),
          items: Array.isArray(d.items) ? d.items : [],
          address: (d.address || {}) as SavedAddress,
          specialInstructions: String(d.specialInstructions || ''),
          subtotal: Number(d.subtotal) || 0,
          deliveryFee: Number(d.deliveryFee) || 0,
          tax: Number(d.tax) || 0,
          discount: Number(d.discount) || 0,
          total: Number(d.total) || 0,
          paymentMethod: d.paymentMethod || 'Cash on Delivery',
          paymentStatus: d.paymentStatus || 'Pending Collection',
          paymentVerificationStatus: d.paymentVerificationStatus,
          deliveryDistanceKm:
            typeof d.deliveryDistanceKm === 'number' ? d.deliveryDistanceKm : undefined,
          confirmationStatus: d.confirmationStatus || 'Confirmed by Restaurant',
          stage: d.stage || 'Order Placed',
          estimatedDeliveryMinutes: Number(d.estimatedDeliveryMinutes) || 30,
          whatsappMessage: String(d.whatsappMessage || ''),
          whatsappUrl: String(d.whatsappUrl || ''),
          createdAt: createdAtIso,
          updatedAt: updatedAtIso,
          statusHistory: [
            {
              stage: d.stage || 'Order Placed',
              timestamp: updatedAtIso,
              note: 'Synced from your private Fusion account',
            },
          ],
        });
      }

      callbacks.onOrders(pruneExpired24HourOrders(validOrders, nowMs));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, ordersPath);
    }
  );

  return () => {
    unsubProfile();
    unsubAddresses();
    unsubOrders();
  };
}
