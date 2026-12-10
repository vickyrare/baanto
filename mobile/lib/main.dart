import 'dart:async';

import 'package:app_links/app_links.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_analytics/firebase_analytics.dart';
import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'src/api/ecommerce_api_client.dart';
import 'src/app_config.dart';
import 'src/browse/browse_screen.dart';
import 'src/cart/cart_screen.dart';
import 'src/cart/cart_widgets.dart';
import 'src/checkout/checkout_links.dart';
import 'src/give/give_item_screen.dart';
import 'src/give/giver_items_screen.dart';
import 'src/messages/messages_screen.dart';
import 'src/navigation/navigation_badges.dart';
import 'src/notifications/notification_target.dart';
import 'src/orders/orders_screen.dart';
import 'src/profile/profile_screen.dart';
import 'src/seller/seller_workspace.dart';
import 'src/seller_access.dart';
import 'src/widgets/common_widgets.dart';

export 'src/api/ecommerce_api_client.dart';
export 'src/app_config.dart';
export 'src/auth/auth_screen.dart';
export 'src/auth/profile_helpers.dart';
export 'src/browse/browse_screen.dart';
export 'src/browse/browse_widgets.dart';
export 'src/cart/cart_screen.dart';
export 'src/cart/cart_widgets.dart';
export 'src/checkout/checkout_links.dart';
export 'src/give/give_item_screen.dart';
export 'src/listing/listing_detail.dart';
export 'src/messages/messages_screen.dart';
export 'src/models/mobile_models.dart';
export 'src/navigation/navigation_badges.dart';
export 'src/notifications/notification_target.dart';
export 'src/orders/order_widgets.dart';
export 'src/orders/orders_screen.dart';
export 'src/profile/profile_screen.dart';
export 'src/seller/seller_workspace.dart';
export 'src/widgets/common_widgets.dart';

final appNavigatorKey = GlobalKey<NavigatorState>();

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  FlutterError.onError = (details) {
    FlutterError.presentError(details);
  };

  await runZonedGuarded(
    () async {
      try {
        await Firebase.initializeApp(
          options: DefaultFirebaseOptions.currentPlatform,
        );
        await FirebaseAppCheck.instance.activate(
          providerAndroid: kReleaseMode
              ? const AndroidPlayIntegrityProvider()
              : const AndroidDebugProvider(),
        );
        await FirebaseCrashlytics.instance.setCrashlyticsCollectionEnabled(
          AppConfig.crashReportingEnabled,
        );
        await FirebaseAnalytics.instance.setAnalyticsCollectionEnabled(
          AppConfig.analyticsEnabled,
        );
        FlutterError.onError =
            FirebaseCrashlytics.instance.recordFlutterFatalError;
        await GoogleSignIn.instance.initialize(
          serverClientId: AppConfig.googleServerClientId,
        );
        runApp(const BaantoMobileApp());
      } catch (error) {
        runApp(AppStartupFailure(error: cleanError(error)));
      }
    },
    (error, stack) {
      FlutterError.reportError(
        FlutterErrorDetails(exception: error, stack: stack),
      );
      if (Firebase.apps.isNotEmpty) {
        FirebaseCrashlytics.instance.recordError(error, stack, fatal: true);
      }
    },
  );
}

class AppStartupFailure extends StatelessWidget {
  const AppStartupFailure({required this.error, super.key});

  final String error;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      home: Scaffold(
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.error_outline, size: 48),
                  const SizedBox(height: 16),
                  const Text(
                    'App could not start',
                    style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 8),
                  Text(error, textAlign: TextAlign.center),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class BaantoMobileApp extends StatefulWidget {
  const BaantoMobileApp({super.key});

  @override
  State<BaantoMobileApp> createState() => _BaantoMobileAppState();
}

class _BaantoMobileAppState extends State<BaantoMobileApp> {
  static const themePreferenceKey = 'baanto.themeMode';
  bool isDarkMode = false;

  @override
  void initState() {
    super.initState();
    _loadThemeMode();
  }

  Future<void> _loadThemeMode() async {
    final preferences = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(
      () => isDarkMode = preferences.getBool(themePreferenceKey) ?? false,
    );
  }

  Future<void> _toggleThemeMode() async {
    final nextMode = !isDarkMode;
    setState(() => isDarkMode = nextMode);
    final preferences = await SharedPreferences.getInstance();
    await preferences.setBool(themePreferenceKey, nextMode);
  }

