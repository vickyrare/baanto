import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import 'give_item_screen.dart';
import '../models/mobile_models.dart';
import '../widgets/common_widgets.dart';

class GiverItemsScreen extends StatelessWidget {
  const GiverItemsScreen({super.key});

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
              ),
              const SizedBox(height: 24),
              _GiverItemSection(
                title: 'Already given',
                emptyMessage: 'Items marked collected will appear here.',
                items: given,
                given: true,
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
    this.given = false,
  });

  final String title;
  final String emptyMessage;
  final List<QueryDocumentSnapshot<Map<String, dynamic>>> items;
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
                trailing: given
                    ? Icon(
                        Icons.volunteer_activism,
                        color: Theme.of(context).colorScheme.primary,
                      )
                    : const Icon(Icons.edit_outlined),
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
