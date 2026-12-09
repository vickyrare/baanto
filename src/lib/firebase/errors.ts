const firebaseErrorMessages: Record<string, string> = {
  "auth/account-exists-with-different-credential": "An account already exists with this email. Try signing in another way.",
  "auth/email-already-in-use": "An account with this email already exists. Please sign in instead.",
  "auth/invalid-credential": "Email or password is incorrect.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/missing-password": "Enter your password.",
  "auth/network-request-failed": "Network error. Check your connection and try again.",
  "auth/operation-not-allowed": "This sign-in method is not available right now.",
  "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
  "auth/requires-recent-login": "Please sign in again before continuing.",
  "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
  "auth/user-disabled": "This account has been disabled.",
  "auth/user-not-found": "No account found for this email.",
  "auth/weak-password": "Use a stronger password with at least 6 characters.",
  "auth/wrong-password": "Email or password is incorrect.",
  "firestore/permission-denied": "You do not have permission to do that.",
  "firestore/unavailable": "We could not reach the database. Check your connection and try again.",
  "permission-denied": "You do not have permission to do that.",
  "storage/canceled": "Upload was cancelled.",
  "storage/object-not-found": "That file could not be found.",
  "storage/quota-exceeded": "Uploads are temporarily unavailable. Please try again later.",
  "storage/retry-limit-exceeded": "Upload took too long. Check your connection and try again.",
  "storage/unauthenticated": "Please sign in before uploading files.",
  "storage/unauthorized": "You do not have permission to upload that file.",
  "unavailable": "Service is temporarily unavailable. Please try again."
};

function getFirebaseErrorCode(error: unknown) {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : null;
  }

  if (error instanceof Error) {
    const match = error.message.match(/\(((?:auth|firestore|storage)\/[^)]+)\)/);
    return match?.[1] ?? null;
  }

  return null;
}

export function friendlyFirebaseError(error: unknown, fallback: string) {
  const code = getFirebaseErrorCode(error);
  if (code && firebaseErrorMessages[code]) {
    return firebaseErrorMessages[code];
  }

  if (error instanceof Error) {
    if (error.message.includes("Missing or insufficient permissions")) {
      return "You do not have permission to do that.";
    }

    if (error.message.includes("storage/unauthorized")) {
      return firebaseErrorMessages["storage/unauthorized"];
    }

    if (error.message.includes("auth/invalid-credential")) {
      return firebaseErrorMessages["auth/invalid-credential"];
    }
  }

  return fallback;
}

export function detailedFirebaseError(error: unknown, fallback: string) {
  const friendlyMessage = friendlyFirebaseError(error, "");
  if (friendlyMessage) {
    return friendlyMessage;
  }

  if (error instanceof Error && error.message.trim()) {
    return `${fallback}: ${error.message}`;
  }

  return fallback;
}
