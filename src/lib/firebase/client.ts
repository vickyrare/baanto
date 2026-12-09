import { getApp, getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
};

export const isFirebaseConfigured = Object.values(firebaseConfig).every(Boolean);

const app = isFirebaseConfigured
  ? getApps().length
    ? getApp()
    : initializeApp(firebaseConfig)
  : null;

export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
export const storage = app ? getStorage(app) : null;

function emulatorHostParts(value: string) {
  const [host, portValue] = value.replace(/^https?:\/\//, "").split(":");
  const port = Number(portValue);

  if (!host || !Number.isInteger(port)) {
    return null;
  }

  return { host, port };
}

const allowFirebaseEmulators =
  process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ALLOW_FIREBASE_EMULATORS === "true";

if (allowFirebaseEmulators && auth && process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST) {
  connectAuthEmulator(
    auth,
    `http://${process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST}`,
    { disableWarnings: true }
  );
}

const firestoreEmulator =
  allowFirebaseEmulators && process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST
    ? emulatorHostParts(process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST)
    : null;

if (db && firestoreEmulator) {
  connectFirestoreEmulator(db, firestoreEmulator.host, firestoreEmulator.port);
}
