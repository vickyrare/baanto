import { getApps, initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore/lite";

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not configured.`);
  }

  return value;
}

export function getServerFirestore() {
  const app =
    getApps()[0] ??
    initializeApp({
      apiKey: requiredEnv("NEXT_PUBLIC_FIREBASE_API_KEY"),
      authDomain: requiredEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN"),
      projectId: requiredEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID"),
      storageBucket: requiredEnv("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET"),
      messagingSenderId: requiredEnv("NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID"),
      appId: requiredEnv("NEXT_PUBLIC_FIREBASE_APP_ID")
    });

  return getFirestore(app);
}
