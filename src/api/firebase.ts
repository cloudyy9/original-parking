import { initializeApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  type User as FirebaseAuthUser,
  GoogleAuthProvider,
} from 'firebase/auth';
import {
  getDatabase,
  ref,
  onValue,
  set,
  update,
  remove,
  type Unsubscribe,
} from 'firebase/database';
import type { CalendarEvent } from './calendar';
import type { ToastKind } from '../notify/notify';

const firebaseConfig = {
  apiKey: 'AIzaSyBwyQqIH4wajxg312V_UU_v3Opt2f5LRsY',
  authDomain: 'hostel-parking.firebaseapp.com',
  databaseURL: 'https://hostel-parking-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'hostel-parking',
  storageBucket: 'hostel-parking.firebasestorage.app',
  messagingSenderId: '465838728755',
  appId: '1:465838728755:web:d4ea491b68e54cab3ce546',
  measurementId: 'G-VDSNRXJ2EE',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const db = getDatabase(app);

/** Remove undefined fields recursively because Firebase RTDB rejects undefined values. */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export interface FirebaseAccountRecord {
  id: string;
  authUid?: string;
  name: string;
  email: string;
  role: 'visitor' | 'student' | 'officer' | 'admin';
  staff?: boolean;
  createdAt: number;
  lastLoginAt?: number;
}

export interface FirebaseRolesConfig {
  grantsVersion?: number;
  grants: Record<string, string[]>;
  actionGrants: Record<string, string[]>;
}

export interface FirebaseNotification {
  id: string;
  kind: ToastKind;
  title: string;
  body?: string;
  data?: Record<string, string | number>;
  createdAt: number;
  read?: boolean;
}

/* ------------------------------------------------------------------ *
 * Campus Calendar (/calendar)
 * ------------------------------------------------------------------ */

export function listenToCalendarEvents(callback: (events: CalendarEvent[]) => void): Unsubscribe {
  const calendarRef = ref(db, 'calendar');
  return onValue(
    calendarRef,
    (snapshot) => {
      const val = snapshot.val() as Record<string, Partial<CalendarEvent>> | null;
      if (!val) {
        callback([]);
        return;
      }
      const list: CalendarEvent[] = Object.entries(val)
        .filter(
          ([, item]) => item && typeof item.title === 'string' && typeof item.start === 'string',
        )
        .map(([key, item]) => ({
          id: item.id || key,
          title: item.title as string,
          start: item.start as string,
          end: (item.end || item.start) as string,
          kind: item.kind ?? 'event',
          impact: item.impact ?? 'neutral',
          note: item.note,
          imported: item.imported,
        }))
        .sort((a, b) => a.start.localeCompare(b.start));
      callback(list);
    },
    (error) => {
      console.warn('[Firebase] Failed to listen to calendar:', error);
    },
  );
}

export async function addCalendarEventsToFirebase(events: CalendarEvent[]): Promise<void> {
  if (!events.length) return Promise.resolve();
  const patch: Record<string, CalendarEvent> = {};
  for (const event of events) {
    patch[event.id] = stripUndefined(event);
  }
  return update(ref(db, 'calendar'), patch);
}

export async function removeCalendarEventFromFirebase(id: string): Promise<void> {
  return remove(ref(db, `calendar/${id}`));
}

/* ------------------------------------------------------------------ *
 * Users & Roles (/users)
 * ------------------------------------------------------------------ */

export function listenToUserAccounts(
  callback: (accounts: FirebaseAccountRecord[]) => void,
): Unsubscribe {
  const accountsRef = ref(db, 'users/accounts');
  return onValue(
    accountsRef,
    (snapshot) => {
      const val = snapshot.val() as Record<string, Partial<FirebaseAccountRecord>> | null;
      if (!val) return callback([]);
      const list: FirebaseAccountRecord[] = Object.entries(val)
        .filter(([, item]) => item && typeof item.email === 'string')
        .map(([key, item]) => ({
          id: item.id || key,
          authUid: typeof item.authUid === 'string' ? item.authUid : undefined,
          name: item.name || item.email || 'User',
          email: item.email as string,
          role: item.role ?? 'visitor',
          staff: item.staff,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          lastLoginAt: typeof item.lastLoginAt === 'number' ? item.lastLoginAt : undefined,
        }))
        .sort((a, b) => a.createdAt - b.createdAt);
      callback(list);
    },
    (error) => {
      callback([]);
      console.warn('[Firebase] Failed to listen to users/accounts:', error);
    },
  );
}

export async function saveUserAccountToFirebase(
  account: FirebaseAccountRecord,
  propagate = false,
): Promise<void> {
  const request = set(ref(db, `users/accounts/${account.id}`), stripUndefined(account));
  return propagate
    ? request
    : request.catch((error) => {
        console.warn('[Firebase] Failed to save user account:', error);
      });
}

export function listenToRoleGrants(callback: (roles: FirebaseRolesConfig) => void): Unsubscribe {
  const rolesRef = ref(db, 'users/roles');
  return onValue(
    rolesRef,
    (snapshot) => {
      const val = snapshot.val() as Partial<FirebaseRolesConfig> | null;
      if (val && val.grants && val.actionGrants) {
        callback({
          grantsVersion: typeof val.grantsVersion === 'number' ? val.grantsVersion : 1,
          grants: val.grants,
          actionGrants: {
            'calendar.edit': val.actionGrants.calendar_edit ?? val.actionGrants['calendar.edit'],
          },
        });
      }
    },
    (error) => {
      console.warn('[Firebase] Failed to listen to users/roles:', error);
    },
  );
}

export async function saveRoleGrantsToFirebase(
  grants: Record<string, string[]>,
  actionGrants: Record<string, string[]>,
  grantsVersion = 2,
): Promise<void> {
  // RTDB prohibits periods in keys. Keep the capability name in the UI.
  return set(
    ref(db, 'users/roles'),
    stripUndefined({
      grantsVersion,
      grants,
      actionGrants: { calendar_edit: actionGrants['calendar.edit'] },
    }),
  );
}

/* ------------------------------------------------------------------ *
 * Firebase Authentication (Email/Password)
 * ------------------------------------------------------------------ */

export type AuthUserSummary = {
  uid: string;
  email: string | null;
  displayName: string | null;
};

function toAuthSummary(user: FirebaseAuthUser | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
  };
}

