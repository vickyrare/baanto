import 'package:baanto/main.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('normalizes Firestore scalar values', () {
    expect(stringValue(' T-shirt ', 'fallback'), 'T-shirt');
    expect(stringValue('', 'fallback'), 'fallback');
    expect(numberValue(9), 9);
    expect(intValue(3.8), 3);
  });

  test('validates image upload size and content type', () {
    expect(
      isAllowedImageUpload(
        bytes: 1024,
        contentType: 'image/jpeg',
        maxBytes: AppConfig.avatarUploadMaxBytes,
      ),
      isTrue,
    );
    expect(
      isAllowedImageUpload(
        bytes: AppConfig.avatarUploadMaxBytes + 1,
        contentType: 'image/jpeg',
        maxBytes: AppConfig.avatarUploadMaxBytes,
      ),
      isFalse,
    );
    expect(
      isAllowedImageUpload(
        bytes: 1024,
        contentType: 'text/plain',
        maxBytes: AppConfig.avatarUploadMaxBytes,
      ),
      isFalse,
    );
  });

  test('decodes JSON maps defensively', () {
    expect(decodeJsonMap('{"ok":true}', 'application/json')['ok'], isTrue);
    expect(decodeJsonMap('[1,2,3]', 'application/json'), isEmpty);
    expect(decodeJsonMap('not json', 'application/json'), isEmpty);
    expect(decodeJsonMap('{"ok":true}', 'text/html'), isEmpty);
  });

  test('normalizes common reliability errors', () {
    expect(
      cleanError(Exception('TimeoutException after 20s')),
      'Request timed out. Check your connection and try again.',
    );
    expect(
      cleanError(Exception('permission-denied')),
      'You do not have permission to do that.',
    );
    expect(
      cleanError(Exception('App Check token is invalid.')),
      'App security verification failed. Update the app or try again later.',
    );
  });

  test('formats money with configured currency', () {
    expect(money(9), contains('9.00'));
  });

  test('selects variant price, quantity, and label', () {
    final variants = parseVariants([
      {
        'id': 'size-s-color-black',
        'optionValues': {'Size': 'S', 'Color': 'Black'},
        'price': 12.5,
        'quantity': 3,
        'status': 'active',
      },
    ]);
    final listing = Listing(
      id: 'listing-1',
      slug: 'listing-1',
      title: 'T-shirt',
      category: 'Fashion',
      condition: 'New',
      description: '',
      price: 10,
      quantity: 8,
      sellerId: 'seller-1',
      sellerName: 'Seller',
      sellerHandle: 'seller',
      location: 'Karachi',
      shipping: 'Standard postage',
      imageUrls: const [],
      postageCost: 0,
      variants: variants,
    );

    final selection = selectedVariant(listing, 'size-s-color-black');

    expect(selection.price, 12.5);
    expect(selection.quantity, 3);
    expect(selection.label, 'Size: S · Color: Black');
  });

  test('sorts browse listings by search relevance and price', () {
    Listing listing(String id, String title, double price) => Listing(
      id: id,
      slug: id,
      title: title,
      category: 'Home & Lifestyle',
      condition: 'New',
      description: '',
      price: price,
      quantity: 1,
      sellerId: 'seller-1',
      sellerName: 'Seller',
      sellerHandle: 'seller',
      location: 'Karachi',
      shipping: 'Standard postage',
      imageUrls: const [],
      postageCost: 0,
      variants: const [],
    );

    final listings = [
      listing('3', 'Travel prayer mat', 30),
      listing('2', 'Prayer beads', 10),
      listing('1', 'Mat cover', 5),
    ];

    expect(
      sortBrowseListings(
        listings,
        queryText: 'prayer',
        sortMode: browseSortRelevance,
      ).map((listing) => listing.title),
      ['Prayer beads', 'Travel prayer mat', 'Mat cover'],
    );
    expect(
      sortBrowseListings(
        listings,
        queryText: 'prayer',
        sortMode: browseSortPriceLow,
      ).map((listing) => listing.title),
      ['Mat cover', 'Prayer beads', 'Travel prayer mat'],
    );
  });

  test('matches browse filters for category price and free postage', () {
    final listing = Listing(
      id: 'listing-1',
      slug: 'listing-1',
      title: 'Prayer mat',
      category: 'Home & Lifestyle',
      condition: 'New',
      description: '',
      price: 25,
      quantity: 2,
      sellerId: 'seller-1',
      sellerName: 'Waqqas',
      sellerHandle: 'waqqas',
      location: 'Karachi',
      shipping: 'Standard postage',
      imageUrls: const [],
      postageCost: 0,
      variants: const [],
    );

    expect(
      matchesBrowseFilters(
        listing,
        queryText: 'mat',
        category: 'Home & Lifestyle',
        condition: 'New',
        priceBand: priceBandUnder34,
        freePostageOnly: true,
      ),
      isTrue,
    );
    expect(
      matchesBrowseFilters(
        listing,
        queryText: '',
        category: 'Fashion',
        condition: '',
        priceBand: '',
        freePostageOnly: false,
      ),
      isFalse,
    );
  });
  test('builds checkout return URLs as Android App Links', () {
    final successUrl = mobileCheckoutSuccessUrl(
      flow: 'order',
      orderId: 'order-1',
    );
    final successUri = Uri.parse(
      successUrl.replaceAll('{CHECKOUT_SESSION_ID}', 'cs_test_123'),
    );

    expect(successUri.scheme, 'https');
    expect(successUri.host, Uri.parse(AppConfig.appUrl).host);
    expect(successUri.path, '/mobile/checkout/success');
    expect(successUri.queryParameters['flow'], 'order');
    expect(successUri.queryParameters['order_id'], 'order-1');
    expect(successUri.queryParameters['session_id'], 'cs_test_123');
    expect(isSupportedCheckoutReturnUri(successUri), isTrue);
    expect(checkoutReturnStatusFromUri(successUri), 'success');

    final legacyUri = Uri.parse('baanto://checkout/cancel?flow=cart');
    expect(isSupportedCheckoutReturnUri(legacyUri), isTrue);
    expect(checkoutReturnStatusFromUri(legacyUri), 'cancel');
  });

  test('recognizes finalized checkout status from webhook polling', () {
    const status = CheckoutFinalizationStatus(
      status: 'finalized',
      orderId: 'order-1',
      paymentStatus: 'paid',
      total: 42,
      itemCount: 2,
    );

    expect(status.isFinalized, isTrue);
    expect(status.orderId, 'order-1');
  });

  test('parses push notification deep link targets', () {
    final messageTarget = NotificationTarget.fromData({
      'type': 'message.created',
      'conversationId': 'conversation-1',
    });
    expect(messageTarget.targetsMessage, isTrue);
    expect(messageTarget.conversationId, 'conversation-1');

    final returnTarget = NotificationTarget.fromData({
      'type': 'return.updated',
      'sellerOrderId': 'seller-order-1',
      'returnRequestId': 'return-1',
    });
    expect(returnTarget.targetsReturn, isTrue);
    expect(returnTarget.returnRequestId, 'return-1');

    final savedTarget = NotificationTarget.fromData({
      'type': 'saved.item',
      'listingId': 'listing-1',
      'savedDocId': 'saved-1',
    });
    expect(savedTarget.targetsSaved, isTrue);
    expect(savedTarget.targetsListing, isTrue);
  });
}
