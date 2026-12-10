import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

// In-memory Bearer token for email/password sessions (never stored in localStorage/sessionStorage)
let memoryJwtToken: string | null = null;

export function setMemoryAuthToken(token: string | null): void {
  memoryJwtToken = token;
}

export function getMemoryAuthToken(): string | null {
  return memoryJwtToken;
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export async function logOut(): Promise<void> {
  memoryJwtToken = null;
  await signOut(auth);
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (memoryJwtToken) {
    return memoryJwtToken;
  }
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    return null;
  }
  return user.getIdToken();
}

export async function authFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = await getActiveBearerToken();
  if (!token) {
    throw new Error('Authentication required. Please sign in.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
