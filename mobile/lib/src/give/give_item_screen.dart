import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../widgets/category_icon_selector.dart';
import '../take/take_requests.dart';
import '../widgets/common_widgets.dart';

class GiveItemScreen extends StatelessWidget {
  const GiveItemScreen({
    required this.isSignedIn,
    required this.onContinue,
    super.key,
  });

  final bool isSignedIn;
  final VoidCallback onContinue;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 32),
      children: [
        Container(
          padding: const EdgeInsets.all(24),
          decoration: BoxDecoration(
            color: scheme.primaryContainer,
            borderRadius: BorderRadius.circular(24),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                Icons.volunteer_activism_outlined,
                color: scheme.onPrimaryContainer,
                size: 36,
              ),
              const SizedBox(height: 18),
              Text(
                'Pass something useful on',
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                  color: scheme.onPrimaryContainer,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Post an item for free and let someone nearby request it. You choose who receives it and when collection happens.',
                style: Theme.of(context).textTheme.bodyLarge?.copyWith(
                  color: scheme.onPrimaryContainer,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 28),
        Text(
          'How Baanto keeps giving simple',
          style: Theme.of(
            context,
          ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 14),
        const _GivingStep(
          icon: Icons.add_a_photo_outlined,
          title: '1. Add clear photos',
          detail: 'Show the condition honestly so people know what to expect.',
        ),
        const _GivingStep(
          icon: Icons.mark_email_unread_outlined,
          title: '2. Review requests',
          detail:
              'Choose one person privately. There is no first-come pressure.',
        ),
        const _GivingStep(
          icon: Icons.location_on_outlined,
          title: '3. Arrange collection safely',
          detail: 'Keep your exact address private until you accept a request.',
        ),
        const SizedBox(height: 24),
        FilledButton.icon(
          onPressed: isSignedIn
              ? () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const FreeItemPostScreen(),
                  ),
                )
              : onContinue,
          icon: Icon(
            isSignedIn ? Icons.add_circle_outline : Icons.person_outline,
          ),
          label: Text(
            isSignedIn ? 'Post a free item' : 'Sign in to post a free item',
          ),
        ),
        const SizedBox(height: 12),
        Text(
          'Baanto never allows sales, deposits, or delivery charges. If someone asks for money, report them.',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
          textAlign: TextAlign.center,
        ),
        if (isSignedIn) ...[
          const SizedBox(height: 20),
          const TakeRequestInbox(),
        ],
      ],
    );
  }
}

class FreeItemPostScreen extends StatefulWidget {
  const FreeItemPostScreen({super.key});

  @override
  State<FreeItemPostScreen> createState() => _FreeItemPostScreenState();
}

class _FreeItemPostScreenState extends State<FreeItemPostScreen> {
  final formKey = GlobalKey<FormState>();
  final title = TextEditingController();
  final description = TextEditingController();
  String category = 'Clothes';
  String condition = 'Good';
  Uint8List? photoBytes;
  String photoContentType = 'image/jpeg';
  bool saving = false;

  @override
  void dispose() {
    title.dispose();
    description.dispose();
    super.dispose();
  }

