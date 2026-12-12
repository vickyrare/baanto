import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../take/take_requests.dart';
import '../models/mobile_models.dart';
import '../utils/mobile_image_variants.dart';
import '../widgets/address_autocomplete_field.dart';
import '../widgets/category_icon_selector.dart';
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
  static const maxPhotos = 5;
  final formKey = GlobalKey<FormState>();
  final title = TextEditingController();
  final description = TextEditingController();
  final location = TextEditingController();
  String category = 'Clothes';
  String condition = 'Good';
  final photos = <_PostPhoto>[];
  AddressLocation? selectedLocation;
  bool saving = false;

  @override
  void dispose() {
    title.dispose();
    description.dispose();
    location.dispose();
    super.dispose();
  }

  Future<void> _pickPhotos() async {
    final remaining = maxPhotos - photos.length;
    if (remaining <= 0) {
      showSnack(context, 'You can add up to $maxPhotos photos.');
      return;
    }
    final picked = await ImagePicker().pickMultiImage(
      maxWidth: 2200,
      imageQuality: 92,
    );
    if (picked.isEmpty) return;
    final selected = <_PostPhoto>[];
    for (final image in picked.take(remaining)) {
      final bytes = await image.readAsBytes();
      if (bytes.isNotEmpty && bytes.length <= 8 * 1024 * 1024) {
        selected.add(
          _PostPhoto(bytes: bytes, contentType: image.mimeType ?? 'image/jpeg'),
        );
      }
    }
    if (selected.isEmpty) {
      if (mounted) showSnack(context, 'Choose image files up to 8 MB.');
      return;
    }
    setState(() => photos.addAll(selected));
  }

  Future<List<List<String>>> _uploadPhotos(
    User user,
    String listingId,
    List<Reference> uploadedRefs,
    List<UploadTask> uploadTasks,
  ) async {
    final full = <String>[];
    final medium = <String>[];
    final thumbnail = <String>[];
    for (var index = 0; index < photos.length; index += 1) {
      final photo = photos[index];
      final large = await resizedAndRotatedMobileImageVariant(
        photo.bytes,
        photo.contentType,
        maxDimension: 1600,
        quarterTurns: photo.quarterTurns,
      );
      final mediumVariant = await resizedAndRotatedMobileImageVariant(
        photo.bytes,
        photo.contentType,
        maxDimension: 820,
        quarterTurns: photo.quarterTurns,
      );
      final thumbnailVariant = await resizedAndRotatedMobileImageVariant(
        photo.bytes,
        photo.contentType,
        maxDimension: 260,
        quarterTurns: photo.quarterTurns,
      );
      final basePath = 'listing-images/${user.uid}/$listingId-${index + 1}';
      final largeRef = FirebaseStorage.instance.ref('$basePath-large.png');
      final mediumRef = FirebaseStorage.instance.ref('$basePath-medium.png');
      final thumbnailRef = FirebaseStorage.instance.ref(
        '$basePath-thumbnail.png',
      );
      uploadedRefs.addAll([largeRef, mediumRef, thumbnailRef]);
      final tasks = [
        largeRef.putData(
          large.bytes,
          SettableMetadata(contentType: large.contentType),
        ),
        mediumRef.putData(
          mediumVariant.bytes,
          SettableMetadata(contentType: mediumVariant.contentType),
        ),
        thumbnailRef.putData(
          thumbnailVariant.bytes,
          SettableMetadata(contentType: thumbnailVariant.contentType),
        ),
      ];
      uploadTasks.addAll(tasks);
      await Future.wait(tasks);
      full.add(await largeRef.getDownloadURL());
      medium.add(await mediumRef.getDownloadURL());
      thumbnail.add(await thumbnailRef.getDownloadURL());
    }
    return [full, medium, thumbnail];
  }

  Future<void> _post() async {
    if (!formKey.currentState!.validate()) return;
    if (photos.isEmpty) {
      showSnack(context, 'Add at least one photo before posting.');
      return;
    }
    if (selectedLocation == null ||
        location.text.trim().isEmpty ||
        location.text.trim() != selectedLocation!.address) {
      showSnack(context, 'Search and select a collection area.');
      return;
    }
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    await user.reload();
    final refreshedUser = FirebaseAuth.instance.currentUser;
    if (refreshedUser == null || !refreshedUser.emailVerified) {
      if (mounted) {
        showSnack(
          context,
          'Verify your email in Profile before posting an item.',
        );
      }
      return;
    }
    // Storage Rules evaluate the Firebase ID token, which can still carry the
    // pre-verification email_verified claim after reload().
    await refreshedUser.getIdToken(true);
    setState(() => saving = true);
    final uploadedRefs = <Reference>[];
    final uploadTasks = <UploadTask>[];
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
      final uploaded = await _uploadPhotos(
        refreshedUser,
        listingRef.id,
        uploadedRefs,
        uploadTasks,
      ).timeout(const Duration(minutes: 1));
      final imageUrls = uploaded[0];
      final mediumImageUrls = uploaded[1];
      final thumbnailImageUrls = uploaded[2];
      await listingRef.set({
        'title': title.text.trim(),
        'description': description.text.trim(),
        'category': category,
        'condition': condition,
        'price': 0,
        'quantity': 1,
        'sellerId': refreshedUser.uid,
        'sellerName': name,
        'sellerHandle': '',
        'location': location.text.trim(),
        'locationLatitude': selectedLocation!.latitude,
        'locationLongitude': selectedLocation!.longitude,
        'shipping': 'Collection arranged privately',
        'postageCost': 0,
        'status': 'active',
        'moderationState': 'clear',
        'moderationNote': '',
        'moderationAppealNote': '',
        'sellerRating': 0,
        'itemSpecifics': <String>[],
        'colors': <String>['#0f766e', '#99f6e4'],
        'primaryImageUrl': imageUrls.first,
        'imageUrls': imageUrls,
        'mediumImageUrls': mediumImageUrls,
        'thumbnailImageUrls': thumbnailImageUrls,
        'createdAt': FieldValue.serverTimestamp(),
      });
      if (mounted) Navigator.of(context).pop();
    } catch (error, stackTrace) {
      debugPrint('Could not post free item: $error\n$stackTrace');
      await Future.wait(
        uploadTasks.map((task) async {
          try {
            await task.cancel().timeout(const Duration(seconds: 5));
          } catch (_) {
            // A completed transfer cannot be cancelled.
          }
        }),
      );
      await Future.wait(
        uploadedRefs.map((ref) async {
          try {
            await ref.delete().timeout(const Duration(seconds: 5));
          } catch (_) {
            // The file may not exist, or cleanup may be denied.
          }
        }),
      );
      if (mounted) showSnack(context, cleanError(error));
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
            'Photos',
            style: Theme.of(
              context,
            ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          Text(
            'Add 1 to $maxPhotos photos. Rotate each preview before posting.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: saving || photos.length >= maxPhotos
                ? null
                : _pickPhotos,
            icon: const Icon(Icons.add_a_photo_outlined),
            label: Text(
              photos.isEmpty ? 'Add photos (required)' : 'Add more photos',
            ),
          ),
          if (photos.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: photos.asMap().entries.map((entry) {
                final index = entry.key;
                final photo = entry.value;
                return SizedBox(
                  width: 112,
                  child: Column(
                    children: [
                      ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: SizedBox(
                          width: 112,
                          height: 112,
                          child: RotatedBox(
                            quarterTurns: photo.quarterTurns,
                            child: Image.memory(photo.bytes, fit: BoxFit.cover),
                          ),
                        ),
                      ),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          IconButton(
                            tooltip: 'Rotate photo',
                            onPressed: saving
                                ? null
                                : () => setState(
                                    () => photo.quarterTurns =
                                        (photo.quarterTurns + 1) % 4,
                                  ),
                            icon: const Icon(Icons.rotate_right_outlined),
                          ),
                          IconButton(
                            tooltip: 'Remove photo',
                            onPressed: saving
                                ? null
                                : () => setState(() => photos.removeAt(index)),
                            icon: const Icon(Icons.close_outlined),
                          ),
                        ],
                      ),
                    ],
                  ),
                );
              }).toList(),
            ),
          ],
          const SizedBox(height: 14),
          Text(
            'Collection area',
            style: Theme.of(
              context,
            ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          AddressAutocompleteField(
            controller: location,
            onSelected: (value) => setState(() => selectedLocation = value),
          ),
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

class EditFreeItemScreen extends StatefulWidget {
  const EditFreeItemScreen({
    required this.listing,
    required this.data,
    super.key,
  });

  final Listing listing;
  final Map<String, dynamic> data;

  @override
  State<EditFreeItemScreen> createState() => _EditFreeItemScreenState();
}

class _EditFreeItemScreenState extends State<EditFreeItemScreen> {
  final formKey = GlobalKey<FormState>();
  late final TextEditingController title;
  late final TextEditingController description;
  late final TextEditingController location;
  late String category;
  late String condition;
  AddressLocation? selectedLocation;
  var saving = false;

  @override
  void initState() {
    super.initState();
    title = TextEditingController(text: widget.listing.title);
    description = TextEditingController(text: widget.listing.description);
    location = TextEditingController(text: widget.listing.location);
    category =
        baantoGivingCategories.any(
          (item) => item.name == widget.listing.category,
        )
        ? widget.listing.category
        : 'Clothes';
    condition =
        const [
          'New',
          'Like New',
          'Good',
          'Used',
        ].contains(widget.listing.condition)
        ? widget.listing.condition
        : 'Good';
    final latitude = (widget.data['locationLatitude'] as num?)?.toDouble();
    final longitude = (widget.data['locationLongitude'] as num?)?.toDouble();
    if (latitude != null && longitude != null && location.text.isNotEmpty) {
      selectedLocation = AddressLocation(
        address: location.text,
        latitude: latitude,
        longitude: longitude,
      );
    }
  }

  @override
  void dispose() {
    title.dispose();
    description.dispose();
    location.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!formKey.currentState!.validate()) return;
    if (selectedLocation == null ||
        location.text.trim() != selectedLocation!.address) {
      showSnack(context, 'Search and select a collection area.');
      return;
    }
    setState(() => saving = true);
    try {
      await FirebaseFirestore.instance
          .collection('listings')
          .doc(widget.listing.id)
          .update({
            'title': title.text.trim(),
            'description': description.text.trim(),
            'category': category,
            'condition': condition,
            'location': selectedLocation!.address,
            'locationLatitude': selectedLocation!.latitude,
            'locationLongitude': selectedLocation!.longitude,
            'updatedAt': FieldValue.serverTimestamp(),
          });
      if (mounted) {
        showSnack(context, 'Item updated.');
        Navigator.of(context).pop();
      }
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Edit item')),
    body: Form(
      key: formKey,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          ListingImage(url: widget.listing.primaryImageUrl, height: 220),
          const SizedBox(height: 10),
          Text(
            'Photos cannot be changed after posting.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 18),
          TextFormField(
            controller: title,
            decoration: const InputDecoration(
              labelText: 'What are you giving?',
            ),
            validator: (value) => value == null || value.trim().isEmpty
                ? 'Enter an item title'
                : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: description,
            minLines: 3,
            maxLines: 5,
            decoration: const InputDecoration(labelText: 'Description'),
            validator: (value) => value == null || value.trim().isEmpty
                ? 'Describe the item'
                : null,
          ),
          const SizedBox(height: 14),
          Text(
            'Collection area',
            style: Theme.of(
              context,
            ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          AddressAutocompleteField(
            controller: location,
            onSelected: (value) => setState(() => selectedLocation = value),
          ),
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
            decoration: const InputDecoration(labelText: 'Condition'),
            items: const ['New', 'Like New', 'Good', 'Used']
                .map(
                  (value) => DropdownMenuItem(value: value, child: Text(value)),
                )
                .toList(),
            onChanged: saving
                ? null
                : (value) => setState(() => condition = value ?? condition),
          ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: saving ? null : _save,
            child: Text(saving ? 'Saving...' : 'Save changes'),
          ),
        ],
      ),
    ),
  );
}

class _PostPhoto {
  _PostPhoto({required this.bytes, required this.contentType});

  final Uint8List bytes;
  final String contentType;
  int quarterTurns = 0;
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
