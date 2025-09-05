// Firebase initialization shared across the app
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { initializeFirestore, serverTimestamp } from 'firebase/firestore';

function readEnv(key) {
  // Prefer Vite's VITE_ (works in this Vite app), fallback to NEXT_PUBLIC_ (Next.js)
  let viteVal;
  try {
    // In Vite/ESM environments, import.meta.env is available in the browser
    // eslint-disable-next-line no-undef
    viteVal = typeof import.meta !== 'undefined' ? import.meta.env?.[`VITE_${key}`] : undefined;
  } catch {
    viteVal = undefined;
  }
  const nextVal = typeof process !== 'undefined' ? process.env?.[`NEXT_PUBLIC_${key}`] : undefined;
  return nextVal ?? viteVal;
}

const firebaseConfig = {
  apiKey: readEnv('FIREBASE_API_KEY'),
  authDomain: readEnv('FIREBASE_AUTH_DOMAIN'),
  projectId: readEnv('FIREBASE_PROJECT_ID'),
  storageBucket: readEnv('FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: readEnv('FIREBASE_MESSAGING_SENDER_ID'),
  appId: readEnv('FIREBASE_APP_ID'),
};

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);

const auth = getAuth(app);
// Enable long-polling fallback for environments where WebChannel is blocked
const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
  useFetchStreams: false,
});
export { app, auth, db, signInAnonymously, serverTimestamp };

