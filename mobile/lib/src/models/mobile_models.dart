import 'dart:async';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';

import '../api/ecommerce_api_client.dart';
import '../app_config.dart';

class Listing {
  const Listing({
    required this.id,
    required this.slug,
    required this.title,
    required this.category,
    required this.condition,
    required this.description,
    required this.price,
    required this.quantity,
    required this.sellerId,
    required this.sellerName,
    required this.sellerHandle,
    this.sellerEmail = '',
    this.sellerPhotoURL = '',
    required this.location,
    required this.shipping,
    required this.imageUrls,
    this.mediumImageUrls = const <String>[],
    this.thumbnailImageUrls = const <String>[],
    required this.postageCost,
    required this.variants,
    this.status = 'active',
    this.coverStyle = 'general-merchandise',
  });

  final String id;
  final String slug;
  final String title;
  final String category;
  final String condition;
  final String description;
  final double price;
  final int quantity;
  final String sellerId;
  final String sellerName;
  final String sellerHandle;
  final String sellerEmail;
  final String sellerPhotoURL;
  final String location;
  final String shipping;
  final List<String> imageUrls;
  final List<String> mediumImageUrls;
  final List<String> thumbnailImageUrls;
  final double postageCost;
  final List<ProductVariant> variants;
  final String status;
  final String coverStyle;

  String get primaryImageUrl => imageUrls.isNotEmpty ? imageUrls.first : '';
  String get primaryMediumImageUrl =>
      mediumImageUrls.isNotEmpty ? mediumImageUrls.first : primaryImageUrl;
  String get primaryThumbnailImageUrl => thumbnailImageUrls.isNotEmpty
      ? thumbnailImageUrls.first
      : primaryMediumImageUrl;
  bool get hasFreePostage => postageCost <= 0;

  factory Listing.fromDoc(DocumentSnapshot<Map<String, dynamic>> doc) {
    final data = doc.data() ?? const <String, dynamic>{};
    return Listing.fromMap(doc.id, data);
  }

