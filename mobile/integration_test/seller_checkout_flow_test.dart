import 'package:baanto/main.dart';
import 'package:baanto/src/seller_access.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  group('seller mobile access', () {
    testWidgets('pilot config allows seller workspace by default', (
      tester,
    ) async {
      expect(AppConfig.requireSellerRole, isFalse);
      expect(hasMobileSellerAccess(const <String, dynamic>{}), isTrue);
    });

    testWidgets('seller/admin profiles are recognized for gated builds', (
      tester,
    ) async {
      expect(hasMobileSellerAccess(const {'isSeller': true}), isTrue);
      expect(hasMobileSellerAccess(const {'isAdmin': true}), isTrue);
    });
  });

  group('checkout flow', () {
    testWidgets('checkout success app link shape stays stable', (tester) async {
      final uri = Uri.parse(
        '${AppConfig.appUrl}${AppConfig.mobileAppLinkPathPrefix}/success?session_id=cs_test_123',
      );

      expect(uri.path, '${AppConfig.mobileAppLinkPathPrefix}/success');
      expect(uri.queryParameters['session_id'], 'cs_test_123');
    });

    testWidgets('checkout cancel app link shape stays stable', (tester) async {
      final uri = Uri.parse(
        '${AppConfig.appUrl}${AppConfig.mobileAppLinkPathPrefix}/cancel',
      );

      expect(uri.path, '${AppConfig.mobileAppLinkPathPrefix}/cancel');
    });
  });
}
