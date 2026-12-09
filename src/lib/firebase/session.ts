import { onAuthStateChanged, type Auth, type User } from "firebase/auth";

export async function ensureCurrentUser(auth: Auth): Promise<User> {
  if (auth.currentUser && !auth.currentUser.isAnonymous) {
    return auth.currentUser;
  }

  return new Promise<User>((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (user) => {
        unsubscribe();

        if (user && !user.isAnonymous) {
          resolve(user);
          return;
        }

        reject(new Error("Please sign in to continue."));
      },
      (error) => {
        unsubscribe();
        reject(error);
      }
    );
  });
}