  factory Listing.fromMap(String id, Map<String, dynamic> data) {
    final images = <String>[
      if ((data['primaryImageUrl'] as String? ?? '').trim().isNotEmpty)
        (data['primaryImageUrl'] as String).trim(),
      ...((data['imageUrls'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<String>()
          .where((url) => url.trim().isNotEmpty)),
    ];

    final mediumImages = stringList(data['mediumImageUrls']);
    final thumbnailImages = stringList(data['thumbnailImageUrls']);

    return Listing(
      id: id,
      slug: stringValue(data['slug'], id),
      title: stringValue(data['title'], 'Untitled item'),
      category: stringValue(data['category'], 'Other'),
      condition: stringValue(data['condition'], 'New'),
      description: stringValue(data['description'], ''),
      price: numberValue(data['price']),
      quantity: intValue(data['quantity']),
      sellerId: stringValue(data['sellerId'], ''),
      sellerName: stringValue(data['sellerName'], 'Seller'),
      sellerHandle: stringValue(data['sellerHandle'], 'seller'),
      sellerEmail: stringValue(data['sellerEmail'], ''),
      sellerPhotoURL: stringValue(data['sellerPhotoURL'], ''),
      location: stringValue(
        data['location'],
        data['sellerLocation'] as String? ?? '',
      ),
      shipping: stringValue(data['shipping'], 'Standard postage'),
      imageUrls: images.toSet().toList(),
      mediumImageUrls: images
          .asMap()
          .entries
          .map(
            (entry) => mediumImages.length > entry.key
                ? mediumImages[entry.key]
                : entry.value,
          )
          .toList(),
      thumbnailImageUrls: images
          .asMap()
          .entries
          .map(
            (entry) => thumbnailImages.length > entry.key
                ? thumbnailImages[entry.key]
                : (mediumImages.length > entry.key
                      ? mediumImages[entry.key]
                      : entry.value),
          )
          .toList(),
      postageCost: numberValue(data['postageCost']),
      variants: parseVariants(data['variants']),
      status: stringValue(data['status'], 'active'),
      coverStyle: stringValue(data['coverStyle'], 'general-merchandise'),
    );
  }
}

class ProductVariant {
  const ProductVariant({
    required this.id,
    required this.optionValues,
    required this.price,
    required this.quantity,
    required this.status,
    required this.imageUrl,
  });

  final String id;
  final Map<String, String> optionValues;
  final double? price;
  final int quantity;
  final String status;
  final String imageUrl;

  bool get isAvailable => status == 'active' && quantity > 0;

  String get label => optionValues.entries
      .where((entry) => entry.value.trim().isNotEmpty)
      .map((entry) => '${entry.key}: ${entry.value}')
      .join(' · ');

  Map<String, dynamic> toInventoryJson({double? nextPrice, int? nextQuantity}) {
    final quantityValue = nextQuantity ?? quantity;
    return {
      'id': id,
      'optionValues': optionValues,
      if (nextPrice ?? price case final priceValue?) 'price': priceValue,
      'quantity': quantityValue,
      'status': quantityValue > 0 ? 'active' : 'out_of_stock',
      'imageUrl': imageUrl,
    };
  }
}

class SelectedVariant {
  const SelectedVariant({
    required this.variant,
    required this.price,
    required this.quantity,
    required this.label,
    required this.imageUrl,
  });

  final ProductVariant? variant;
  final double price;
  final int quantity;
  final String label;
  final String imageUrl;
}

List<ProductVariant> parseVariants(Object? value) {
  if (value is! List) return const <ProductVariant>[];
  return value
      .whereType<Map>()
      .map((variant) {
        final id = stringValue(variant['id'], '');
        final optionValuesRaw = variant['optionValues'];
        if (id.isEmpty || optionValuesRaw is! Map) return null;
        final optionValues = <String, String>{};
        for (final entry in optionValuesRaw.entries) {
          final name = stringValue(entry.key, '');
          final optionValue = stringValue(entry.value, '');
          if (name.isNotEmpty && optionValue.isNotEmpty) {
            optionValues[name] = optionValue;
          }
        }
        if (optionValues.isEmpty) return null;
        final status = stringValue(variant['status'], 'active');
        return ProductVariant(
          id: id,
          optionValues: optionValues,
          price: variant['price'] is num ? numberValue(variant['price']) : null,
          quantity: intValue(variant['quantity']),
          status: status == 'disabled' || status == 'out_of_stock'
              ? status
              : 'active',
          imageUrl: stringValue(variant['imageUrl'], ''),
        );
      })
      .whereType<ProductVariant>()
      .toList();
}

ProductVariant? firstAvailableVariant(Listing listing) {
  for (final variant in listing.variants) {
    if (variant.isAvailable) return variant;
  }
  return null;
}

SelectedVariant selectedVariant(Listing listing, String? variantId) {
  final variant = variantId == null || variantId.isEmpty
      ? null
      : listing.variants.where((item) => item.id == variantId).firstOrNull;
  return SelectedVariant(
    variant: variant,
    price: variant?.price ?? listing.price,
    quantity: variant?.quantity ?? listing.quantity,
    label: variant?.label ?? '',
    imageUrl: variant?.imageUrl.isNotEmpty == true
        ? variant!.imageUrl
        : listing.primaryImageUrl,
  );
}

class SellerCoupon {
  const SellerCoupon({
    required this.id,
    required this.code,
    required this.discountType,
    required this.discountValue,
    required this.expiresAt,
  });

  final String id;
  final String code;
  final String discountType;
  final double discountValue;
  final DateTime expiresAt;

  String get label => discountType == 'fixed'
      ? '${money(discountValue)} off'
      : '${discountValue.toStringAsFixed(discountValue.truncateToDouble() == discountValue ? 0 : 2)}% off';

  factory SellerCoupon.fromDoc(DocumentSnapshot<Map<String, dynamic>> doc) {
    final data = doc.data() ?? const <String, dynamic>{};
    return SellerCoupon(
      id: doc.id,
      code: stringValue(data['code'], ''),
      discountType: stringValue(data['discountType'], 'percentage'),
      discountValue: numberValue(data['discountValue']),
      expiresAt: dateValue(data['expiresAt']) ?? DateTime.now(),
    );
  }
}

class CartEntry {
  const CartEntry({
    required this.cartDocId,
    required this.listing,
    required this.quantity,
    required this.variantId,
    required this.variantLabel,
  });

  final String cartDocId;
  final Listing listing;
  final int quantity;
  final String variantId;
  final String variantLabel;

  SelectedVariant get selection => selectedVariant(listing, variantId);
  double get unitPrice => selection.price;
  double get itemTotal => unitPrice * quantity;
  double get deliveryFee => listing.postageCost;
  double get lineTotal => itemTotal + deliveryFee;
  String get displayVariantLabel =>
      variantLabel.isNotEmpty ? variantLabel : selection.label;
}

class UserAddress {
  const UserAddress({
    required this.id,
    required this.label,
    required this.recipientName,
    required this.street1,
    required this.street2,
    required this.city,
    required this.state,
    required this.postalCode,
    required this.country,
    required this.phone,
  });

  final String id;
  final String label;
  final String recipientName;
  final String street1;
  final String street2;
  final String city;
  final String state;
  final String postalCode;
  final String country;
  final String phone;

  String get displayLabel => label.isNotEmpty ? label : recipientName;

  List<String> get summaryLines => [
    recipientName,
    street1,
    street2,
    [city, state, postalCode].where((part) => part.isNotEmpty).join(' '),
    country,
  ].where((line) => line.isNotEmpty).toList();

  Map<String, dynamic> toOrderJson() => {
    'label': label,
    'recipientName': recipientName,
    'street1': street1,
    'street2': street2,
    'city': city,
    'state': state,
    'postalCode': postalCode,
    'country': country,
    'phone': phone,
  };

  Map<String, dynamic> toProfileJson() => {
    'id': id,
    'label': label,
    'recipientName': recipientName,
    'street1': street1,
    'street2': street2,
    'city': city,
    'state': state,
    'postalCode': postalCode,
    'country': country,
    'phone': phone,
  };
}

class AddressBook {
  const AddressBook({required this.addresses, required this.primaryAddressId});

  final List<UserAddress> addresses;
  final String primaryAddressId;

  UserAddress? addressFor(String selectedAddressId) {
    return addresses
            .where((address) => address.id == selectedAddressId)
            .firstOrNull ??
        addresses
            .where((address) => address.id == primaryAddressId)
            .firstOrNull ??
        addresses.firstOrNull;
  }
}

AddressBook parseAddressBook(Map<String, dynamic>? data) {
  final addresses =
      ((data?['addresses'] as List<dynamic>? ?? const <dynamic>[])
            .whereType<Map>()
            .map(parseUserAddress)
            .whereType<UserAddress>()
            .toList())
        ..sort((left, right) => left.label.compareTo(right.label));
  final primaryAddressId = stringValue(data?['primaryAddressId'], '');
  addresses.sort((left, right) {
    if (left.id == primaryAddressId) return -1;
    if (right.id == primaryAddressId) return 1;
    return left.displayLabel.compareTo(right.displayLabel);
  });
  return AddressBook(addresses: addresses, primaryAddressId: primaryAddressId);
}

UserAddress? parseUserAddress(Map<dynamic, dynamic> value) {
  final id = stringValue(value['id'], '');
  if (id.isEmpty) return null;
  return UserAddress(
    id: id,
    label: stringValue(value['label'], ''),
    recipientName: stringValue(value['recipientName'], ''),
    street1: stringValue(value['street1'], ''),
    street2: stringValue(value['street2'], ''),
    city: stringValue(value['city'], ''),
    state: stringValue(value['state'], ''),
    postalCode: stringValue(value['postalCode'], ''),
    country: stringValue(value['country'], ''),
    phone: stringValue(value['phone'], ''),
  );
}

List<String> missingAddressFields(UserAddress? address) {
  if (address == null) return const ['shipping address'];
  return <String>[
    if (address.recipientName.isEmpty) 'recipient name',
    if (address.street1.isEmpty) 'street',
    if (address.city.isEmpty) 'city',
    if (address.state.isEmpty) 'state',
    if (address.postalCode.isEmpty) 'postcode',
    if (address.country.isEmpty) 'country',
  ];
}

Future<void> saveUserAddress({
  required User user,
  required AddressBook addressBook,
  required UserAddress address,
  bool makePrimary = false,
}) async {
  await EcommerceApiClient().post(
    '/api/mobile/profile',
    user: user,
    body: {
      'action': 'save_address',
      'address': address.toProfileJson(),
      'makePrimary': makePrimary || addressBook.primaryAddressId.isEmpty,
    },
  );
}

class ConversationSummary {
  const ConversationSummary({
    required this.id,
    required this.listingId,
    required this.listingSlug,
    required this.listingTitle,
    required this.listingImageUrl,
    required this.buyerId,
    required this.buyerEmail,
    required this.buyerName,
    required this.buyerPhotoURL,
    required this.sellerId,
    required this.sellerEmail,
    required this.sellerName,
    required this.sellerPhotoURL,
    required this.lastMessageText,
    required this.lastMessageSenderId,
    required this.lastMessageAt,
    required this.updatedAt,
    required this.readAt,
  });

  final String id;
  final String listingId;
  final String listingSlug;
  final String listingTitle;
  final String listingImageUrl;
  final String buyerId;
  final String buyerEmail;
  final String buyerName;
  final String buyerPhotoURL;
  final String sellerId;
  final String sellerEmail;
  final String sellerName;
  final String sellerPhotoURL;
  final String lastMessageText;
  final String lastMessageSenderId;
  final DateTime? lastMessageAt;
  final DateTime? updatedAt;
  final DateTime? readAt;

  bool get isUnread {
    final lastAt = lastMessageAt ?? updatedAt;
    return lastMessageSenderId.isNotEmpty &&
        lastAt != null &&
        (readAt == null || lastAt.isAfter(readAt!));
  }

  String titleFor(String userId) => userId == sellerId ? buyerName : sellerName;
  String photoFor(String userId) =>
      userId == sellerId ? buyerPhotoURL : sellerPhotoURL;

  Map<String, dynamic> toApiJson() => {
    'id': id,
    'listingId': listingId,
    'listingSlug': listingSlug,
    'listingTitle': listingTitle,
    'listingImageUrl': listingImageUrl,
    'buyerId': buyerId,
    'buyerEmail': buyerEmail,
    'buyerName': buyerName,
    'buyerPhotoURL': buyerPhotoURL,
    'sellerId': sellerId,
    'sellerEmail': sellerEmail,
    'sellerName': sellerName,
    'sellerPhotoURL': sellerPhotoURL,
  };

  factory ConversationSummary.fromDoc(
    QueryDocumentSnapshot<Map<String, dynamic>> doc,
    String userId,
  ) {
    final data = doc.data();
    final readBy = data['readBy'];
    final readAt = readBy is Map ? dateValue(readBy[userId]) : null;
    final lastMessageAt = dateValue(data['lastMessageAt']);
    final updatedAt = dateValue(data['updatedAt']);
    final buyerName = stringValue(data['buyerName'], 'Buyer');
    final sellerName = stringValue(data['sellerName'], 'Seller');
    return ConversationSummary(
      id: doc.id,
      listingId: stringValue(data['listingId'], ''),
      listingSlug: stringValue(data['listingSlug'], ''),
      listingTitle: stringValue(data['listingTitle'], 'Listing'),
      listingImageUrl: stringValue(data['listingImageUrl'], ''),
      buyerId: stringValue(data['buyerId'], ''),
      buyerEmail: stringValue(data['buyerEmail'], ''),
      buyerName: buyerName.isEmpty ? 'Buyer' : buyerName,
      buyerPhotoURL: stringValue(data['buyerPhotoURL'], ''),
      sellerId: stringValue(data['sellerId'], ''),
      sellerEmail: stringValue(data['sellerEmail'], ''),
      sellerName: sellerName.isEmpty ? 'Seller' : sellerName,
      sellerPhotoURL: stringValue(data['sellerPhotoURL'], ''),
      lastMessageText: stringValue(data['lastMessageText'], ''),
      lastMessageSenderId: stringValue(data['lastMessageSenderId'], ''),
      lastMessageAt: lastMessageAt,
      updatedAt: updatedAt,
      readAt: readAt,
    );
  }
}

Stream<List<ConversationSummary>> conversationSummariesForUser(User user) {
  final controller = StreamController<List<ConversationSummary>>();
  List<QueryDocumentSnapshot<Map<String, dynamic>>> buyerDocs = [];
  List<QueryDocumentSnapshot<Map<String, dynamic>>> sellerDocs = [];

  void emit() {
    final conversationsById = <String, ConversationSummary>{};
    for (final doc in [...buyerDocs, ...sellerDocs]) {
      final conversation = ConversationSummary.fromDoc(doc, user.uid);
      if (conversation.buyerId == user.uid ||
          conversation.sellerId == user.uid) {
        conversationsById[conversation.id] = conversation;
      }
    }
    final conversations = conversationsById.values.toList()
      ..sort((left, right) {
        final rightAt = right.updatedAt ?? right.lastMessageAt;
        final leftAt = left.updatedAt ?? left.lastMessageAt;
        if (rightAt == null && leftAt == null) return 0;
        if (rightAt == null) return -1;
        if (leftAt == null) return 1;
        return rightAt.compareTo(leftAt);
      });
    if (!controller.isClosed) controller.add(conversations);
  }

  void reportError(Object error, StackTrace stackTrace) {
    if (!controller.isClosed) controller.addError(error, stackTrace);
  }

  final conversations = FirebaseFirestore.instance.collection('conversations');
  final buyerSubscription = conversations
      .where('buyerId', isEqualTo: user.uid)
      .snapshots()
      .listen((snapshot) {
        buyerDocs = snapshot.docs;
        emit();
      }, onError: reportError);
  final sellerSubscription = conversations
      .where('sellerId', isEqualTo: user.uid)
      .snapshots()
      .listen((snapshot) {
        sellerDocs = snapshot.docs;
        emit();
      }, onError: reportError);

  controller.onCancel = () async {
    await buyerSubscription.cancel();
    await sellerSubscription.cancel();
  };

  return controller.stream;
}

class ConversationMessage {
  const ConversationMessage({
    required this.id,
    required this.senderId,
    required this.senderName,
    required this.senderPhotoURL,
    required this.body,
    required this.createdAt,
    required this.attachmentUrls,
    required this.attachmentMediumUrls,
    required this.attachmentThumbnailUrls,
  });

  final String id;
  final String senderId;
  final String senderName;
  final String senderPhotoURL;
  final String body;
  final DateTime? createdAt;
  final List<String> attachmentUrls;
  final List<String> attachmentMediumUrls;
  final List<String> attachmentThumbnailUrls;

  factory ConversationMessage.fromDoc(
    QueryDocumentSnapshot<Map<String, dynamic>> doc,
  ) {
    final data = doc.data();
    return ConversationMessage(
      id: doc.id,
      senderId: stringValue(data['senderId'], ''),
      senderName: stringValue(data['senderName'], 'User'),
      senderPhotoURL: stringValue(data['senderPhotoURL'], ''),
      body: stringValue(data['body'], ''),
      createdAt: dateValue(data['createdAt']),
      attachmentUrls: stringList(data['attachmentUrls']),
      attachmentMediumUrls: stringList(data['attachmentMediumUrls']),
      attachmentThumbnailUrls: stringList(data['attachmentThumbnailUrls']),
    );
  }
}

class BuyerOrder {
  const BuyerOrder({
    required this.id,
    required this.status,
    required this.paymentStatus,
    required this.paymentProvider,
    required this.subtotal,
    required this.shippingTotal,
    required this.discountTotal,
    required this.total,
    required this.createdAt,
    required this.shippingAddress,
    required this.items,
    this.sellerOrders = const <BuyerSellerOrderSegment>[],
  });

  final String id;
  final String status;
  final String paymentStatus;
  final String paymentProvider;
  final double subtotal;
  final double shippingTotal;
  final double discountTotal;
  final double total;
  final DateTime? createdAt;
  final UserAddress? shippingAddress;
  final List<BuyerOrderItem> items;
  final List<BuyerSellerOrderSegment> sellerOrders;

  int get itemCount => items.fold(0, (total, item) => total + item.quantity);

  BuyerOrder copyWith({List<BuyerSellerOrderSegment>? sellerOrders}) =>
      BuyerOrder(
        id: id,
        status: status,
        paymentStatus: paymentStatus,
        paymentProvider: paymentProvider,
        subtotal: subtotal,
        shippingTotal: shippingTotal,
        discountTotal: discountTotal,
        total: total,
        createdAt: createdAt,
        shippingAddress: shippingAddress,
        items: items,
        sellerOrders: sellerOrders ?? this.sellerOrders,
      );

  factory BuyerOrder.fromDoc(DocumentSnapshot<Map<String, dynamic>> doc) {
    final data = doc.data() ?? const <String, dynamic>{};
    final items = (data['items'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map>()
        .map(BuyerOrderItem.fromMap)
        .toList();
    final subtotal = numberValue(data['subtotal']);
    final shippingTotal = numberValue(data['shippingTotal']);
    final discountTotal = numberValue(data['discountTotal']);
    final documentTotal = numberValue(data['total']);
    final computedTotal = subtotal + shippingTotal - discountTotal;

    return BuyerOrder(
      id: doc.id,
      status: stringValue(data['status'], 'placed'),
      paymentStatus: stringValue(data['paymentStatus'], 'pending'),
      paymentProvider: stringValue(data['paymentProvider'], ''),
      subtotal: subtotal,
      shippingTotal: shippingTotal,
      discountTotal: discountTotal,
      total: documentTotal > 0
          ? documentTotal
          : computedTotal < 0
          ? 0
          : computedTotal,
      createdAt: dateValue(data['createdAt']),
      shippingAddress: data['shippingAddress'] is Map
          ? parseUserAddress(data['shippingAddress'] as Map)
          : null,
      items: items.isNotEmpty
          ? items
          : [
              BuyerOrderItem(
                listingId: '',
                title: 'Order item',
                sellerName: '',
                variantLabel: '',
                quantity: 1,
                price: documentTotal,
                deliveryLabel: '',
                deliveryFee: 0,
              ),
            ],
    );
  }
}

class BuyerSellerOrderSegment {
  const BuyerSellerOrderSegment({
    required this.id,
    required this.orderId,
    required this.status,
    required this.paymentStatus,
    required this.sellerName,
    required this.trackingNumber,
    required this.returnRequestStatus,
    required this.returnInstructions,
    required this.returnTrackingNumber,
    required this.returnRefundReference,
    required this.items,
  });

  final String id;
  final String orderId;
  final String status;
  final String paymentStatus;
  final String sellerName;
  final String trackingNumber;
  final String returnRequestStatus;
  final String returnInstructions;
  final String returnTrackingNumber;
  final String returnRefundReference;
  final List<BuyerOrderItem> items;

  bool get canRequestReturn {
    final normalizedStatus = status.toLowerCase();
    final normalizedPayment = paymentStatus.toLowerCase();
    return returnRequestStatus.isEmpty &&
        normalizedPayment == 'paid' &&
        (normalizedStatus == 'shipped' || normalizedStatus == 'completed');
  }

  bool get canAddReturnTracking =>
      returnRequestStatus.toLowerCase() == 'approved';

  factory BuyerSellerOrderSegment.fromDoc(
    QueryDocumentSnapshot<Map<String, dynamic>> doc,
  ) {
    final data = doc.data();
    final items = (data['items'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map>()
        .map(BuyerOrderItem.fromMap)
        .toList();
    return BuyerSellerOrderSegment(
      id: doc.id,
      orderId: stringValue(data['orderId'], ''),
      status: stringValue(data['status'], 'placed'),
      paymentStatus: stringValue(data['paymentStatus'], 'pending'),
      sellerName: stringValue(data['sellerName'], 'Seller'),
      trackingNumber: stringValue(data['trackingNumber'], ''),
      returnRequestStatus: stringValue(data['returnRequestStatus'], ''),
      returnInstructions: stringValue(data['returnInstructions'], ''),
      returnTrackingNumber: stringValue(data['returnTrackingNumber'], ''),
      returnRefundReference: stringValue(data['returnRefundReference'], ''),
      items: items,
    );
  }
}

class SellerOrder {
  const SellerOrder({
    required this.id,
    required this.orderId,
    required this.buyerId,
    required this.buyerEmail,
    required this.buyerLabel,
    required this.status,
    required this.paymentStatus,
    required this.dispatchNote,
    required this.trackingNumber,
    required this.returnRequestStatus,
    required this.subtotal,
    required this.shippingTotal,
    required this.discountTotal,
    required this.total,
    required this.createdAt,
    required this.buyerShippingAddress,
    required this.items,
  });

  final String id;
  final String orderId;
  final String buyerId;
  final String buyerEmail;
  final String buyerLabel;
  final String status;
  final String paymentStatus;
  final String dispatchNote;
  final String trackingNumber;
  final String returnRequestStatus;
  final double subtotal;
  final double shippingTotal;
  final double discountTotal;
  final double total;
  final DateTime? createdAt;
  final UserAddress? buyerShippingAddress;
  final List<BuyerOrderItem> items;

  bool get isPaymentPending => paymentStatus.toLowerCase() == 'pending';
  bool get canCancel =>
      (status == 'placed' || status == 'packed') && trackingNumber.isEmpty;
  bool get canFulfill =>
      !isPaymentPending && status != 'cancelled' && status != 'completed';
  int get itemCount => items.fold(0, (total, item) => total + item.quantity);
  String get primaryTitle => items.isEmpty ? 'Order item' : items.first.title;

  factory SellerOrder.fromDoc(QueryDocumentSnapshot<Map<String, dynamic>> doc) {
    final data = doc.data();
    final items = (data['items'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map>()
        .map(BuyerOrderItem.fromMap)
        .toList();
    return SellerOrder(
      id: doc.id,
      orderId: stringValue(data['orderId'], doc.id),
      buyerId: stringValue(data['buyerId'], ''),
      buyerEmail: stringValue(data['buyerEmail'], ''),
      buyerLabel: stringValue(data['buyerLabel'], 'Buyer'),
      status: stringValue(data['status'], 'placed'),
      paymentStatus: stringValue(data['paymentStatus'], 'pending'),
      dispatchNote: stringValue(data['dispatchNote'], ''),
      trackingNumber: stringValue(data['trackingNumber'], ''),
      returnRequestStatus: stringValue(data['returnRequestStatus'], ''),
      subtotal: numberValue(data['subtotal']),
      shippingTotal: numberValue(data['shippingTotal']),
      discountTotal: numberValue(data['discountTotal']),
      total: numberValue(data['total']),
      createdAt: dateValue(data['createdAt']),
      buyerShippingAddress: data['buyerShippingAddress'] is Map
          ? parseOrderAddress(data['buyerShippingAddress'] as Map)
          : null,
      items: items,
    );
  }
}

class SellerReturnRequest {
  const SellerReturnRequest({
    required this.id,
    required this.sellerOrderId,
    required this.orderId,
    required this.buyerLabel,
    required this.reason,
    required this.details,
    required this.status,
    required this.returnInstructions,
    required this.returnTrackingNumber,
    required this.refundReference,
    required this.items,
  });

  final String id;
  final String sellerOrderId;
  final String orderId;
  final String buyerLabel;
  final String reason;
  final String details;
  final String status;
  final String returnInstructions;
  final String returnTrackingNumber;
  final String refundReference;
  final List<BuyerOrderItem> items;

  String get itemTitle => items.isEmpty ? 'Order item' : items.first.title;

  factory SellerReturnRequest.fromMap(Map<String, dynamic> data) {
    final items = (data['items'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map>()
        .map(BuyerOrderItem.fromMap)
        .toList();
    return SellerReturnRequest(
      id: stringValue(data['id'], ''),
      sellerOrderId: stringValue(data['sellerOrderId'], ''),
      orderId: stringValue(data['orderId'], ''),
      buyerLabel: stringValue(data['buyerLabel'], 'Buyer'),
      reason: stringValue(data['reason'], 'Return requested'),
      details: stringValue(data['details'], ''),
      status: stringValue(data['status'], 'requested'),
      returnInstructions: stringValue(data['returnInstructions'], ''),
      returnTrackingNumber: stringValue(data['returnTrackingNumber'], ''),
      refundReference: stringValue(data['refundReference'], ''),
      items: items,
    );
  }
}

UserAddress? parseOrderAddress(Map<dynamic, dynamic> value) {
  final recipientName = stringValue(value['recipientName'], '');
  final street1 = stringValue(value['street1'], '');
  final city = stringValue(value['city'], '');
  final country = stringValue(value['country'], '');
  if ([recipientName, street1, city, country].every((part) => part.isEmpty)) {
    return null;
  }
  return UserAddress(
    id: stringValue(value['id'], 'order-address'),
    label: stringValue(value['label'], 'Shipping address'),
    recipientName: recipientName,
    street1: street1,
    street2: stringValue(value['street2'], ''),
    city: city,
    state: stringValue(value['state'], ''),
    postalCode: stringValue(value['postalCode'], ''),
    country: country,
    phone: stringValue(value['phone'], ''),
  );
}

class BuyerOrderItem {
  const BuyerOrderItem({
    required this.listingId,
    required this.title,
    required this.sellerName,
    required this.variantLabel,
    required this.quantity,
    required this.price,
    required this.deliveryLabel,
    required this.deliveryFee,
  });

  final String listingId;
  final String title;
  final String sellerName;
  final String variantLabel;
  final int quantity;
  final double price;
  final String deliveryLabel;
  final double deliveryFee;

  double get itemTotal => price * quantity;
  double get lineTotal => itemTotal + deliveryFee;

  factory BuyerOrderItem.fromMap(Map<dynamic, dynamic> data) {
    return BuyerOrderItem(
      listingId: stringValue(data['listingId'], ''),
      title: stringValue(data['title'], 'Order item'),
      sellerName: stringValue(data['sellerName'], ''),
      variantLabel: stringValue(data['variantLabel'], ''),
      quantity: intValue(data['quantity']).clamp(1, 999).toInt(),
      price: numberValue(data['price']),
      deliveryLabel: stringValue(data['deliveryLabel'], ''),
      deliveryFee: numberValue(data['deliveryFee']),
    );
  }
}

List<String> stringList(Object? value) {
  if (value is! List) return const <String>[];
  return value
      .whereType<String>()
      .map((item) => item.trim())
      .where((item) => item.isNotEmpty)
      .toList();
}

String stringValue(Object? value, String fallback) {
  if (value is String && value.trim().isNotEmpty) return value.trim();
  return fallback;
}

double numberValue(Object? value) {
  if (value is num && value.isFinite) return value.toDouble();
  return 0;
}

int intValue(Object? value) {
  if (value is num && value.isFinite) return value.floor();
  return 0;
}

DateTime? dateValue(Object? value) {
  if (value is Timestamp) return value.toDate();
  if (value is DateTime) return value;
  if (value is String) return DateTime.tryParse(value);
  return null;
}
