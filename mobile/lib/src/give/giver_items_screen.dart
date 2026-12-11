import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/material.dart';

import 'give_item_screen.dart';
import '../models/mobile_models.dart';
import '../widgets/common_widgets.dart';

class GiverItemsScreen extends StatelessWidget {
  const GiverItemsScreen({super.key});

  Future<void> _deleteItem(
    BuildContext context,
    QueryDocumentSnapshot<Map<String, dynamic>> document,
  ) async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Delete this item?'),
        content: const Text(
          'This removes the item and its photos. Pending requests will be declined. This cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton.tonal(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;

    try {
      final firestore = FirebaseFirestore.instance;
      final requests = await firestore
          .collection('takeRequests')
          .where('giverId', isEqualTo: user.uid)
          .get();
      final pending = requests.docs.where(
        (request) =>
            request.data()['listingId'] == document.id &&
            request.data()['status'] == 'pending',
      );
      final batch = firestore.batch();
      for (final request in pending) {
        batch.update(request.reference, {
          'status': 'declined',
          'declinedAt': FieldValue.serverTimestamp(),
        });
      }
      batch.delete(document.reference);
      await batch.commit();
      await _deleteListingPhotos(document.data());
      if (context.mounted) showSnack(context, 'Item deleted.');
    } catch (error) {
      if (context.mounted) showSnack(context, cleanError(error));
    }
  }

  Future<void> _deleteListingPhotos(Map<String, dynamic> data) async {
    final urls = <String>{
      ..._imageUrls(data['imageUrls']),
      ..._imageUrls(data['mediumImageUrls']),
      ..._imageUrls(data['thumbnailImageUrls']),
      if (data['primaryImageUrl'] is String) data['primaryImageUrl'] as String,
    }..removeWhere((url) => url.trim().isEmpty);
    await Future.wait(
      urls.map((url) async {
        try {
          await FirebaseStorage.instance.refFromURL(url).delete();
        } catch (_) {
          // The listing is already removed; an unavailable image can be ignored.
        }
      }),
    );
  }

  List<String> _imageUrls(Object? value) => value is List
      ? value.whereType<String>().toList(growable: false)
      : const <String>[];

  @override
  Widget build(BuildContext context) {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return const SizedBox.shrink();

    return Scaffold(
      appBar: AppBar(title: const Text('Your items')),
      body: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: FirebaseFirestore.instance
            .collection('listings')
            .where('sellerId', isEqualTo: user.uid)
            .snapshots(),
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const EmptyState(
              icon: Icons.cloud_off_outlined,
              title: 'Items could not load',
              message: 'Check your connection and try again.',
            );
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final items = snapshot.data!.docs.toList()
            ..sort((left, right) => right.id.compareTo(left.id));
          final available = items
              .where((item) => Listing.fromDoc(item).status == 'active')
              .toList();
          final given = items
              .where((item) => Listing.fromDoc(item).status == 'given')
              .toList();
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              _GiverItemSection(
                title: 'Giving now',
                emptyMessage:
                    'Items you post will appear here while available.',
                items: available,
                onDelete: _deleteItem,
              ),
              const SizedBox(height: 24),
              _GiverItemSection(
                title: 'Already given',
                emptyMessage: 'Items marked collected will appear here.',
                items: given,
                given: true,
                onDelete: _deleteItem,
              ),
            ],
          );
        },
      ),
    );
  }
}

class _GiverItemSection extends StatelessWidget {
  const _GiverItemSection({
    required this.title,
    required this.emptyMessage,
    required this.items,
    required this.onDelete,
    this.given = false,
  });

  final String title;
  final String emptyMessage;
  final List<QueryDocumentSnapshot<Map<String, dynamic>>> items;
  final Future<void> Function(
    BuildContext context,
    QueryDocumentSnapshot<Map<String, dynamic>> document,
  )
  onDelete;
  final bool given;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: Theme.of(
            context,
          ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 10),
        if (items.isEmpty)
          Text(emptyMessage)
        else
          ...items.map((document) {
            final item = Listing.fromDoc(document);
            return Card(
              child: ListTile(
                contentPadding: const EdgeInsets.all(10),
                leading: ListingImage(
                  url: item.primaryThumbnailImageUrl,
                  size: 64,
                  radius: 10,
                ),
                title: Text(item.title),
                subtitle: Text('${item.category} · ${item.condition}'),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (given)
                      Icon(
                        Icons.volunteer_activism,
                        color: Theme.of(context).colorScheme.primary,
                      )
                    else
                      const Icon(Icons.edit_outlined),
                    IconButton(
                      tooltip: 'Delete item',
                      onPressed: () => onDelete(context, document),
                      icon: const Icon(Icons.delete_outline),
                    ),
                  ],
                ),
                onTap: given
                    ? null
                    : () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => EditFreeItemScreen(
                            listing: item,
                            data: document.data(),
                          ),
                        ),
                      ),
              ),
            );
          }),
      ],
    );
  }
}
