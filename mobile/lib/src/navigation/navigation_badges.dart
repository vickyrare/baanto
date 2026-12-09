import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../models/mobile_models.dart';

class MessagesNavigationIcon extends StatelessWidget {
  const MessagesNavigationIcon({this.selected = false, super.key});

  final bool selected;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, userSnapshot) {
        final user = userSnapshot.data;
        final icon = Icon(
          selected ? Icons.chat_bubble : Icons.chat_bubble_outline,
        );
        if (user == null) return icon;

        return StreamBuilder<List<ConversationSummary>>(
          stream: conversationSummariesForUser(user),
          builder: (context, snapshot) {
            final unreadCount =
                snapshot.data
                    ?.where(
                      (conversation) =>
                          conversation.isUnread &&
                          conversation.lastMessageSenderId != user.uid,
                    )
                    .length ??
                0;
            if (unreadCount <= 0) return icon;
            return Badge(
              label: Text(unreadCount > 99 ? '99+' : '$unreadCount'),
              child: icon,
            );
          },
        );
      },
    );
  }
}

class OrdersNavigationIcon extends StatelessWidget {
  const OrdersNavigationIcon({this.selected = false, super.key});

  final bool selected;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, userSnapshot) {
        final user = userSnapshot.data;
        final icon = Icon(
          selected ? Icons.receipt_long : Icons.receipt_long_outlined,
        );
        if (user == null) return icon;

        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance
              .collection('sellerOrders')
              .where('buyerId', isEqualTo: user.uid)
              .snapshots(),
          builder: (context, snapshot) {
            final attentionCount =
                snapshot.data?.docs.where((doc) {
                  final data = doc.data();
                  final paymentStatus = stringValue(data['paymentStatus'], '');
                  final returnStatus = stringValue(
                    data['returnRequestStatus'],
                    '',
                  );
                  return paymentStatus == 'pending' ||
                      returnStatus == 'approved';
                }).length ??
                0;
            if (attentionCount <= 0) return icon;
            return Badge(
              label: Text(attentionCount > 99 ? '99+' : '$attentionCount'),
              child: icon,
            );
          },
        );
      },
    );
  }
}

class SellerNavigationIcon extends StatelessWidget {
  const SellerNavigationIcon({this.selected = false, super.key});

  final bool selected;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, userSnapshot) {
        final user = userSnapshot.data;
        final icon = Icon(
          selected ? Icons.storefront : Icons.storefront_outlined,
        );
        if (user == null) return icon;

        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance
              .collection('sellerOrders')
              .where('sellerId', isEqualTo: user.uid)
              .snapshots(),
          builder: (context, snapshot) {
            final attentionCount =
                snapshot.data?.docs.where((doc) {
                  final data = doc.data();
                  final paymentStatus = stringValue(data['paymentStatus'], '');
                  final returnStatus = stringValue(
                    data['returnRequestStatus'],
                    '',
                  );
                  final status = stringValue(data['status'], '');
                  return paymentStatus == 'pending' ||
                      returnStatus == 'requested' ||
                      returnStatus == 'in_transit' ||
                      (paymentStatus == 'paid' &&
                          (status == 'placed' || status == 'packed'));
                }).length ??
                0;
            if (attentionCount <= 0) return icon;
            return Badge(
              label: Text(attentionCount > 99 ? '99+' : '$attentionCount'),
              child: icon,
            );
          },
        );
      },
    );
  }
}

class SavedNavigationIcon extends StatelessWidget {
  const SavedNavigationIcon({this.selected = false, super.key});

  final bool selected;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, userSnapshot) {
        final user = userSnapshot.data;
        if (user == null) {
          return Icon(selected ? Icons.favorite : Icons.favorite_border);
        }

        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance
              .collection('savedListings')
              .where('userId', isEqualTo: user.uid)
              .snapshots(),
          builder: (context, savedSnapshot) {
            final count = savedSnapshot.data?.docs.length ?? 0;
            final icon = Icon(
              selected ? Icons.favorite : Icons.favorite_border,
            );
            if (count <= 0) return icon;
            return Badge(
              label: Text(count > 99 ? '99+' : '$count'),
              child: icon,
            );
          },
        );
      },
    );
  }
}

class CartNavigationIcon extends StatelessWidget {
  const CartNavigationIcon({this.selected = false, super.key});

  final bool selected;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, userSnapshot) {
        final user = userSnapshot.data;
        if (user == null) {
          return Icon(
            selected ? Icons.shopping_cart : Icons.shopping_cart_outlined,
          );
        }

        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance
              .collection('cartItems')
              .where('userId', isEqualTo: user.uid)
              .snapshots(),
          builder: (context, cartSnapshot) {
            final count =
                cartSnapshot.data?.docs.fold<int>(
                  0,
                  (total, doc) =>
                      total +
                      intValue(doc.data()['quantity']).clamp(1, 99).toInt(),
                ) ??
                0;
            final icon = Icon(
              selected ? Icons.shopping_cart : Icons.shopping_cart_outlined,
            );
            if (count <= 0) return icon;
            return Badge(
              label: Text(count > 99 ? '99+' : '$count'),
              child: icon,
            );
          },
        );
      },
    );
  }
}
