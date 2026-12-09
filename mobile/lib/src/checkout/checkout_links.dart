import '../app_config.dart';

String mobileCheckoutReturnUrl({
  required String status,
  required String flow,
  String orderId = '',
  bool includeStripeSessionPlaceholder = false,
}) {
  final baseUri = Uri.parse(AppConfig.appUrl.replaceAll(RegExp(r'/+$'), ''));
  return baseUri
      .replace(
        path:
            '${baseUri.path.replaceAll(RegExp(r'/+$'), '')}${AppConfig.mobileAppLinkPathPrefix}/$status',
        queryParameters: {
          'flow': flow,
          if (orderId.isNotEmpty) 'order_id': orderId,
          if (includeStripeSessionPlaceholder)
            'session_id': '{CHECKOUT_SESSION_ID}',
        },
      )
      .toString()
      .replaceAll('%7BCHECKOUT_SESSION_ID%7D', '{CHECKOUT_SESSION_ID}');
}

String mobileCheckoutSuccessUrl({required String flow, String orderId = ''}) {
  return mobileCheckoutReturnUrl(
    status: 'success',
    flow: flow,
    orderId: orderId,
    includeStripeSessionPlaceholder: true,
  );
}

String mobileCheckoutCancelUrl({required String flow, String orderId = ''}) {
  return mobileCheckoutReturnUrl(
    status: 'cancel',
    flow: flow,
    orderId: orderId,
  );
}

bool isSupportedCheckoutReturnUri(Uri uri) {
  if (uri.scheme == AppConfig.mobileDeepLinkScheme && uri.host == 'checkout') {
    return checkoutReturnStatusFromUri(uri).isNotEmpty;
  }
  final appHost = Uri.parse(AppConfig.appUrl).host;
  return uri.scheme == 'https' &&
      uri.host == appHost &&
      uri.pathSegments.length >= 3 &&
      uri.pathSegments[0] == 'mobile' &&
      uri.pathSegments[1] == 'checkout' &&
      (uri.pathSegments[2] == 'success' || uri.pathSegments[2] == 'cancel');
}

String checkoutReturnStatusFromUri(Uri uri) {
  if (uri.scheme == AppConfig.mobileDeepLinkScheme && uri.host == 'checkout') {
    return uri.pathSegments.isNotEmpty ? uri.pathSegments.first : '';
  }
  if (uri.pathSegments.length >= 3 &&
      uri.pathSegments[0] == 'mobile' &&
      uri.pathSegments[1] == 'checkout') {
    return uri.pathSegments[2];
  }
  return '';
}