  ThemeData _theme(Brightness brightness) {
    final isDark = brightness == Brightness.dark;
    final colorScheme = ColorScheme.fromSeed(
      seedColor: const Color(0xFF0F766E),
      brightness: brightness,
    );
    final surface = isDark ? const Color(0xFF111827) : const Color(0xFFFFFCF8);
    return ThemeData(
      colorScheme: colorScheme,
      useMaterial3: true,
      scaffoldBackgroundColor: surface,
      visualDensity: VisualDensity.adaptivePlatformDensity,
      appBarTheme: AppBarTheme(
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        backgroundColor: surface,
        foregroundColor: colorScheme.onSurface,
        titleTextStyle: TextStyle(
          color: colorScheme.onSurface,
          fontSize: 22,
          fontWeight: FontWeight.w800,
          letterSpacing: 0,
        ),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        margin: EdgeInsets.zero,
        color: isDark ? colorScheme.surfaceContainerLow : Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(8),
          side: BorderSide(
            color: colorScheme.outlineVariant.withValues(alpha: 0.7),
          ),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        elevation: 0,
        height: 72,
        backgroundColor: isDark ? colorScheme.surface : Colors.white,
        indicatorColor: colorScheme.primaryContainer,
        labelTextStyle: WidgetStateProperty.resolveWith(
          (states) => TextStyle(
            fontSize: 12,
            fontWeight: states.contains(WidgetState.selected)
                ? FontWeight.w800
                : FontWeight.w600,
            letterSpacing: 0,
            color: states.contains(WidgetState.selected)
                ? colorScheme.onPrimaryContainer
                : colorScheme.onSurfaceVariant,
          ),
        ),
        iconTheme: WidgetStateProperty.resolveWith(
          (states) => IconThemeData(
            size: 24,
            color: states.contains(WidgetState.selected)
                ? colorScheme.onPrimaryContainer
                : colorScheme.onSurfaceVariant,
          ),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: isDark
            ? colorScheme.surfaceContainerHighest.withValues(alpha: 0.32)
            : const Color(0xFFF4F6FB),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colorScheme.outlineVariant),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colorScheme.outlineVariant),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colorScheme.primary, width: 1.6),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(0, 50),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, 48),
          side: BorderSide(color: colorScheme.outlineVariant),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: isDark
            ? colorScheme.surfaceContainerHighest.withValues(alpha: 0.62)
            : Colors.white,
        selectedColor: colorScheme.primaryContainer,
        disabledColor: colorScheme.surfaceContainerHighest.withValues(
          alpha: 0.38,
        ),
        checkmarkColor: colorScheme.onPrimaryContainer,
        iconTheme: IconThemeData(color: colorScheme.onSurfaceVariant, size: 18),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
        side: BorderSide(color: colorScheme.outlineVariant),
        labelStyle: TextStyle(
          color: colorScheme.onSurface,
          fontWeight: FontWeight.w800,
        ),
        secondaryLabelStyle: TextStyle(
          color: colorScheme.onPrimaryContainer,
          fontWeight: FontWeight.w800,
        ),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: ButtonStyle(
          visualDensity: VisualDensity.compact,
          shape: WidgetStatePropertyAll(
            RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: AppConfig.appName,
      navigatorKey: appNavigatorKey,
      debugShowCheckedModeBanner: false,
      theme: _theme(Brightness.light),
      darkTheme: _theme(Brightness.dark),
      themeMode: isDarkMode ? ThemeMode.dark : ThemeMode.light,
      home: CheckoutDeepLinkHandler(
        child: PushNotificationRegistrar(
          child: BuyerShell(
            key: BuyerShell.shellKey,
            isDarkMode: isDarkMode,
            onToggleThemeMode: _toggleThemeMode,
          ),
        ),
      ),
    );
  }
}

class _AppTitle extends StatelessWidget {
  const _AppTitle();

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 34,
          height: 34,
          decoration: BoxDecoration(
            color: scheme.inverseSurface,
            borderRadius: BorderRadius.circular(10),
          ),
          child: const Icon(
            Icons.volunteer_activism_outlined,
            color: Colors.white,
            size: 20,
          ),
        ),
        const SizedBox(width: 10),
        const Text(AppConfig.appName),
      ],
    );
  }
}

class CheckoutDeepLinkHandler extends StatefulWidget {
  const CheckoutDeepLinkHandler({required this.child, super.key});

  final Widget child;

  @override
  State<CheckoutDeepLinkHandler> createState() =>
      _CheckoutDeepLinkHandlerState();
}

class _CheckoutDeepLinkHandlerState extends State<CheckoutDeepLinkHandler> {
  final appLinks = AppLinks();
  StreamSubscription<Uri>? linkSubscription;
  Uri? lastHandledUri;

