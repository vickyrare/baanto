# Release Checklist

## Web

1. Confirm production environment variables are set:
   - `NEXT_PUBLIC_APP_URL`
   - `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_SHORT_NAME`, `NEXT_PUBLIC_APP_TAGLINE`
   - `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`
   - `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY`
   - `STRIPE_SECRET_KEY`, `STRIPE_CURRENCY`
   - `RESEND_API_KEY`, `RESEND_FROM_EMAIL`
   - `ADMIN_NOTIFICATION_EMAIL` or `SUPPORT_EMAIL`
   - map provider values: `NEXT_PUBLIC_LOCATION_LOOKUP_PROVIDER` plus Mapbox or Google key
   - `ENFORCE_FIREBASE_APP_CHECK=true` after Android App Check is registered
   - public privacy policy route is deployed at `${NEXT_PUBLIC_APP_URL}/privacy`
2. In Firebase Console, register App Check for the Android app with Play Integrity and enable enforcement for Storage and protected API traffic. Keep debug tokens restricted to local development only.
3. Confirm Firebase Analytics and Crashlytics are enabled for the Android app.
4. Run checks:

   ```sh
   npm run test
   npm run build
   ```

5. Deploy Firestore and Storage rules when they changed:

   ```sh
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```

6. Deploy the web app through Vercel or the configured hosting provider.
7. In Admin > System, confirm Firebase, Storage, App Check, Stripe, Resend, and map provider health.

## Android Buyer App

1. Confirm the final package name. The current Firebase registration uses `com.ecommerce.ecommerce_mobile`; only override `ANDROID_APPLICATION_ID` or `applicationId` in `mobile/android/key.properties` after creating a matching Firebase Android app.
2. Confirm Firebase Android app registration and `mobile/android/app/google-services.json` match the final production package name and SHA certificates.
3. Confirm push notifications are enabled for the Firebase project.
4. Confirm Firebase App Check uses Play Integrity for the production Android app and that debug App Check tokens are not allowed in production.
5. Confirm Crashlytics and Analytics data collection are enabled intentionally with Dart defines: `ENABLE_CRASHLYTICS=true` and `ENABLE_ANALYTICS=true` for release builds.
6. Confirm the app icon and splash screen render on a real Android device. Replace the generated `EC` launcher mark with final brand artwork before public launch.
7. Set Android release signing environment variables:

   ```sh
   export ANDROID_KEYSTORE_PATH=/absolute/path/upload-keystore.jks
   export ANDROID_KEYSTORE_PASSWORD=...
   export ANDROID_KEY_ALIAS=...
   export ANDROID_KEY_PASSWORD=...
   ```

8. Run checks:

   ```sh
   cd mobile
   flutter analyze
   flutter test
   flutter build apk --debug
   ```

9. Build the Play release artifact with production Dart defines:

   ```sh
   flutter build appbundle --release \
     --dart-define=APP_NAME=Ecommerce \
     --dart-define=APP_URL=https://ecommerce-phi-steel-42.vercel.app \
     --dart-define=LISTING_CURRENCY=PKR \
     --dart-define=PRIVACY_POLICY_URL=https://ecommerce-phi-steel-42.vercel.app/privacy \
     --dart-define=ENABLE_CRASHLYTICS=true \
     --dart-define=ENABLE_ANALYTICS=true \
     --dart-define=GOOGLE_SERVER_CLIENT_ID=your-web-client-id \
     --dart-define=FIREBASE_API_KEY=your-firebase-api-key \
     --dart-define=FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com \
     --dart-define=FIREBASE_PROJECT_ID=your-project-id \
     --dart-define=FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app \
     --dart-define=FIREBASE_MESSAGING_SENDER_ID=your-sender-id \
     --dart-define=FIREBASE_APP_ID=your-android-app-id
   ```

10. Create the Play Console app entry:
   - app name and default language
   - app category: Shopping
   - privacy policy URL: `${NEXT_PUBLIC_APP_URL}/privacy`
   - Data safety answers for account info, location/address, user content/images, messages, purchases, crash diagnostics, analytics, device identifiers, and push tokens
   - content rating questionnaire
   - target audience and ads declarations
   - store listing graphics, screenshots, short description, and full description
11. Create an Internal testing track, upload the signed `.aab`, add tester emails or a Google Group, and complete the pre-launch report before wider release.
12. Smoke test on a real Android device from the Internal testing track:
   - Google sign-in
   - browse filters
   - listing gallery and variant selection
   - save/unsave
   - cart badge
   - checkout with saved address
   - order appears under Orders
   - push token registration does not block app usage
   - revoked or disabled users are rejected by API actions
   - requests without valid App Check fail after `ENFORCE_FIREBASE_APP_CHECK=true`

## Final Gate

- Verify the working tree is clean.
- Tag the release after deployment is confirmed.
- Keep secrets out of commits; use Vercel, Firebase, and CI secret stores.
