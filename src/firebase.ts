import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, User } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseAppletConfig from '../firebase-applet-config.json';
import { ActivityLog, AdminProfile } from './types';

export const BOOTSTRAP_ADMIN_EMAIL = 'theaiengineer01@gmail.com';

export const firebaseConfig = {
  apiKey: firebaseAppletConfig.apiKey,
  authDomain: firebaseAppletConfig.authDomain,
  projectId: firebaseAppletConfig.projectId,
  storageBucket: firebaseAppletConfig.storageBucket,
  messagingSenderId: firebaseAppletConfig.messagingSenderId,
  appId: firebaseAppletConfig.appId,
  firestoreDatabaseId: firebaseAppletConfig.firestoreDatabaseId,
  measurementId: firebaseAppletConfig.measurementId || '',
};

export const isWebAppIdPlaceholder =
  !firebaseConfig.appId || firebaseConfig.appId.includes('PASTE_YOUR_WEB_APP_ID');

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
// CRITICAL: Explicitly pass the provisioned firestoreDatabaseId so Firestore connects to the right DB
export const db = getFirestore(app, firebaseAppletConfig.firestoreDatabaseId);
export const storage = getStorage(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

/**
 * Verifies that the authenticated Firebase Auth user has an active record in /admins/{uid}.
 * For the bootstrapped owner email (verified via Google Sign-In), automatically creates
 * the /admins/{uid} document on first login to the newly provisioned database.
 */
export async function verifyAdminRecord(userOrUid: User | string): Promise<AdminProfile> {
  const uid = typeof userOrUid === 'string' ? userOrUid : userOrUid.uid;
  const userObj = typeof userOrUid === 'string' ? auth.currentUser : userOrUid;
  const userEmail = (userObj?.email || '').trim().toLowerCase();
  const isBootstrapOwner =
    userEmail === BOOTSTRAP_ADMIN_EMAIL.toLowerCase() && Boolean(userObj?.emailVerified);

  const adminRef = doc(db, 'admins', uid);
  const path = `admins/${uid}`;

  let snap;
  try {
    snap = await getDoc(adminRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    if (isBootstrapOwner) {
      const createdAt = new Date().toISOString();
      const newProfile: AdminProfile = {
        uid,
        email: userObj?.email || BOOTSTRAP_ADMIN_EMAIL,
        name: userObj?.displayName || 'Super Admin',
        role: 'Super Admin',
        active: true,
        createdAt,
      };
      try {
        await setDoc(adminRef, newProfile);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
      return newProfile;
    }

    throw new Error(
      `Access denied: Your account (${userObj?.email || uid}) is not registered in Firestore /admins/${uid}. Only verified administrators may sign in.`
    );
  }

  const data = snap.data() as Record<string, any>;
  if (data.active === false || data.enabled === false || data.status === 'Inactive') {
    throw new Error(
      'Access denied: Your administrator account has been disabled in Firestore.'
    );
  }

  return {
    uid,
    email: data.email || userObj?.email || '',
    name: data.name || data.displayName || userObj?.displayName || '',
    role: data.role || 'Admin',
    active: data.active !== false && data.enabled !== false,
    createdAt: data.createdAt,
  };
}

/**
 * Writes an audit log entry to Firestore activityLogs collection.
 * Non-blocking: returns false on failure so primary saves remain clear.
 */
export async function writeActivityLog(
  entry: Omit<ActivityLog, 'id' | 'timestamp'>
): Promise<boolean> {
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  const cleanEntry: Record<string, any> = {
    id,
    timestamp: now,
    createdAt: now,
    actorUid: auth.currentUser?.uid || '',
  };
  for (const [k, v] of Object.entries(entry)) {
    if (v !== undefined) cleanEntry[k] = v;
  }
  try {
    await setDoc(doc(db, 'activityLogs', id), cleanEntry);
    return true;
  } catch (err) {
    console.warn('Activity log write skipped:', err);
    return false;
  }
}