  @override
  void initState() {
    super.initState();
    appLinks
        .getInitialLink()
        .then((uri) {
          if (uri != null) _handleUri(uri);
        })
        .catchError((_) {});
    linkSubscription = appLinks.uriLinkStream.listen(
      _handleUri,
      onError: (_) {},
    );
  }

  void _handleUri(Uri uri) {
    if (uri == lastHandledUri) return;
    if (!isSupportedCheckoutReturnUri(uri)) return;
    final shellState = BuyerShell.shellKey.currentState;
    if (shellState == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _handleUri(uri);
      });
      return;
    }
    lastHandledUri = uri;
    final status = checkoutReturnStatusFromUri(uri);
    final sessionId = uri.queryParameters['session_id'] ?? '';
    final orderId = uri.queryParameters['order_id'] ?? '';
    final flow = uri.queryParameters['flow'] ?? 'cart';
    if (status == 'success') {
      shellState.handleStripeCheckoutSuccess(
        flow: flow,
        sessionId: sessionId,
        orderId: orderId,
      );
    } else if (status == 'cancel') {
      shellState.handleStripeCheckoutCancelled(flow: flow, orderId: orderId);
    }
  }

  @override
  void dispose() {
    linkSubscription?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class PushNotificationRegistrar extends StatefulWidget {
  const PushNotificationRegistrar({required this.child, super.key});

  final Widget child;

  @override
  State<PushNotificationRegistrar> createState() =>
      _PushNotificationRegistrarState();
}

class _PushNotificationRegistrarState extends State<PushNotificationRegistrar> {
  StreamSubscription<User?>? authSubscription;
  StreamSubscription<String>? tokenSubscription;
  StreamSubscription<RemoteMessage>? foregroundMessageSubscription;
  StreamSubscription<RemoteMessage>? openedMessageSubscription;
  String registeredUid = '';
  String registeredToken = '';

  @override
  void initState() {
    super.initState();
    authSubscription = FirebaseAuth.instance.authStateChanges().listen((user) {
      if (user == null) {
        registeredUid = '';
        registeredToken = '';
        return;
      }
      _registerCurrentToken(user);
    });
    tokenSubscription = FirebaseMessaging.instance.onTokenRefresh.listen((
      token,
    ) {
      final user = FirebaseAuth.instance.currentUser;
      if (user != null) _sendToken(user, token);
    });
    foregroundMessageSubscription = FirebaseMessaging.onMessage.listen(
      _handleForegroundMessage,
    );
    openedMessageSubscription = FirebaseMessaging.onMessageOpenedApp.listen(
      _handleNotificationOpened,
    );
    FirebaseMessaging.instance.getInitialMessage().then((message) {
      if (message != null) _handleNotificationOpened(message);
    });
  }

  Future<void> _registerCurrentToken(User user) async {
    try {
      final settings = await FirebaseMessaging.instance.requestPermission();
      if (settings.authorizationStatus == AuthorizationStatus.denied) return;
      await FirebaseMessaging.instance
          .setForegroundNotificationPresentationOptions(
            alert: true,
            badge: true,
            sound: true,
          );
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null && token.isNotEmpty) {
        await _sendToken(user, token);
      }
    } catch (error, stack) {
      _recordNotificationDiagnostic(error, stack);
    }
  }

  Future<void> _recordNotificationDiagnostic(
    Object error,
    StackTrace stack,
  ) async {
    debugPrint('Push notification setup failed: $error');
    if (!kDebugMode) {
      await FirebaseCrashlytics.instance.recordError(
        error,
        stack,
        fatal: false,
      );
    }
  }

  Future<void> _sendToken(User user, String token) async {
    if (registeredUid == user.uid && registeredToken == token) return;
    try {
      await FirebaseFirestore.instance.collection('users').doc(user.uid).set({
        'notificationToken': token,
        'notificationTokenUpdatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      registeredUid = user.uid;
      registeredToken = token;
    } catch (error, stack) {
      _recordNotificationDiagnostic(error, stack);
    }
  }

  void _handleForegroundMessage(RemoteMessage message) {
    final context = appNavigatorKey.currentContext;
    if (context == null) return;
    final title = message.notification?.title ?? 'Notification';
    final body =
        message.notification?.body ?? notificationTypeLabel(message.data);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(body.isEmpty ? title : '$title: $body'),
        action: SnackBarAction(
          label: 'Open',
          onPressed: () => _handleNotificationOpened(message),
        ),
      ),
    );
  }

  void _handleNotificationOpened(RemoteMessage message) {
    final shellState = BuyerShell.shellKey.currentState;
    if (shellState == null) return;
    shellState.openNotificationTarget(
      NotificationTarget.fromData(Map<String, dynamic>.from(message.data)),
    );
  }

  @override
  void dispose() {
    authSubscription?.cancel();
    tokenSubscription?.cancel();
    foregroundMessageSubscription?.cancel();
    openedMessageSubscription?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class BuyerShell extends StatefulWidget {
  const BuyerShell({
    required this.isDarkMode,
    required this.onToggleThemeMode,
    super.key,
  });

  static final shellKey = GlobalKey<_BuyerShellState>();

  final bool isDarkMode;
  final VoidCallback onToggleThemeMode;

  @override
  State<BuyerShell> createState() => _BuyerShellState();
}

class _BuyerShellState extends State<BuyerShell> {
  int _tabIndex = 0;
  bool currentUserSignedIn = false;
  bool currentUserIsSeller = false;
  final api = EcommerceApiClient();
  StreamSubscription<User?>? authRedirectSubscription;
  bool hasResolvedInitialAuthState = false;
  bool wasSignedIn = false;

  @override
  void initState() {
    super.initState();
    authRedirectSubscription = FirebaseAuth.instance.authStateChanges().listen((
      user,
    ) {
      final isSignedIn = user != null;
      if (hasResolvedInitialAuthState &&
          isSignedIn &&
          !wasSignedIn &&
          mounted) {
        setState(() => _tabIndex = 0);
      }
      wasSignedIn = isSignedIn;
      hasResolvedInitialAuthState = true;
    });
  }

  @override
  void dispose() {
    authRedirectSubscription?.cancel();
    super.dispose();
  }

  int get giveTabIndex => 1;
  int get savedTabIndex => currentUserSignedIn ? 3 : -1;
  int get cartTabIndex => -1;
  int get ordersTabIndex => -1;
  int get sellerTabIndex => -1;
  int get messagesTabIndex => currentUserSignedIn ? 4 : -1;
  int get profileTabIndex => currentUserSignedIn ? 5 : 2;

  void openTabOrProfile(int index) =>
      setState(() => _tabIndex = index >= 0 ? index : profileTabIndex);

  void openOrdersTab() => openTabOrProfile(ordersTabIndex);
  void openSellerTab() {
    openTabOrProfile(sellerTabIndex);
  }

  void openSellerOrdersTab() {
    final index = sellerTabIndex;
    if (index < 0) {
      openOrdersTab();
      return;
    }
    setState(() => _tabIndex = index);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      SellerWorkspaceScreen.sectionNotifier.value = 0;
    });
  }

  void openSellerReturnsTab() {
    final index = sellerTabIndex;
    if (index < 0) {
      openOrdersTab();
      return;
    }
    setState(() => _tabIndex = index);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      SellerWorkspaceScreen.sectionNotifier.value = 2;
    });
  }

  void openMessagesTab() => openTabOrProfile(messagesTabIndex);

  void openNotificationTarget(NotificationTarget target) {
    if (target.targetsSellerSale && currentUserIsSeller) {
      openSellerOrdersTab();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        SellerOrdersScreen.targetSellerOrderNotifier.value =
            target.sellerOrderId.isNotEmpty
            ? target.sellerOrderId
            : target.orderId;
      });
      return;
    }
    if (target.targetsMessage) {
      openMessagesTab();
      if (target.conversationId.isNotEmpty) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          MessagesScreen.targetConversationNotifier.value =
              target.conversationId;
        });
      }
      return;
    }
    if (target.targetsReturn &&
        (target.returnRequestId.isNotEmpty ||
            target.sellerOrderId.isNotEmpty)) {
      if (currentUserIsSeller) {
        openSellerReturnsTab();
        WidgetsBinding.instance.addPostFrameCallback((_) {
          SellerReturnsScreen.targetReturnNotifier.value =
              target.returnRequestId.isNotEmpty
              ? target.returnRequestId
              : target.sellerOrderId;
        });
      } else {
        openOrdersTab();
        WidgetsBinding.instance.addPostFrameCallback((_) {
          OrdersScreen.targetOrderNotifier.value = target.orderId.isNotEmpty
              ? target.orderId
              : target.sellerOrderId;
        });
      }
      return;
    }
    if (target.targetsSaved || target.targetsListing) {
      final targetIndex = target.targetsSaved && savedTabIndex >= 0
          ? savedTabIndex
          : 0;
      setState(() => _tabIndex = targetIndex);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (target.targetsSaved && savedTabIndex >= 0) {
          SavedScreen.targetListingNotifier.value = target.listingId.isNotEmpty
              ? target.listingId
              : target.savedDocId;
        } else {
          BrowseScreen.targetListingNotifier.value = target.listingId;
        }
      });
      return;
    }
    if (target.orderId.isNotEmpty ||
        target.sellerOrderId.isNotEmpty ||
        target.type.contains('order') ||
        target.targetsSellerSale) {
      openOrdersTab();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        OrdersScreen.targetOrderNotifier.value = target.orderId.isNotEmpty
            ? target.orderId
            : target.sellerOrderId;
      });
      return;
    }
    openOrdersTab();
  }

  void handleStripeCheckoutSuccess({
    required String flow,
    required String sessionId,
    required String orderId,
  }) {
    if (flow == 'order') {
      openTabOrProfile(ordersTabIndex);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        OrdersScreen.paymentReturnNotifier.value = OrderPaymentReturnEvent(
          orderId: orderId,
          sessionId: sessionId,
        );
      });
      showSnackFromNavigator(
        'Payment returned from Stripe. Checking order payment status...',
      );
      return;
    }
    openTabOrProfile(cartTabIndex);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      CartScreen.checkoutReturnNotifier.value = CheckoutReturnEvent.success(
        sessionId: sessionId,
      );
    });
  }

  void handleStripeCheckoutCancelled({
    required String flow,
    required String orderId,
  }) {
    openTabOrProfile(flow == 'order' ? ordersTabIndex : cartTabIndex);
    showSnackFromNavigator('Stripe checkout was cancelled.');
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, userSnapshot) {
        final user = userSnapshot.data;
        return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
          stream: user == null
              ? null
              : FirebaseFirestore.instance
                    .collection('users')
                    .doc(user.uid)
                    .snapshots(),
          builder: (context, profileSnapshot) {
            final profile =
                profileSnapshot.data?.data() ?? const <String, dynamic>{};
            final isSeller = hasMobileSellerAccess(profile);
            currentUserSignedIn = user != null;
            currentUserIsSeller = isSeller;
            final screens = [
              BrowseScreen(api: api),
              GiveItemScreen(
                isSignedIn: user != null,
                onContinue: () => openTabOrProfile(profileTabIndex),
              ),
              if (user != null) const GiverItemsScreen(),
              if (user != null) SavedScreen(api: api),
              if (user != null) MessagesScreen(api: api),
              const ProfileScreen(),
            ];
            final destinations = [
              const NavigationDestination(
                icon: Icon(Icons.search),
                label: 'Browse',
              ),
              const NavigationDestination(
                icon: Icon(Icons.volunteer_activism_outlined),
                selectedIcon: Icon(Icons.volunteer_activism),
                label: 'Give',
              ),
              if (user != null)
                const NavigationDestination(
                  icon: Icon(Icons.inventory_2_outlined),
                  selectedIcon: Icon(Icons.inventory_2),
                  label: 'Your items',
                ),
              if (user != null)
                const NavigationDestination(
                  icon: SavedNavigationIcon(),
                  selectedIcon: SavedNavigationIcon(selected: true),
                  label: 'Saved',
                ),
              if (user != null)
                const NavigationDestination(
                  icon: MessagesNavigationIcon(),
                  selectedIcon: MessagesNavigationIcon(selected: true),
                  label: 'Inbox',
                ),
              const NavigationDestination(
                icon: Icon(Icons.person_outline),
                label: 'Me',
              ),
            ];
            final selectedIndex = _tabIndex.clamp(0, screens.length - 1);
            if (selectedIndex != _tabIndex) {
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (mounted) setState(() => _tabIndex = selectedIndex);
              });
            }

            return Scaffold(
              appBar: AppBar(title: const _AppTitle(), centerTitle: false),
              // Keep each tab at its full height. On some Android devices a
              // dismissed keyboard can leave a stale inset behind and clip the
              // active tab above the navigation bar. Scrollable forms can still
              // be moved above the keyboard by the user.
              resizeToAvoidBottomInset: false,
              body: SafeArea(child: screens[selectedIndex]),
              floatingActionButton: FloatingActionButton(
                tooltip: widget.isDarkMode ? 'Use light mode' : 'Use dark mode',
                onPressed: widget.onToggleThemeMode,
                child: Icon(
                  widget.isDarkMode
                      ? Icons.light_mode_outlined
                      : Icons.dark_mode_outlined,
                ),
              ),
              bottomNavigationBar: NavigationBar(
                selectedIndex: selectedIndex,
                onDestinationSelected: (index) =>
                    setState(() => _tabIndex = index),
                destinations: destinations,
              ),
            );
          },
        );
      },
    );
  }
}

void showSnackFromNavigator(String message) {
  final context = appNavigatorKey.currentContext;
  if (context == null) return;
  showSnack(context, message);
}