  Future<void> _pickPhoto() async {
    final picked = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 1600,
      imageQuality: 85,
    );
    if (picked == null) return;
    final bytes = await picked.readAsBytes();
    if (bytes.isEmpty || bytes.length > 8 * 1024 * 1024) {
      if (mounted) showSnack(context, 'Choose an image up to 8 MB.');
      return;
    }
    setState(() {
      photoBytes = bytes;
      photoContentType = picked.mimeType ?? 'image/jpeg';
    });
  }

  Future<void> _post() async {
    if (!formKey.currentState!.validate()) return;
    if (photoBytes == null) {
      showSnack(context, 'Add at least one photo before posting.');
      return;
    }
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    setState(() => saving = true);
    try {
      final profile = await FirebaseFirestore.instance
          .collection('users')
          .doc(user.uid)
          .get();
      final data = profile.data() ?? const <String, dynamic>{};
      final name = (data['displayName'] as String?)?.trim().isNotEmpty == true
          ? (data['displayName'] as String).trim()
          : (user.displayName?.trim().isNotEmpty == true
                ? user.displayName!.trim()
                : 'Baanto member');
      final listings = FirebaseFirestore.instance.collection('listings');
      final listingRef = listings.doc();
      final extension = photoContentType.contains('png') ? 'png' : 'jpg';
      final imageRef = FirebaseStorage.instance.ref(
        'listing-images/${user.uid}/${listingRef.id}-1.$extension',
      );
      await imageRef.putData(
        photoBytes!,
        SettableMetadata(contentType: photoContentType),
      );
      final imageUrl = await imageRef.getDownloadURL();
      await listingRef.set({
        'title': title.text.trim(),
        'description': description.text.trim(),
        'category': category,
        'condition': condition,
        'price': 0,
        'quantity': 1,
        'sellerId': user.uid,
        'sellerName': name,
        'sellerHandle': '',
        'location': (data['location'] as String?) ?? '',
        'shipping': 'Collection arranged privately',
        'postageCost': 0,
        'status': 'active',
        'moderationState': 'clear',
        'moderationNote': '',
        'moderationAppealNote': '',
        'sellerRating': 0,
        'itemSpecifics': <String>[],
        'colors': <String>['#0f766e', '#99f6e4'],
        'primaryImageUrl': imageUrl,
        'imageUrls': <String>[imageUrl],
        'createdAt': FieldValue.serverTimestamp(),
      });
      if (mounted) Navigator.of(context).pop();
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Post a free item')),
    body: Form(
      key: formKey,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          TextFormField(
            controller: title,
            decoration: const InputDecoration(
              labelText: 'What are you giving?',
              border: OutlineInputBorder(),
            ),
            validator: (value) => value == null || value.trim().isEmpty
                ? 'Enter an item title'
                : null,
          ),
          const SizedBox(height: 14),
          Text(
            'Photo',
            style: Theme.of(
              context,
            ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: saving ? null : _pickPhoto,
            icon: const Icon(Icons.add_a_photo_outlined),
            label: Text(
              photoBytes == null ? 'Add a photo (required)' : 'Change photo',
            ),
          ),
          if (photoBytes != null) ...[
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Image.memory(
                photoBytes!,
                height: 180,
                width: double.infinity,
                fit: BoxFit.cover,
              ),
            ),
          ],
          const SizedBox(height: 14),
          Text(
            'Category',
            style: Theme.of(
              context,
            ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 10),
          CategoryIconSelector(
            categories: baantoGivingCategories,
            selectedCategory: category,
            onSelected: (value) => setState(() => category = value),
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            // ignore: deprecated_member_use
            value: condition,
            decoration: const InputDecoration(
              labelText: 'Condition',
              border: OutlineInputBorder(),
            ),
            items: const ['New', 'Like New', 'Good', 'Used']
                .map(
                  (value) => DropdownMenuItem(value: value, child: Text(value)),
                )
                .toList(),
            onChanged: (value) =>
                setState(() => condition = value ?? condition),
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: description,
            minLines: 3,
            maxLines: 5,
            decoration: const InputDecoration(
              labelText: 'Description',
              border: OutlineInputBorder(),
            ),
            validator: (value) => value == null || value.trim().isEmpty
                ? 'Describe the item'
                : null,
          ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: saving ? null : _post,
            child: Text(saving ? 'Posting...' : 'Post for free'),
          ),
        ],
      ),
    ),
  );
}

class _GivingStep extends StatelessWidget {
  const _GivingStep({
    required this.icon,
    required this.title,
    required this.detail,
  });

  final IconData icon;
  final String title;
  final String detail;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CircleAvatar(
            backgroundColor: scheme.secondaryContainer,
            foregroundColor: scheme.onSecondaryContainer,
            child: Icon(icon),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 3),
                Text(detail),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
