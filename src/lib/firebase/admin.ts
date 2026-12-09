import {
  getApps,
  initializeApp,
  cert,
  applicationDefault,
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { getStorage } from "firebase-admin/storage";
import { getAppCheck } from "firebase-admin/app-check";

function adminProjectId() {
  return (
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  );
}

function adminPrivateKey() {
  return process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
}

function adminClientEmail() {
  return process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
}

function assertNoProductionEmulators() {
  const emulatorHosts = [
    process.env.FIREBASE_AUTH_EMULATOR_HOST,
    process.env.FIRESTORE_EMULATOR_HOST,
  ].filter(Boolean);
  const allowProductionEmulators =
    process.env.FIREBASE_ALLOW_EMULATORS === "true";

  if (
    process.env.NODE_ENV === "production" &&
    emulatorHosts.length &&
    !allowProductionEmulators
  ) {
    throw new Error("Firebase emulator hosts must not be set in production.");
  }
}

function initializeAdminApp() {
  if (getApps().length) {
    return getApps()[0];
  }

  assertNoProductionEmulators();

  const projectId = adminProjectId();
  const clientEmail = adminClientEmail();
  const privateKey = adminPrivateKey();

  if (projectId && clientEmail && privateKey) {
    return initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
  }

  if (
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    process.env.FIRESTORE_EMULATOR_HOST
  ) {
    return initializeApp({ projectId });
  }

  return initializeApp({
    credential: applicationDefault(),
    projectId,
  });
}

export function adminAuth() {
  return getAuth(initializeAdminApp());
}

export function adminDb() {
  return getFirestore(initializeAdminApp());
}

export function adminMessaging() {
  return getMessaging(initializeAdminApp());
}

export function adminAppCheck() {
  return getAppCheck(initializeAdminApp());
}


export function adminStorageBucket() {
  const bucketName =
    process.env.FIREBASE_ADMIN_STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  const storage = getStorage(initializeAdminApp());
  return bucketName ? storage.bucket(bucketName) : storage.bucket();
}
