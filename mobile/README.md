# Baanto Mobile

Android-first Flutter app for Baanto.

Tester APK delivery is prepared through [Firebase App Distribution](FIREBASE_APP_DISTRIBUTION.md).

## What this pilot includes

- Browse and filter active listings
- View listing details with image gallery, variants, seller coupons, and delivery details
- Sign in or create an account with email/password or Google
- Register Android push notification tokens for order updates
- Save and unsave items
- Add, remove, and check out cart items
- Manage saved shipping addresses from Profile
- Apply coupon codes
- Place pay-later orders
- View buyer orders

## Run on Android

```sh
flutter pub get
flutter run -d android
```

Configuration can be supplied with Dart defines when needed. Use `PRIVACY_POLICY_URL`, `ENABLE_CRASHLYTICS`, and `ENABLE_ANALYTICS` for release-readiness controls.


```sh
flutter run -d android \
  --dart-define=APP_NAME=Baanto \
  --dart-define=APP_URL=https://baanto.pk \
  --dart-define=LISTING_CURRENCY=PKR \
  --dart-define=GOOGLE_SERVER_CLIENT_ID=your-web-client-id \
  --dart-define=PRIVACY_POLICY_URL=https://baanto.pk/privacy \
  --dart-define=ENABLE_CRASHLYTICS=false \
  --dart-define=ENABLE_ANALYTICS=false \
  --dart-define=FIREBASE_API_KEY=your-firebase-api-key \
  --dart-define=FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com \
  --dart-define=FIREBASE_PROJECT_ID=your-project-id \
  --dart-define=FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app \
  --dart-define=FIREBASE_MESSAGING_SENDER_ID=your-sender-id \
  --dart-define=FIREBASE_APP_ID=your-android-app-id
```

## App Check

Debug builds use the Firebase App Check debug provider. Release builds use Android Play Integrity. Before production release, register the Android app in Firebase App Check, add the Play Integrity provider, deploy tightened Storage rules, and set `ENFORCE_FIREBASE_APP_CHECK=true` on the API host.

## Release build

The Android package ID is `com.cistemcode.baanto`. Register this exact package name in the Baanto Firebase project and Play Console before a release upload. The Firebase Android app and Play Console app must use the same package name.

Release builds must be signed with a real upload key. Provide signing values either through environment variables in CI:

```sh
export ANDROID_KEYSTORE_PATH=/absolute/path/upload-keystore.jks
export ANDROID_KEYSTORE_PASSWORD=...
export ANDROID_KEY_ALIAS=...
export ANDROID_KEY_PASSWORD=...
export ANDROID_APPLICATION_ID=com.cistemcode.baanto
export ANDROID_APP_NAME=Baanto
flutter build appbundle --release \
  --dart-define=APP_NAME=Baanto \
  --dart-define=APP_URL=https://baanto.pk \
  --dart-define=LISTING_CURRENCY=PKR \
  --dart-define=PRIVACY_POLICY_URL=https://baanto.pk/privacy \
  --dart-define=ENABLE_CRASHLYTICS=true \
  --dart-define=ENABLE_ANALYTICS=true
```

Or create `android/key.properties` locally:

```properties
storeFile=/absolute/path/upload-keystore.jks
storePassword=...
keyAlias=...
keyPassword=...
applicationId=com.cistemcode.baanto
appName=Baanto
```

`android/key.properties` and keystore files are ignored by git. If signing values are missing, release builds fail instead of producing a debug-signed artifact.
