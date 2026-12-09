import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';

import '../models/mobile_models.dart';

String profileDisplayName(User user, Map<String, dynamic> profile) {
  return stringValue(
    profile['displayName'],
    user.displayName ?? user.email?.split('@').first ?? 'Buyer',
  );
}

String profilePhotoUrl(User user, Map<String, dynamic> profile) {
  return stringValue(profile['photoURL'], user.photoURL ?? '');
}

String profileEmail(User user, Map<String, dynamic> profile) {
  return stringValue(profile['email'], user.email ?? '');
}

Future<Map<String, dynamic>> userProfileData(User user) async {
  final snapshot = await FirebaseFirestore.instance
      .collection('users')
      .doc(user.uid)
      .get();
  return snapshot.data() ?? <String, dynamic>{};
}

Map<String, dynamic> senderPayload(User user, Map<String, dynamic> profile) => {
  'id': user.uid,
  'name': profileDisplayName(user, profile),
  'photoURL': profilePhotoUrl(user, profile),
};

String conversationIdForListing(Listing listing, User user) {
  return '${listing.id}__${user.uid}';
}

Map<String, dynamic> conversationPayloadForListing(
  Listing listing,
  User user,
  Map<String, dynamic> profile,
) => {
  'id': conversationIdForListing(listing, user),
  'listingId': listing.id,
  'listingSlug': listing.slug,
  'listingTitle': listing.title,
  'listingImageUrl': listing.primaryThumbnailImageUrl,
  'buyerId': user.uid,
  'buyerEmail': profileEmail(user, profile),
  'buyerName': profileDisplayName(user, profile),
  'buyerPhotoURL': profilePhotoUrl(user, profile),
  'sellerId': listing.sellerId,
  'sellerEmail': listing.sellerEmail,
  'sellerName': listing.sellerName,
  'sellerPhotoURL': listing.sellerPhotoURL,
};

Map<String, dynamic> conversationPayloadForSellerOrder(
  SellerOrder order,
  User seller,
  Map<String, dynamic> sellerProfile,
) {
  final item = order.items.isEmpty ? null : order.items.first;
  final listingId = item?.listingId ?? '';
  return {
    'id': '${listingId.isEmpty ? order.id : listingId}__${order.buyerId}',
    'sellerOrderId': order.id,
    'listingId': listingId,
    'listingSlug': '',
    'listingTitle': item?.title ?? order.primaryTitle,
    'listingImageUrl': '',
    'buyerId': order.buyerId,
    'buyerEmail': order.buyerEmail,
    'buyerName': order.buyerLabel,
    'buyerPhotoURL': '',
    'sellerId': seller.uid,
    'sellerEmail': profileEmail(seller, sellerProfile),
    'sellerName': profileDisplayName(seller, sellerProfile),
    'sellerPhotoURL': profilePhotoUrl(seller, sellerProfile),
  };
}
