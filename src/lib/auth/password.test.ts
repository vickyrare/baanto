import { describe, expect, it } from "vitest";
import { validatePasswordChange } from "@/lib/auth/password";

const validInput = {
  canChangePassword: true,
  currentUserReady: true,
  email: "player@example.com",
  form: {
    currentPassword: "current-password",
    newPassword: "new-password",
    confirmPassword: "new-password"
  }
};

describe("password change validation", () => {
  it("requires a signed-in user", () => {
    expect(
      validatePasswordChange({
        ...validInput,
        currentUserReady: false
      })
    ).toBe("Please sign in again before changing your password.");
  });

  it("only allows email/password accounts to change passwords", () => {
    expect(
      validatePasswordChange({
        ...validInput,
        canChangePassword: false
      })
    ).toBe("Password changes are only available for email/password accounts.");
  });

  it("requires a new password with at least 6 characters", () => {
    expect(
      validatePasswordChange({
        ...validInput,
        form: {
          ...validInput.form,
          newPassword: "short",
          confirmPassword: "short"
        }
      })
    ).toBe("Use a new password with at least 6 characters.");
  });

  it("requires matching new password fields", () => {
    expect(
      validatePasswordChange({
        ...validInput,
        form: {
          ...validInput.form,
          confirmPassword: "different-password"
        }
      })
    ).toBe("New passwords do not match.");
  });

  it("requires a confirmed account email", () => {
    expect(
      validatePasswordChange({
        ...validInput,
        email: "   "
      })
    ).toBe("Your account email could not be confirmed. Please sign in again.");
  });

  it("returns no message for a valid password change", () => {
    expect(validatePasswordChange(validInput)).toBe("");
  });
});
