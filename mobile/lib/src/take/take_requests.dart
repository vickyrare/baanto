import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../models/mobile_models.dart';
import '../widgets/common_widgets.dart';

const _weeklyRequestLimit = 10;
const _fairnessWindow = Duration(days: 7);

Future<void> requestFreeItem({
  required User user,
  required Listing listing,
}) async {
  if (listing.sellerId == user.uid) {
    throw StateError('This is your listing.');
  }

  final firestore = FirebaseFirestore.instance;
  final requestRef = firestore
      .collection('takeRequests')
      .doc('${listing.id}_${user.uid}');
  final quotaRef = firestore.collection('takeLimits').doc(user.uid);
  final profile = await firestore.collection('users').doc(user.uid).get();
  final profileData = profile.data() ?? const <String, dynamic>{};
  final name = stringValue(
    profileData['displayName'],
    user.displayName ?? user.email?.split('@').first ?? 'Baanto member',
  );

  await firestore.runTransaction((transaction) async {
    final existingRequest = await transaction.get(requestRef);
    if (existingRequest.exists) {
      throw StateError('You have already requested this item.');
    }
    final quotaSnapshot = await transaction.get(quotaRef);
    final now = DateTime.now();
    var count = 1;
    var newWindow = true;
    var hasValidQuota = false;

    if (quotaSnapshot.exists) {
      final quota = quotaSnapshot.data() ?? const <String, dynamic>{};
      final windowStartedAt = quota['windowStartedAt'];
      final nextEligibleAt = quota['nextEligibleAt'];
      hasValidQuota =
          quota['requestCount'] is int &&
          windowStartedAt is Timestamp &&
          nextEligibleAt is Timestamp;
      if (hasValidQuota && nextEligibleAt.toDate().isAfter(now)) {
        throw StateError('You can request another item after your 7-day wait.');
      }
      if (hasValidQuota &&
          now.difference(windowStartedAt.toDate()) < _fairnessWindow) {
        newWindow = false;
        count = (quota['requestCount'] as int? ?? 0) + 1;
        if (count > _weeklyRequestLimit) {
          throw StateError('You can request up to 10 items in a 7-day period.');
        }
      }
    }

    transaction.set(requestRef, {
      'listingId': listing.id,
      'listingTitle': listing.title,
      'giverId': listing.sellerId,
      'requesterId': user.uid,
      'requesterName': name,
      'status': 'pending',
      'createdAt': FieldValue.serverTimestamp(),
    });
    transaction.set(quotaRef, {
      'requestCount': count,
      'windowStartedAt': newWindow
          ? FieldValue.serverTimestamp()
          : quotaSnapshot.data()!['windowStartedAt'],
      'nextEligibleAt': hasValidQuota
          ? quotaSnapshot.data()!['nextEligibleAt']
          : FieldValue.serverTimestamp(),
      'lastRequestId': requestRef.id,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  });
}

class TakeRequestInbox extends StatelessWidget {
  const TakeRequestInbox({super.key});

  Future<void> _setStatus(
    BuildContext context,
    QueryDocumentSnapshot<Map<String, dynamic>> request,
    String status,
  ) async {
    try {
      final firestore = FirebaseFirestore.instance;
      if (status == 'collected') {
        final requesterId = request.data()['requesterId'] as String;
        await firestore.runTransaction((transaction) async {
          transaction.update(request.reference, {
            'status': 'collected',
            'collectedAt': FieldValue.serverTimestamp(),
          });
          transaction.update(
            firestore
                .collection('listings')
                .doc(request.data()['listingId'] as String),
            {'status': 'given', 'givenAt': FieldValue.serverTimestamp()},
          );
          transaction
              .update(firestore.collection('takeLimits').doc(requesterId), {
                'nextEligibleAt': DateTime.now().add(
                  _fairnessWindow + const Duration(minutes: 1),
                ),
                'lastCollectedRequestId': request.id,
                'updatedAt': FieldValue.serverTimestamp(),
              });
        });
      } else {
        await request.reference.update({
          'status': status,
          '${status}At': FieldValue.serverTimestamp(),
        });
      }
      if (context.mounted) {
        showSnack(
          context,
          status == 'accepted'
              ? 'Request accepted.'
              : status == 'declined'
              ? 'Request declined.'
              : 'Marked as collected. The member now has a 7-day wait.',
        );
      }
    } catch (error) {
      if (context.mounted) showSnack(context, cleanError(error));
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return const SizedBox.shrink();

    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance
          .collection('takeRequests')
          .where('giverId', isEqualTo: user.uid)
          .snapshots(),
      builder: (context, snapshot) {
        if (!snapshot.hasData) return const SizedBox.shrink();
        final requests = snapshot.data!.docs.toList()
          ..sort((a, b) {
            final aTime = a.data()['createdAt'] as Timestamp?;
            final bTime = b.data()['createdAt'] as Timestamp?;
            return (bTime?.millisecondsSinceEpoch ?? 0).compareTo(
              aTime?.millisecondsSinceEpoch ?? 0,
            );
          });
        if (requests.isEmpty) return const SizedBox.shrink();

        return Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Requests for your items',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 8),
                ...requests.map((request) {
                  final data = request.data();
                  final status = data['status'] as String? ?? 'pending';
                  return Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${data['requesterName'] ?? 'Member'} requested ${data['listingTitle'] ?? 'an item'}',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 6),
                        if (status == 'pending')
                          Wrap(
                            spacing: 8,
                            children: [
                              FilledButton(
                                onPressed: () =>
                                    _setStatus(context, request, 'accepted'),
                                child: const Text('Accept'),
                              ),
                              OutlinedButton(
                                onPressed: () =>
                                    _setStatus(context, request, 'declined'),
                                child: const Text('Decline'),
                              ),
                            ],
                          )
                        else if (status == 'accepted')
                          FilledButton.tonal(
                            onPressed: () =>
                                _setStatus(context, request, 'collected'),
                            child: const Text('Mark collected'),
                          )
                        else
                          Text(
                            status == 'collected' ? 'Collected' : 'Declined',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        const Divider(height: 20),
                      ],
                    ),
                  );
                }),
              ],
            ),
          ),
        );
      },
    );
  }
}