export function subscribeAuthState(callback: (user: AuthUserSummary | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, (user) => {
    callback(toAuthSummary(user));
  });
}

export async function signInWithFirebaseEmail(
  email: string,
  password: string,
): Promise<AuthUserSummary> {
  const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  return {
    uid: cred.user.uid,
    email: cred.user.email,
    displayName: cred.user.displayName,
  };
}

export async function signInWithFirebaseGoogle(
  requiredDomain: string,
  roleLabel: string,
): Promise<AuthUserSummary> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
    hd: requiredDomain,
  });

  const cred = await signInWithPopup(auth, provider);
  const cleanEmail = (cred.user.email ?? '').trim().toLowerCase();
  if (!cleanEmail.endsWith(`@${requiredDomain.toLowerCase()}`)) {
    await signOut(auth).catch(() => {});
    throw new Error(
      `Only @${requiredDomain} Google accounts are allowed for ${roleLabel} sign-in.`,
    );
  }

  return {
    uid: cred.user.uid,
    email: cleanEmail,
    displayName: cred.user.displayName,
  };
}

export async function registerWithFirebaseEmail(
  name: string,
  email: string,
  password: string,
): Promise<AuthUserSummary> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
  }
  return {
    uid: cred.user.uid,
    email: cred.user.email ?? cleanEmail,
    displayName: cleanName || cred.user.displayName,
  };
}

export function resetFirebasePassword(email: string): Promise<void> {
  return sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export function signOutFromFirebase(): Promise<void> {
  return signOut(auth);
}

export function updateFirebaseProfileName(name: string): Promise<void> {
  if (!auth.currentUser) return Promise.resolve();
  return updateProfile(auth.currentUser, { displayName: name.trim() }).catch((error) => {
    console.warn('[Firebase] Failed to update Auth profile name:', error);
  });
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled yet in Firebase Console (Authentication → Sign-in method).';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before completing sign-in.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by the browser. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Google sign-in in Firebase Console.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication.';
    default:
      return error instanceof Error ? error.message : 'Authentication failed.';
  }
}

/* ------------------------------------------------------------------ *
 * Notifications (/notifications)
 * ------------------------------------------------------------------ */

export function listenToNotifications(
  callback: (items: FirebaseNotification[]) => void,
): Unsubscribe {
  const notificationsRef = ref(db, 'notifications');
  return onValue(
    notificationsRef,
    (snapshot) => {
      const val = snapshot.val() as Record<string, Partial<FirebaseNotification>> | null;
      if (!val) {
        callback([]);
        return;
      }
      const list: FirebaseNotification[] = Object.entries(val)
        .filter(([, item]) => item && typeof item.title === 'string')
        .map(([key, item]) => ({
          id: item.id || key,
          kind: item.kind ?? 'info',
          title: item.title as string,
          body: item.body,
          data: item.data,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          read: Boolean(item.read),
        }))
        .sort((a, b) => b.createdAt - a.createdAt);
      callback(list);
    },
    (error) => {
      console.warn('[Firebase] Failed to listen to notifications:', error);
    },
  );
}

export function saveNotificationToFirebase(notification: FirebaseNotification): Promise<void> {
  return set(ref(db, `notifications/${notification.id}`), stripUndefined(notification)).catch(
    (error) => {
      console.warn('[Firebase] Failed to save notification:', error);
    },
  );
}

export function markNotificationReadInFirebase(id: string): Promise<void> {
  return update(ref(db, `notifications/${id}`), { read: true }).catch((error) => {
    console.warn('[Firebase] Failed to mark notification read:', error);
  });
}
