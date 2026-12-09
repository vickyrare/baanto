export type PasswordChangeForm = {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
};

export type PasswordChangeValidationInput = {
  canChangePassword: boolean;
  currentUserReady: boolean;
  email: string;
  form: PasswordChangeForm;
};

export function validatePasswordChange(input: PasswordChangeValidationInput) {
  if (!input.currentUserReady) {
    return "Please sign in again before changing your password.";
  }

  if (!input.canChangePassword) {
    return "Password changes are only available for email/password accounts.";
  }

  if (input.form.newPassword.length < 6) {
    return "Use a new password with at least 6 characters.";
  }

  if (input.form.newPassword !== input.form.confirmPassword) {
    return "New passwords do not match.";
  }

  if (!input.email.trim()) {
    return "Your account email could not be confirmed. Please sign in again.";
  }

  return "";
}
