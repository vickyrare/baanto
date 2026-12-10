import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../api/ecommerce_api_client.dart';
import '../auth/profile_helpers.dart';
import '../models/mobile_models.dart';
import '../messages/message_service.dart';
import '../take/take_requests.dart';
import '../widgets/common_widgets.dart';

Future<void> _requireUserAction(
  BuildContext context,
  Future<void> Function(User user) action,
) async {
  final user = FirebaseAuth.instance.currentUser;
  if (user == null) {
    showSnack(context, 'Sign in from Profile first.');
    return;
  }
  try {
    await action(user);
  } catch (error) {
    if (context.mounted) showSnack(context, cleanError(error));
  }
}

class ContactSellerDialog extends StatefulWidget {
  const ContactSellerDialog({required this.listing, super.key});

  final Listing listing;

  @override
  State<ContactSellerDialog> createState() => _ContactSellerDialogState();
}

class _ContactSellerDialogState extends State<ContactSellerDialog> {
  final controller = TextEditingController();
  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Contact user'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(widget.listing.title),
          const SizedBox(height: 12),
          TextField(
            controller: controller,
            autofocus: true,
            minLines: 3,
            maxLines: 5,
            textInputAction: TextInputAction.newline,
            decoration: const InputDecoration(
              labelText: 'Message',
              hintText: 'Ask about this item',
              border: OutlineInputBorder(),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton.icon(
          onPressed: () => Navigator.of(context).pop(controller.text),
          icon: const Icon(Icons.send_outlined),
          label: const Text('Send'),
        ),
      ],
    );
  }
}

class ListingDetailScreen extends StatefulWidget {
  const ListingDetailScreen({
    required this.listing,
    required this.api,
    this.onBack,
    super.key,
  });

  final Listing listing;
  final EcommerceApiClient api;
  final VoidCallback? onBack;

  @override
  State<ListingDetailScreen> createState() => _ListingDetailScreenState();
}

class _ListingDetailScreenState extends State<ListingDetailScreen> {
  late String selectedVariantId;
  bool sendingMessage = false;

  Listing get listing => widget.listing;
  SelectedVariant get currentSelection =>
      selectedVariant(listing, selectedVariantId);

  @override
  void initState() {
    super.initState();
    selectedVariantId = firstAvailableVariant(listing)?.id ?? '';
  }

  Future<void> _toggleSaved(BuildContext context, String savedDocId) async {
    await _requireUserAction(context, (user) async {
      final isSaved = savedDocId.isNotEmpty;
      if (isSaved) {
        await FirebaseFirestore.instance
            .collection('savedListings')
            .doc(savedDocId)
            .delete();
      } else {
        final savedRef = FirebaseFirestore.instance
            .collection('savedListings')
            .doc('${user.uid}_${listing.id}');
        await savedRef.set({
          'userId': user.uid,
          'listingId': listing.id,
          'createdAt': FieldValue.serverTimestamp(),
        });
      }
      if (context.mounted) {
        showSnack(
          context,
          isSaved ? 'Removed from saved items.' : 'Saved to your items.',
        );
      }
    });
  }

  Future<void> _contactSeller(BuildContext context) async {
    await _requireUserAction(context, (user) async {
      if (listing.sellerId == user.uid) {
        showSnack(context, 'This is your listing.');
        return;
      }
      final request = await FirebaseFirestore.instance
          .collection('takeRequests')
          .doc('${listing.id}_${user.uid}')
          .get();
      if (!context.mounted) return;
      if (request.data()?['status'] != 'accepted') {
        showSnack(
          context,
          'Messaging unlocks after the giver accepts your request.',
        );
        return;
      }
      final message = await showDialog<String>(
        context: context,
        builder: (context) => ContactSellerDialog(listing: listing),
      );
      if (message == null || message.trim().isEmpty) return;
      setState(() => sendingMessage = true);
      try {
        final profile = await userProfileData(user);
        await sendConversationMessage(
          user: user,
          conversation: conversationPayloadForListing(listing, user, profile),
          sender: senderPayload(user, profile),
          body: message.trim(),
        );
        if (context.mounted) showSnack(context, 'Message sent.');
      } catch (error) {
        if (context.mounted) showSnack(context, cleanError(error));
      } finally {
        if (mounted) setState(() => sendingMessage = false);
      }
    });
  }

