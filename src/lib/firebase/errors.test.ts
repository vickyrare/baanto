import { describe, expect, it } from "vitest";
import { detailedFirebaseError, friendlyFirebaseError } from "@/lib/firebase/errors";

describe("friendlyFirebaseError", () => {
  it("maps common sign-in and sign-up auth codes to user-friendly messages", () => {
    expect(friendlyFirebaseError({ code: "auth/invalid-credential" }, "Fallback")).toBe("Email or password is incorrect.");
    expect(friendlyFirebaseError({ code: "auth/email-already-in-use" }, "Fallback")).toBe(
      "An account with this email already exists. Please sign in instead."
    );
    expect(friendlyFirebaseError({ code: "auth/weak-password" }, "Fallback")).toBe(
      "Use a stronger password with at least 6 characters."
    );
  });

  it("maps forgot-password and account-state auth codes", () => {
    expect(friendlyFirebaseError({ code: "auth/invalid-email" }, "Fallback")).toBe("Enter a valid email address.");
    expect(friendlyFirebaseError({ code: "auth/user-not-found" }, "Fallback")).toBe("No account found for this email.");
    expect(friendlyFirebaseError({ code: "auth/user-disabled" }, "Fallback")).toBe("This account has been disabled.");
    expect(friendlyFirebaseError({ code: "auth/too-many-requests" }, "Fallback")).toBe(
      "Too many attempts. Please wait a moment and try again."
    );
  });

  it("maps Google sign-in errors and recent-login password-change errors", () => {
    expect(friendlyFirebaseError({ code: "auth/popup-closed-by-user" }, "Fallback")).toBe(
      "Google sign-in was closed before it finished."
    );
    expect(friendlyFirebaseError({ code: "auth/account-exists-with-different-credential" }, "Fallback")).toBe(
      "An account already exists with this email. Try signing in another way."
    );
    expect(friendlyFirebaseError({ code: "auth/requires-recent-login" }, "Fallback")).toBe(
      "Please sign in again before continuing."
    );
  });

  it("extracts Firebase auth codes from Error messages", () => {
    expect(friendlyFirebaseError(new Error("Firebase: Error (auth/wrong-password)."), "Fallback")).toBe(
      "Email or password is incorrect."
    );
  });

  it("falls back when the error is not recognized", () => {
    expect(friendlyFirebaseError({ code: "auth/not-real" }, "Fallback")).toBe("Fallback");
  });

  it("includes raw error detail when requested for unrecognized errors", () => {
    expect(detailedFirebaseError(new Error("Function addDoc() called with invalid data."), "Listing publish failed")).toBe(
      "Listing publish failed: Function addDoc() called with invalid data."
    );
  });
});
