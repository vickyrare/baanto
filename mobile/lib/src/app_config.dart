import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import 'package:intl/intl.dart';

class AppConfig {
  const AppConfig._();

  static const appName = String.fromEnvironment(
    'APP_NAME',
    defaultValue: 'Baanto',
  );

  static const appUrl = String.fromEnvironment(
    'APP_URL',
    defaultValue: 'https://baanto.pk',
  );

  static const currencyCode = String.fromEnvironment(
    'LISTING_CURRENCY',
    defaultValue: 'PKR',
  );

  static const googleServerClientId = String.fromEnvironment(
    'GOOGLE_SERVER_CLIENT_ID',
    defaultValue: '',
  );

  static const mapboxAccessToken = String.fromEnvironment(
    'MAPBOX_ACCESS_TOKEN',
    defaultValue: '',
  );

  static const privacyPolicyUrl = String.fromEnvironment(
    'PRIVACY_POLICY_URL',
    defaultValue: 'https://baanto.pk/privacy',
  );

  static const crashReportingEnabled = bool.fromEnvironment(
    'ENABLE_CRASHLYTICS',
    defaultValue: kReleaseMode,
  );

  static const analyticsEnabled = bool.fromEnvironment(
    'ENABLE_ANALYTICS',
    defaultValue: kReleaseMode,
  );

  // Temporary compatibility settings for inherited checkout and seller code.
  // Baanto's active navigation does not expose these flows.
  static const requireSellerRole = false;
  static const mobileDeepLinkScheme = 'baanto';
  static const mobileAppLinkPathPrefix = '/mobile/checkout';

  static const apiTimeout = Duration(seconds: 20);
  static const avatarUploadMaxBytes = 5 * 1024 * 1024;
  static const listingUploadMaxBytes = 8 * 1024 * 1024;
  static const messageUploadMaxBytes = 8 * 1024 * 1024;
  static const maxMessageImages = 4;
  static const maxListingPhotos = 6;
  static const mobileDeviceIdPreferenceKey = 'baanto_mobile_device_id';
  static const recentSearchesPreferenceKey = 'baanto_recent_searches';
}

class DefaultFirebaseOptions {
  const DefaultFirebaseOptions._();

  static FirebaseOptions get currentPlatform {
    if (defaultTargetPlatform != TargetPlatform.android) {
      throw UnsupportedError(
        'Ecommerce mobile currently supports Android only.',
      );
    }

    return const FirebaseOptions(
      apiKey: String.fromEnvironment('FIREBASE_API_KEY', defaultValue: ''),
      authDomain: String.fromEnvironment(
        'FIREBASE_AUTH_DOMAIN',
        defaultValue: '',
      ),
      projectId: String.fromEnvironment(
        'FIREBASE_PROJECT_ID',
        defaultValue: '',
      ),
      storageBucket: String.fromEnvironment(
        'FIREBASE_STORAGE_BUCKET',
        defaultValue: '',
      ),
      messagingSenderId: String.fromEnvironment(
        'FIREBASE_MESSAGING_SENDER_ID',
        defaultValue: '',
      ),
      appId: String.fromEnvironment('FIREBASE_APP_ID', defaultValue: ''),
    );
  }
}

final moneyFormat = NumberFormat.currency(
  name: AppConfig.currencyCode,
  symbol: AppConfig.currencyCode == 'USD' ? r'$' : '${AppConfig.currencyCode} ',
  decimalDigits: 2,
);

String money(num value) => moneyFormat.format(value);