  Future<void> _requestItem(BuildContext context) async {
    if (listing.sellerId == FirebaseAuth.instance.currentUser?.uid) {
      showSnack(context, 'This is your listing.');
      return;
    }
    final selection = currentSelection;
    if (selection.quantity <= 0) {
      showSnack(context, 'This option is out of stock.');
      return;
    }
    await _requireUserAction(context, (user) async {
      await requestFreeItem(user: user, listing: listing);
      if (context.mounted) showSnack(context, 'Request sent to the giver.');
    });
  }

  @override
  Widget build(BuildContext context) {
    final selection = currentSelection;
    final scheme = Theme.of(context).colorScheme;
    final isOwnListing =
        listing.sellerId.isNotEmpty &&
        listing.sellerId == FirebaseAuth.instance.currentUser?.uid;
    final availabilityLabel = selection.quantity > 0
        ? '${selection.quantity} available'
        : 'Out of stock';

    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: EdgeInsets.zero,
            children: [
              Stack(
                children: [
                  ListingImageGallery(
                    imageUrls: detailImageUrls(listing, selection.imageUrl),
                  ),
                  if (widget.onBack != null)
                    Positioned(
                      left: 12,
                      top: 12,
                      child: IconButton.filled(
                        style: IconButton.styleFrom(
                          backgroundColor: Colors.black.withValues(alpha: 0.62),
                          foregroundColor: Colors.white,
                        ),
                        tooltip: 'Back to browse',
                        onPressed: widget.onBack,
                        icon: const Icon(Icons.arrow_back),
                      ),
                    ),
                ],
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 18, 16, 28),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [_DetailTag(label: listing.condition)],
                    ),
                    const SizedBox(height: 12),
                    Text(
                      listing.title,
                      style: Theme.of(context).textTheme.headlineSmall
                          ?.copyWith(fontWeight: FontWeight.w900, height: 1.08),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      listing.location.isEmpty
                          ? listing.category
                          : '${listing.category} · ${listing.location}',
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 18),
                    Text(
                      'Free',
                      style: Theme.of(context).textTheme.headlineMedium
                          ?.copyWith(fontWeight: FontWeight.w900),
                    ),
                    const SizedBox(height: 5),
                    Text(
                      availabilityLabel,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: selection.quantity > 0
                            ? const Color(0xFF0F766E)
                            : scheme.error,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (listing.variants.isNotEmpty) ...[
                      const SizedBox(height: 20),
                      VariantSelector(
                        variants: listing.variants,
                        selectedVariantId: selectedVariantId,
                        onChanged: (value) =>
                            setState(() => selectedVariantId = value ?? ''),
                      ),
                    ],
                    SellerCoupons(sellerId: listing.sellerId),
                    const SizedBox(height: 24),
                    const Divider(),
                    const SizedBox(height: 20),
                    Text(
                      'User',
                      style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 12),
                    if (isOwnListing || listing.sellerId.isEmpty)
                      _SellerSummary(
                        listing: listing,
                        onContact: null,
                        sendingMessage: sendingMessage,
                        messagingAvailable: false,
                      )
                    else
                      StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
                        stream: FirebaseFirestore.instance
                            .collection('takeRequests')
                            .doc(
                              '${listing.id}_${FirebaseAuth.instance.currentUser?.uid ?? ''}',
                            )
                            .snapshots(),
                        builder: (context, snapshot) {
                          final isAccepted =
                              snapshot.data?.data()?['status'] == 'accepted';
                          return _SellerSummary(
                            listing: listing,
                            onContact: isAccepted && !sendingMessage
                                ? () => _contactSeller(context)
                                : null,
                            sendingMessage: sendingMessage,
                            messagingAvailable: isAccepted,
                          );
                        },
                      ),
                    const SizedBox(height: 24),
                    const Divider(),
                    const SizedBox(height: 20),
                    Text(
                      'Description',
                      style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      listing.description.isEmpty
                          ? 'No description provided.'
                          : listing.description,
                      style: Theme.of(
                        context,
                      ).textTheme.bodyLarge?.copyWith(height: 1.45),
                    ),
                    const SizedBox(height: 24),
                    const Divider(),
                    const SizedBox(height: 20),
                    Text(
                      'Delivery',
                      style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.local_shipping_outlined,
                          color: scheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: 10),
                        Expanded(child: Text(listing.shipping)),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        DecoratedBox(
          decoration: BoxDecoration(
            color: Theme.of(context).scaffoldBackgroundColor,
            border: Border(top: BorderSide(color: scheme.outlineVariant)),
          ),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: Row(
                children: [
                  SavedActionButton(
                    listingId: listing.id,
                    onToggle: _toggleSaved,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: isOwnListing || selection.quantity <= 0
                          ? null
                          : () => _requestItem(context),
                      icon: Icon(
                        isOwnListing
                            ? Icons.storefront_outlined
                            : Icons.volunteer_activism_outlined,
                      ),
                      label: Text(
                        isOwnListing
                            ? 'Your listing'
                            : selection.quantity <= 0
                            ? 'Unavailable'
                            : 'Request this item',
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _DetailTag extends StatelessWidget {
  const _DetailTag({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: scheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
        child: Text(
          label,
          style: Theme.of(context).textTheme.labelMedium?.copyWith(
            color: scheme.onSurfaceVariant,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
    );
  }
}

class _SellerSummary extends StatelessWidget {
  const _SellerSummary({
    required this.listing,
    required this.onContact,
    required this.sendingMessage,
    required this.messagingAvailable,
  });

  final Listing listing;
  final VoidCallback? onContact;
  final bool sendingMessage;
  final bool messagingAvailable;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final sellerName = listing.sellerName.trim();
    final initial = sellerName.isEmpty
        ? 'U'
        : sellerName.substring(0, 1).toUpperCase();
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        border: Border.all(color: scheme.outlineVariant),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        children: [
          CircleAvatar(
            radius: 22,
            backgroundColor: scheme.primaryContainer,
            foregroundImage: listing.sellerPhotoURL.isEmpty
                ? null
                : NetworkImage(listing.sellerPhotoURL),
            child: Text(initial),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  sellerName.isEmpty ? 'User' : sellerName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
                ),
                if (!messagingAvailable)
                  Text(
                    'Messaging unlocks after they accept your request.',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: scheme.onSurfaceVariant,
                    ),
                  ),
              ],
            ),
          ),
          IconButton.outlined(
            tooltip: sendingMessage
                ? 'Sending message'
                : messagingAvailable
                ? 'Contact user'
                : 'Available after request approval',
            onPressed: onContact,
            icon: Icon(
              sendingMessage
                  ? Icons.hourglass_top_outlined
                  : messagingAvailable
                  ? Icons.chat_outlined
                  : Icons.lock_outline,
            ),
          ),
        ],
      ),
    );
  }
}

List<String> detailImageUrls(Listing listing, String selectedImageUrl) {
  final urls = <String>[
    selectedImageUrl,
    ...listing.imageUrls,
  ].map((url) => url.trim()).where((url) => url.isNotEmpty).toSet().toList();
  return urls.isEmpty ? const [''] : urls;
}

class ListingImageGallery extends StatefulWidget {
  const ListingImageGallery({required this.imageUrls, super.key});

  final List<String> imageUrls;

  @override
  State<ListingImageGallery> createState() => _ListingImageGalleryState();
}

class _ListingImageGalleryState extends State<ListingImageGallery> {
  late final PageController pageController;
  int selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    pageController = PageController();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _precacheImages();
  }

  @override
  void didUpdateWidget(covariant ListingImageGallery oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.imageUrls.join('|') != widget.imageUrls.join('|')) {
      selectedIndex = 0;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && pageController.hasClients) {
          pageController.jumpToPage(0);
        }
      });
      _precacheImages();
    }
  }

  void _precacheImages() {
    for (final url in widget.imageUrls.where((url) => url.isNotEmpty)) {
      precacheImage(NetworkImage(url), context);
    }
  }

  void _openImageViewer(int initialIndex) {
    showDialog<void>(
      context: context,
      barrierColor: Colors.black.withValues(alpha: 0.92),
      builder: (context) => FullScreenListingImageViewer(
        imageUrls: widget.imageUrls,
        initialIndex: initialIndex,
      ),
    );
  }

  @override
  void dispose() {
    pageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final imageCount = widget.imageUrls.length;
    return Column(
      children: [
        Stack(
          children: [
            SizedBox(
              height: 280,
              child: PageView(
                controller: pageController,
                onPageChanged: (index) => setState(() => selectedIndex = index),
                children: List.generate(
                  imageCount,
                  (index) => GestureDetector(
                    onTap: () => _openImageViewer(index),
                    child: ListingImage(
                      url: widget.imageUrls[index],
                      height: 280,
                      radius: 0,
                    ),
                  ),
                ),
              ),
            ),
            Positioned(
              left: 12,
              top: 12,
              child: IconButton.filled(
                style: IconButton.styleFrom(
                  backgroundColor: Colors.black.withValues(alpha: 0.62),
                  foregroundColor: Colors.white,
                ),
                onPressed: () => _openImageViewer(selectedIndex),
                icon: const Icon(Icons.open_in_full, size: 18),
                tooltip: "View larger image",
              ),
            ),
            if (imageCount > 1)
              Positioned(
                right: 12,
                top: 12,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.62),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    child: Text(
                      '${selectedIndex + 1}/$imageCount',
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
        if (imageCount > 1) ...[
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: List.generate(
              imageCount,
              (index) => AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                width: selectedIndex == index ? 18 : 7,
                height: 7,
                margin: const EdgeInsets.symmetric(horizontal: 3),
                decoration: BoxDecoration(
                  color: selectedIndex == index
                      ? Theme.of(context).colorScheme.primary
                      : Colors.grey.shade300,
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class FullScreenListingImageViewer extends StatefulWidget {
  const FullScreenListingImageViewer({
    required this.imageUrls,
    required this.initialIndex,
    super.key,
  });

  final List<String> imageUrls;
  final int initialIndex;

  @override
  State<FullScreenListingImageViewer> createState() =>
      _FullScreenListingImageViewerState();
}

class _FullScreenListingImageViewerState
    extends State<FullScreenListingImageViewer> {
  late final PageController pageController;
  late int selectedIndex;

  @override
  void initState() {
    super.initState();
    selectedIndex = widget.imageUrls.isEmpty
        ? 0
        : widget.initialIndex.clamp(0, widget.imageUrls.length - 1);
    pageController = PageController(initialPage: selectedIndex);
  }

  @override
  void dispose() {
    pageController.dispose();
    super.dispose();
  }

  void _showRelativeImage(int delta) {
    final imageCount = widget.imageUrls.length;
    if (imageCount <= 1) return;
    final nextIndex = (selectedIndex + delta + imageCount) % imageCount;
    pageController.animateToPage(
      nextIndex,
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOut,
    );
    setState(() => selectedIndex = nextIndex);
  }

  @override
  Widget build(BuildContext context) {
    final imageCount = widget.imageUrls.length;
    if (imageCount == 0) {
      return Material(
        color: Colors.black,
        child: SafeArea(
          child: Stack(
            children: [
              const Center(
                child: Text(
                  "Image unavailable",
                  style: TextStyle(color: Colors.white),
                ),
              ),
              Positioned(
                left: 12,
                top: 12,
                child: IconButton.filled(
                  style: IconButton.styleFrom(
                    backgroundColor: Colors.white24,
                    foregroundColor: Colors.white,
                  ),
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close),
                  tooltip: "Close image",
                ),
              ),
            ],
          ),
        ),
      );
    }

    return Material(
      color: Colors.black,
      child: SafeArea(
        child: Stack(
          children: [
            PageView.builder(
              controller: pageController,
              itemCount: imageCount,
              onPageChanged: (index) => setState(() => selectedIndex = index),
              itemBuilder: (context, index) => InteractiveViewer(
                minScale: 1,
                maxScale: 4,
                child: Center(
                  child: Image.network(
                    widget.imageUrls[index],
                    fit: BoxFit.contain,
                    loadingBuilder: (context, child, loadingProgress) {
                      if (loadingProgress == null) return child;
                      return const CircularProgressIndicator();
                    },
                    errorBuilder: (_, __, ___) => const Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(
                          Icons.broken_image_outlined,
                          color: Colors.white,
                          size: 42,
                        ),
                        SizedBox(height: 8),
                        Text(
                          "Image unavailable",
                          style: TextStyle(color: Colors.white),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            Positioned(
              left: 12,
              top: 12,
              child: IconButton.filled(
                style: IconButton.styleFrom(
                  backgroundColor: Colors.white.withValues(alpha: 0.14),
                  foregroundColor: Colors.white,
                ),
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(Icons.close),
                tooltip: "Close image",
              ),
            ),
            if (imageCount > 1) ...[
              Positioned(
                left: 14,
                top: 0,
                bottom: 0,
                child: Center(
                  child: IconButton.filled(
                    style: IconButton.styleFrom(
                      backgroundColor: Colors.white.withValues(alpha: 0.16),
                      foregroundColor: Colors.white,
                    ),
                    onPressed: () => _showRelativeImage(-1),
                    icon: const Icon(Icons.chevron_left),
                    tooltip: "Previous image",
                  ),
                ),
              ),
              Positioned(
                right: 14,
                top: 0,
                bottom: 0,
                child: Center(
                  child: IconButton.filled(
                    style: IconButton.styleFrom(
                      backgroundColor: Colors.white.withValues(alpha: 0.16),
                      foregroundColor: Colors.white,
                    ),
                    onPressed: () => _showRelativeImage(1),
                    icon: const Icon(Icons.chevron_right),
                    tooltip: "Next image",
                  ),
                ),
              ),
              Positioned(
                right: 16,
                top: 18,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    child: Text(
                      "${selectedIndex + 1}/$imageCount",
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class SavedActionButton extends StatelessWidget {
  const SavedActionButton({
    required this.listingId,
    required this.onToggle,
    super.key,
  });

  final String listingId;
  final Future<void> Function(BuildContext context, String savedDocId) onToggle;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, userSnapshot) {
        final user = userSnapshot.data;
        if (user == null) {
          return IconButton.outlined(
            tooltip: 'Save item',
            onPressed: () => showSnack(context, 'Sign in from Profile first.'),
            icon: const Icon(Icons.favorite_border),
          );
        }

        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance
              .collection('savedListings')
              .where('userId', isEqualTo: user.uid)
              .where('listingId', isEqualTo: listingId)
              .limit(1)
              .snapshots(),
          builder: (context, savedSnapshot) {
            final savedDocId = savedSnapshot.data?.docs.firstOrNull?.id ?? '';
            final isSaved = savedDocId.isNotEmpty;
            return IconButton.outlined(
              tooltip: isSaved ? 'Remove from saved' : 'Save item',
              onPressed:
                  savedSnapshot.connectionState == ConnectionState.waiting
                  ? null
                  : () => onToggle(context, savedDocId),
              icon: Icon(isSaved ? Icons.favorite : Icons.favorite_border),
            );
          },
        );
      },
    );
  }
}

class VariantSelector extends StatelessWidget {
  const VariantSelector({
    required this.variants,
    required this.selectedVariantId,
    required this.onChanged,
    super.key,
  });

  final List<ProductVariant> variants;
  final String selectedVariantId;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    return DropdownButtonFormField<String>(
      // ignore: deprecated_member_use
      value: selectedVariantId.isEmpty ? null : selectedVariantId,
      decoration: const InputDecoration(
        labelText: 'Options',
        border: OutlineInputBorder(),
      ),
      hint: const Text('Choose an option'),
      items: variants
          .map(
            (variant) => DropdownMenuItem<String>(
              value: variant.id,
              enabled: variant.isAvailable,
              child: Text(
                '${variant.label} ${variant.isAvailable ? '(${variant.quantity} available)' : '(Out of stock)'}',
                overflow: TextOverflow.ellipsis,
              ),
            ),
          )
          .toList(),
      onChanged: onChanged,
    );
  }
}

class SellerCoupons extends StatelessWidget {
  const SellerCoupons({required this.sellerId, super.key});

  final String sellerId;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance
          .collection('coupons')
          .where('sellerId', isEqualTo: sellerId)
          .where('status', isEqualTo: 'active')
          .snapshots(),
      builder: (context, snapshot) {
        if (!snapshot.hasData) return const SizedBox.shrink();
        final now = DateTime.now();
        final coupons =
            snapshot.data!.docs
                .map(SellerCoupon.fromDoc)
                .where(
                  (coupon) =>
                      coupon.code.isNotEmpty && coupon.expiresAt.isAfter(now),
                )
                .toList()
              ..sort(
                (left, right) => left.expiresAt.compareTo(right.expiresAt),
              );
        if (coupons.isEmpty) return const SizedBox.shrink();
        final coupon = coupons.first;
        return Container(
          margin: const EdgeInsets.only(top: 16),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: Colors.green.shade50,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: Colors.green.shade200),
          ),
          child: Row(
            children: [
              const Icon(Icons.local_offer_outlined, color: Colors.green),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Use code ${coupon.code} for ${coupon.label}',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
