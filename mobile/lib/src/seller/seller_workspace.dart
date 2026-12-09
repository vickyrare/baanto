import 'dart:io';
import 'dart:math';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../api/ecommerce_api_client.dart';
import '../app_config.dart';
import '../auth/profile_helpers.dart';
import '../models/mobile_models.dart';
import '../orders/order_widgets.dart';
import '../seller_access.dart';
import '../utils/mobile_image_variants.dart';
import '../widgets/common_widgets.dart';

class SellerWorkspaceScreen extends StatefulWidget {
  const SellerWorkspaceScreen({super.key});

  static final sectionNotifier = ValueNotifier<int?>(null);

  @override
  State<SellerWorkspaceScreen> createState() => _SellerWorkspaceScreenState();
}

class _SellerWorkspaceScreenState extends State<SellerWorkspaceScreen> {
  int selectedSection = 0;

  @override
  void initState() {
    super.initState();
    SellerWorkspaceScreen.sectionNotifier.addListener(_handleSectionTarget);
  }

  @override
  void dispose() {
    SellerWorkspaceScreen.sectionNotifier.removeListener(_handleSectionTarget);
    super.dispose();
  }

  void _handleSectionTarget() {
    final section = SellerWorkspaceScreen.sectionNotifier.value;
    if (section == null) return;
    SellerWorkspaceScreen.sectionNotifier.value = null;
    setState(() => selectedSection = section.clamp(0, 2).toInt());
  }

  @override
  Widget build(BuildContext context) {
    return AuthGate(
      builder: (user) => StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
        stream: FirebaseFirestore.instance
            .collection('users')
            .doc(user.uid)
            .snapshots(),
        builder: (context, snapshot) {
          final profile = snapshot.data?.data() ?? const <String, dynamic>{};
          final isSeller = hasMobileSellerAccess(profile);
          if (!isSeller) {
            return const EmptyState(
              icon: Icons.storefront_outlined,
              title: 'Seller access required',
              message: 'Ask an admin to enable seller access for your account.',
            );
          }
          final sections = [
            const SellerOrdersScreen(),
            const SellerListingsScreen(),
            const SellerReturnsScreen(),
          ];
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                child: SegmentedButton<int>(
                  segments: const [
                    ButtonSegment(
                      value: 0,
                      icon: Icon(Icons.receipt_long_outlined),
                      label: Text('Orders'),
                    ),
                    ButtonSegment(
                      value: 1,
                      icon: Icon(Icons.inventory_2_outlined),
                      label: Text('Listings'),
                    ),
                    ButtonSegment(
                      value: 2,
                      icon: Icon(Icons.assignment_return_outlined),
                      label: Text('Returns'),
                    ),
                  ],
                  selected: {selectedSection},
                  onSelectionChanged: (value) =>
                      setState(() => selectedSection = value.first),
                ),
              ),
              Expanded(child: sections[selectedSection]),
            ],
          );
        },
      ),
    );
  }
}

class SellerOrdersScreen extends StatefulWidget {
  const SellerOrdersScreen({super.key});

  static final targetSellerOrderNotifier = ValueNotifier<String>('');

  @override
  State<SellerOrdersScreen> createState() => _SellerOrdersScreenState();
}

class _SellerOrdersScreenState extends State<SellerOrdersScreen> {
  final api = EcommerceApiClient();
  String pendingActionId = '';
  String targetSellerOrderId = '';
  int currentPage = 0;

  @override
  void initState() {
    super.initState();
    SellerOrdersScreen.targetSellerOrderNotifier.addListener(
      _handleTargetSellerOrder,
    );
  }

  @override
  void dispose() {
    SellerOrdersScreen.targetSellerOrderNotifier.removeListener(
      _handleTargetSellerOrder,
    );
    super.dispose();
  }

  void _handleTargetSellerOrder() {
    final orderId = SellerOrdersScreen.targetSellerOrderNotifier.value;
    if (orderId.isEmpty) return;
    SellerOrdersScreen.targetSellerOrderNotifier.value = '';
    setState(() {
      targetSellerOrderId = orderId;
      currentPage = 0;
    });
  }

  Future<void> _postOrderAction(
    User user,
    SellerOrder order,
    Map<String, dynamic> body,
    String successMessage,
  ) async {
    setState(() => pendingActionId = order.id);
    try {
      await api.post('/api/orders', user: user, body: body);
      if (mounted) showSnack(context, successMessage);
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingActionId = '');
    }
  }

  Future<void> _markPaid(User user, SellerOrder order) => _postOrderAction(
    user,
    order,
    {'action': 'mark_paid', 'sellerOrderId': order.id},
    'Order marked paid.',
  );

  Future<void> _updateStatus(User user, SellerOrder order, String status) =>
      _postOrderAction(user, order, {
        'action': status == 'cancelled' ? 'cancel' : 'update_status',
        'sellerOrderId': order.id,
        'status': status,
      }, status == 'cancelled' ? 'Order cancelled.' : 'Order marked $status.');

  Future<void> _updateTracking(User user, SellerOrder order) async {
    final value = await showDialog<String>(
      context: context,
      builder: (context) => SellerTextInputDialog(
        title: 'Tracking number',
        label: 'Tracking number',
        initialValue: order.trackingNumber,
        icon: Icons.local_shipping_outlined,
        actionLabel: 'Save tracking',
      ),
    );
    if (value == null) return;
    await _postOrderAction(user, order, {
      'action': 'tracking',
      'sellerOrderId': order.id,
      'trackingNumber': value.trim(),
    }, 'Tracking number updated.');
  }

  Future<void> _updateDispatchNote(User user, SellerOrder order) async {
    final value = await showDialog<String>(
      context: context,
      builder: (context) => SellerTextInputDialog(
        title: 'Dispatch note',
        label: 'Note to buyer',
        initialValue: order.dispatchNote,
        minLines: 3,
        icon: Icons.notes_outlined,
        actionLabel: 'Save note',
      ),
    );
    if (value == null) return;
    await _postOrderAction(user, order, {
      'action': 'dispatch_note',
      'sellerOrderId': order.id,
      'dispatchNote': value.trim(),
    }, 'Dispatch note updated.');
  }

  Future<void> _messageBuyer(User user, SellerOrder order) async {
    if (order.buyerId.isEmpty) {
      showSnack(context, 'Buyer messaging is unavailable for this order.');
      return;
    }
    final value = await showDialog<String>(
      context: context,
      builder: (context) => SellerTextInputDialog(
        title: 'Message buyer',
        label: 'Message',
        initialValue: 'Hi ${order.buyerLabel}, ',
        minLines: 4,
        icon: Icons.send_outlined,
        actionLabel: 'Send',
      ),
    );
    final message = value?.trim() ?? '';
    if (message.isEmpty) return;
    setState(() => pendingActionId = '${order.id}:message');
    try {
      final profile = await userProfileData(user);
      await api.post(
        '/api/messages',
        user: user,
        body: {
          'conversation': conversationPayloadForSellerOrder(
            order,
            user,
            profile,
          ),
          'sender': senderPayload(user, profile),
          'body': message,
          'attachmentUrls': <String>[],
        },
      );
      if (mounted) showSnack(context, 'Message sent to buyer.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingActionId = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthGate(
      builder: (user) => StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: FirebaseFirestore.instance
            .collection('sellerOrders')
            .where('sellerId', isEqualTo: user.uid)
            .snapshots(),
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const EmptyState(
              icon: Icons.error_outline,
              title: 'Seller orders unavailable',
              message: 'Seller orders could not be loaded right now.',
            );
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final orders = snapshot.data!.docs.map(SellerOrder.fromDoc).toList()
            ..sort((left, right) {
              final leftMatch =
                  left.id == targetSellerOrderId ||
                  left.orderId == targetSellerOrderId;
              final rightMatch =
                  right.id == targetSellerOrderId ||
                  right.orderId == targetSellerOrderId;
              if (leftMatch && !rightMatch) return -1;
              if (!leftMatch && rightMatch) return 1;
              return (right.createdAt ?? DateTime(0)).compareTo(
                left.createdAt ?? DateTime(0),
              );
            });
          if (orders.isEmpty) {
            return const EmptyState(
              icon: Icons.receipt_long_outlined,
              title: 'No seller orders yet',
              message: 'Orders for your listings will appear here.',
            );
          }
          final totalPages = mobileTotalPages(orders.length);
          final selectedPage = clampedMobilePage(currentPage, orders.length);
          if (selectedPage != currentPage) currentPage = selectedPage;
          final pageStart = selectedPage * mobileListPageSize;
          final pageEnd = (pageStart + mobileListPageSize)
              .clamp(0, orders.length)
              .toInt();
          final pageOrders = orders.sublist(pageStart, pageEnd);
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount:
                pageOrders.length +
                1 +
                (orders.length > mobileListPageSize ? 1 : 0),
            separatorBuilder: (_, __) => const SizedBox(height: 12),
            itemBuilder: (context, index) {
              if (index == 0) return SellerOrdersSummaryCard(orders: orders);
              if (index > pageOrders.length) {
                return MobilePaginationControls(
                  currentPage: selectedPage,
                  totalPages: totalPages,
                  startItem: pageStart + 1,
                  endItem: pageEnd,
                  totalItems: orders.length,
                  onPrevious: selectedPage == 0
                      ? null
                      : () => setState(() => currentPage = selectedPage - 1),
                  onNext: selectedPage >= totalPages - 1
                      ? null
                      : () => setState(() => currentPage = selectedPage + 1),
                );
              }
              final order = pageOrders[index - 1];
              return SellerOrderCard(
                order: order,
                busy: pendingActionId == order.id,
                onMarkPaid: () => _markPaid(user, order),
                onUpdateStatus: (status) => _updateStatus(user, order, status),
                onTracking: () => _updateTracking(user, order),
                onDispatchNote: () => _updateDispatchNote(user, order),
                onMessageBuyer: () => _messageBuyer(user, order),
              );
            },
          );
        },
      ),
    );
  }
}

class SellerOrdersSummaryCard extends StatelessWidget {
  const SellerOrdersSummaryCard({required this.orders, super.key});

  final List<SellerOrder> orders;

  @override
  Widget build(BuildContext context) {
    final pendingPayment = orders
        .where((order) => order.isPaymentPending)
        .length;
    final awaitingPostage = orders
        .where(
          (order) =>
              !order.isPaymentPending &&
              (order.status == 'placed' || order.status == 'packed'),
        )
        .length;
    final salesTotal = orders.fold<double>(
      0,
      (total, order) => total + order.total,
    );
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Expanded(
              child: OrderMetric(label: 'Sales', value: '${orders.length}'),
            ),
            Expanded(
              child: OrderMetric(label: 'To post', value: '$awaitingPostage'),
            ),
            Expanded(
              child: OrderMetric(
                label: pendingPayment > 0 ? 'Pending' : 'Total',
                value: pendingPayment > 0
                    ? '$pendingPayment'
                    : money(salesTotal),
                alignEnd: true,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class SellerOrderCard extends StatelessWidget {
  const SellerOrderCard({
    required this.order,
    required this.busy,
    required this.onMarkPaid,
    required this.onUpdateStatus,
    required this.onTracking,
    required this.onDispatchNote,
    required this.onMessageBuyer,
    super.key,
  });

  final SellerOrder order;
  final bool busy;
  final VoidCallback onMarkPaid;
  final ValueChanged<String> onUpdateStatus;
  final VoidCallback onTracking;
  final VoidCallback onDispatchNote;
  final VoidCallback onMessageBuyer;

  @override
  Widget build(BuildContext context) {
    final address = order.buyerShippingAddress;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        order.primaryTitle,
                        style: Theme.of(context).textTheme.titleMedium
                            ?.copyWith(fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '${order.buyerLabel} · ${orderDateLabel(order.createdAt)}',
                      ),
                    ],
                  ),
                ),
                Text(
                  money(order.total),
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                OrderStatusChip(
                  icon: Icons.local_shipping_outlined,
                  label: orderStatusLabel(order.status),
                  tone: order.status,
                ),
                OrderStatusChip(
                  icon: order.isPaymentPending
                      ? Icons.schedule_outlined
                      : Icons.payments_outlined,
                  label: paymentStatusLabel(order.paymentStatus),
                  tone: order.paymentStatus,
                ),
                if (order.returnRequestStatus.isNotEmpty)
                  OrderStatusChip(
                    icon: Icons.assignment_return_outlined,
                    label: returnStatusLabel(order.returnRequestStatus),
                    tone: order.returnRequestStatus,
                  ),
              ],
            ),
            const Divider(height: 24),
            ...order.items.map((item) => BuyerOrderItemRow(item: item)),
            SummaryRow(label: 'Items', value: money(order.subtotal)),
            SummaryRow(label: 'Delivery', value: money(order.shippingTotal)),
            if (order.discountTotal > 0)
              SummaryRow(
                label: 'Coupon',
                value: '-${money(order.discountTotal)}',
              ),
            SummaryRow(
              label: 'Total',
              value: money(order.total),
              isTotal: true,
            ),
            if (order.trackingNumber.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('Tracking: ${order.trackingNumber}'),
            ],
            if (order.dispatchNote.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('Note: ${order.dispatchNote}'),
            ],
            if (address != null && address.summaryLines.isNotEmpty) ...[
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.location_on_outlined, size: 18),
                  const SizedBox(width: 8),
                  Expanded(child: Text(address.summaryLines.join(' · '))),
                ],
              ),
            ],
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (order.isPaymentPending)
                  FilledButton.icon(
                    onPressed: busy ? null : onMarkPaid,
                    icon: const Icon(Icons.payments_outlined),
                    label: Text(busy ? 'Saving...' : 'Mark paid'),
                  ),
                if (order.canFulfill && order.status == 'placed')
                  OutlinedButton.icon(
                    onPressed: busy ? null : () => onUpdateStatus('packed'),
                    icon: const Icon(Icons.inventory_2_outlined),
                    label: const Text('Pack'),
                  ),
                if (order.canFulfill && order.status != 'shipped')
                  FilledButton.icon(
                    onPressed: busy ? null : () => onUpdateStatus('shipped'),
                    icon: const Icon(Icons.local_shipping_outlined),
                    label: const Text('Ship'),
                  ),
                if (order.canFulfill)
                  OutlinedButton.icon(
                    onPressed: busy ? null : () => onUpdateStatus('completed'),
                    icon: const Icon(Icons.check_circle_outline),
                    label: const Text('Complete'),
                  ),
                if (order.canFulfill)
                  OutlinedButton.icon(
                    onPressed: busy ? null : onTracking,
                    icon: const Icon(Icons.confirmation_number_outlined),
                    label: const Text('Tracking'),
                  ),
                if (order.canFulfill)
                  OutlinedButton.icon(
                    onPressed: busy ? null : onDispatchNote,
                    icon: const Icon(Icons.notes_outlined),
                    label: const Text('Note'),
                  ),
                OutlinedButton.icon(
                  onPressed: busy ? null : onMessageBuyer,
                  icon: const Icon(Icons.chat_bubble_outline),
                  label: const Text('Message buyer'),
                ),
                if (order.canCancel)
                  TextButton.icon(
                    onPressed: busy ? null : () => onUpdateStatus('cancelled'),
                    icon: const Icon(Icons.cancel_outlined),
                    label: const Text('Cancel'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

const mobileSellerCategories = <String>[
  'Automotive',
  'Beauty & Personal Care',
  'Books & Media',
  'Business & Office',
  'Digital Goods',
  'Electronics',
  'Fashion',
  'Handmade',
  'Home & Lifestyle',
  'Mixed Lots',
  'Sports & Outdoors',
  'Toys & Collectibles',
];

const mobileSellerConditions = <String>['Used', 'Good', 'Like New', 'New'];

const mobileProductTypesByCategory = <String, List<DropdownMenuItem<String>>>{
  'Automotive': [
    DropdownMenuItem(value: 'auto-parts', child: Text('Parts & tools')),
    DropdownMenuItem(value: 'auto-accessories', child: Text('Accessories')),
    DropdownMenuItem(value: 'auto-electronics', child: Text('Electronics')),
  ],
  'Beauty & Personal Care': [
    DropdownMenuItem(
      value: 'beauty-wellness',
      child: Text('Beauty & wellness'),
    ),
    DropdownMenuItem(value: 'personal-care', child: Text('Personal care')),
    DropdownMenuItem(value: 'premium-goods', child: Text('Premium goods')),
  ],
  'Books & Media': [
    DropdownMenuItem(
      value: 'books-media-learning',
      child: Text('Books, media & learning'),
    ),
    DropdownMenuItem(value: 'digital-product', child: Text('Digital product')),
    DropdownMenuItem(
      value: 'collectibles-premium',
      child: Text('Collectibles & premium goods'),
    ),
  ],
  'Business & Office': [
    DropdownMenuItem(
      value: 'business-office',
      child: Text('Business & office'),
    ),
    DropdownMenuItem(
      value: 'office-electronics',
      child: Text('Office electronics'),
    ),
    DropdownMenuItem(value: 'office-supplies', child: Text('Office supplies')),
  ],
  'Digital Goods': [
    DropdownMenuItem(value: 'digital-product', child: Text('Digital product')),
    DropdownMenuItem(
      value: 'template-learning-resource',
      child: Text('Template or learning resource'),
    ),
    DropdownMenuItem(
      value: 'software-license',
      child: Text('Software or license'),
    ),
  ],
  'Electronics': [
    DropdownMenuItem(
      value: 'electronics-gadgets',
      child: Text('Electronics & gadgets'),
    ),
    DropdownMenuItem(
      value: 'computers-office-tech',
      child: Text('Computers & office tech'),
    ),
    DropdownMenuItem(
      value: 'parts-accessories',
      child: Text('Parts & accessories'),
    ),
  ],
  'Fashion': [
    DropdownMenuItem(
      value: 'fashion-accessories',
      child: Text('Fashion & accessories'),
    ),
    DropdownMenuItem(value: 'premium-goods', child: Text('Premium goods')),
    DropdownMenuItem(value: 'activewear', child: Text('Activewear')),
  ],
  'Handmade': [
    DropdownMenuItem(value: 'handmade-goods', child: Text('Handmade goods')),
    DropdownMenuItem(
      value: 'artisan-collectibles',
      child: Text('Artisan collectibles'),
    ),
    DropdownMenuItem(
      value: 'beauty-wellness',
      child: Text('Beauty & wellness'),
    ),
  ],
  'Home & Lifestyle': [
    DropdownMenuItem(value: 'home-goods', child: Text('Home goods')),
    DropdownMenuItem(value: 'kitchen-dining', child: Text('Kitchen & dining')),
    DropdownMenuItem(
      value: 'garden-outdoor-living',
      child: Text('Garden & outdoor living'),
    ),
  ],
  'Mixed Lots': [
    DropdownMenuItem(
      value: 'general-merchandise',
      child: Text('General merchandise'),
    ),
    DropdownMenuItem(
      value: 'collectibles-premium',
      child: Text('Collectibles & premium goods'),
    ),
    DropdownMenuItem(value: 'parts-tools', child: Text('Parts & tools')),
  ],
  'Sports & Outdoors': [
    DropdownMenuItem(value: 'sports-fitness', child: Text('Sports & fitness')),
    DropdownMenuItem(value: 'outdoor-travel', child: Text('Outdoor & travel')),
    DropdownMenuItem(
      value: 'outdoor-electronics',
      child: Text('Outdoor electronics'),
    ),
  ],
  'Toys & Collectibles': [
    DropdownMenuItem(
      value: 'collectibles-premium',
      child: Text('Collectibles & premium goods'),
    ),
    DropdownMenuItem(value: 'toys-games', child: Text('Toys & games')),
    DropdownMenuItem(
      value: 'books-media-learning',
      child: Text('Books, media & learning'),
    ),
  ],
};

List<DropdownMenuItem<String>> mobileProductTypeItems(String category) {
  return mobileProductTypesByCategory[category] ??
      const [
        DropdownMenuItem(
          value: 'general-merchandise',
          child: Text('General merchandise'),
        ),
      ];
}

String defaultMobileProductType(String category) =>
    mobileProductTypeItems(category).first.value ?? 'general-merchandise';

class SellerListingsScreen extends StatefulWidget {
  const SellerListingsScreen({super.key});

  @override
  State<SellerListingsScreen> createState() => _SellerListingsScreenState();
}

class _SellerListingsScreenState extends State<SellerListingsScreen> {
  final api = EcommerceApiClient();
  Listing? editingListing;
  bool creating = false;
  String pendingListingId = '';
  int currentPage = 0;

  void _openCreate() => setState(() {
    creating = true;
    editingListing = null;
    currentPage = 0;
  });

  void _openEdit(Listing listing) => setState(() {
    editingListing = listing;
    creating = false;
  });

  void _closeEditor() => setState(() {
    creating = false;
    editingListing = null;
  });

  Future<void> _setStatus(User user, Listing listing, String status) async {
    setState(() => pendingListingId = listing.id);
    try {
      await api.post(
        '/api/listings',
        user: user,
        body: {
          'action': 'set_status',
          'listingId': listing.id,
          'status': status,
        },
      );
      if (mounted) showSnack(context, 'Listing marked $status.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingListingId = '');
    }
  }

  Future<void> _deleteListing(User user, Listing listing) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete listing?'),
        content: Text('Delete ${listing.title}? This cannot be undone.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton.icon(
            onPressed: () => Navigator.of(context).pop(true),
            icon: const Icon(Icons.delete_outline),
            label: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() => pendingListingId = listing.id);
    try {
      await api.post(
        '/api/listings',
        user: user,
        body: {'action': 'delete', 'listingId': listing.id},
      );
      if (mounted) showSnack(context, 'Listing deleted.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingListingId = '');
    }
  }

  Future<void> _quickEditInventory(User user, Listing listing) async {
    final update = await showDialog<SellerInventoryUpdate>(
      context: context,
      builder: (context) => SellerInventoryDialog(listing: listing),
    );
    if (update == null) return;
    setState(() => pendingListingId = listing.id);
    try {
      await api.post(
        '/api/listings',
        user: user,
        body: {
          'action': 'update_inventory',
          'listingId': listing.id,
          'price': update.lowestPrice,
          'quantity': update.totalQuantity,
          'variants': update.variants,
        },
      );
      if (mounted) showSnack(context, 'Inventory updated.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingListingId = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthGate(
      builder: (user) {
        final editorListing = editingListing;
        if (creating || editorListing != null) {
          return SellerListingEditor(
            listing: editorListing,
            onCancel: _closeEditor,
            onSaved: () {
              showSnack(
                context,
                editorListing == null
                    ? 'Listing published.'
                    : 'Listing updated.',
              );
              _closeEditor();
            },
          );
        }

        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance
              .collection('listings')
              .where('sellerId', isEqualTo: user.uid)
              .snapshots(),
          builder: (context, snapshot) {
            if (snapshot.hasError) {
              return const EmptyState(
                icon: Icons.error_outline,
                title: 'Listings unavailable',
                message: 'Your listings could not be loaded right now.',
              );
            }
            if (!snapshot.hasData) {
              return const Center(child: CircularProgressIndicator());
            }
            final docs = snapshot.data!.docs;
            final listings = docs.map(Listing.fromDoc).toList()
              ..sort((left, right) => left.title.compareTo(right.title));
            final active = listings
                .where((listing) => listing.status == 'active')
                .length;
            final sold = listings
                .where((listing) => listing.status == 'sold')
                .length;
            final totalPages = mobileTotalPages(listings.length);
            final selectedPage = clampedMobilePage(
              currentPage,
              listings.length,
            );
            if (selectedPage != currentPage) currentPage = selectedPage;
            final pageStart = selectedPage * mobileListPageSize;
            final pageEnd = (pageStart + mobileListPageSize)
                .clamp(0, listings.length)
                .toInt();
            final pageListings = listings.sublist(pageStart, pageEnd);
            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount:
                  pageListings.length +
                  1 +
                  (listings.length > mobileListPageSize ? 1 : 0),
              separatorBuilder: (_, __) => const SizedBox(height: 12),
              itemBuilder: (context, index) {
                if (index == 0) {
                  return SellerListingsHeader(
                    total: listings.length,
                    active: active,
                    sold: sold,
                    onCreate: _openCreate,
                  );
                }
                if (index > pageListings.length) {
                  return MobilePaginationControls(
                    currentPage: selectedPage,
                    totalPages: totalPages,
                    startItem: pageStart + 1,
                    endItem: pageEnd,
                    totalItems: listings.length,
                    onPrevious: selectedPage == 0
                        ? null
                        : () => setState(() => currentPage = selectedPage - 1),
                    onNext: selectedPage >= totalPages - 1
                        ? null
                        : () => setState(() => currentPage = selectedPage + 1),
                  );
                }
                final listing = pageListings[index - 1];
                return SellerListingCard(
                  listing: listing,
                  busy: pendingListingId == listing.id,
                  onEdit: () => _openEdit(listing),
                  onInventory: () => _quickEditInventory(user, listing),
                  onActivate: () => _setStatus(user, listing, 'active'),
                  onDraft: () => _setStatus(user, listing, 'draft'),
                  onSold: () => _setStatus(user, listing, 'sold'),
                  onDelete: () => _deleteListing(user, listing),
                );
              },
            );
          },
        );
      },
    );
  }
}

class SellerListingsHeader extends StatelessWidget {
  const SellerListingsHeader({
    required this.total,
    required this.active,
    required this.sold,
    required this.onCreate,
    super.key,
  });

  final int total;
  final int active;
  final int sold;
  final VoidCallback onCreate;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: OrderMetric(label: 'Listings', value: '$total'),
                ),
                Expanded(
                  child: OrderMetric(label: 'Active', value: '$active'),
                ),
                Expanded(
                  child: OrderMetric(
                    label: 'Sold',
                    value: '$sold',
                    alignEnd: true,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: onCreate,
                icon: const Icon(Icons.add_circle_outline),
                label: const Text('Create listing'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class SellerListingCard extends StatelessWidget {
  const SellerListingCard({
    required this.listing,
    required this.busy,
    required this.onEdit,
    required this.onInventory,
    required this.onActivate,
    required this.onDraft,
    required this.onSold,
    required this.onDelete,
    super.key,
  });

  final Listing listing;
  final bool busy;
  final VoidCallback onEdit;
  final VoidCallback onInventory;
  final VoidCallback onActivate;
  final VoidCallback onDraft;
  final VoidCallback onSold;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final hasVariants = listing.variants.isNotEmpty;
    final variantStock = listing.variants.fold<int>(
      0,
      (total, variant) => total + variant.quantity,
    );
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ListingImage(url: listing.primaryThumbnailImageUrl, size: 64),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        listing.title,
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 4),
                      Text('${listing.category} · ${listing.condition}'),
                      const SizedBox(height: 4),
                      Text(
                        hasVariants
                            ? 'From ${money(listing.price)} · $variantStock in variants'
                            : '${money(listing.price)} · ${listing.quantity} available',
                      ),
                      const SizedBox(height: 4),
                      Text(
                        listing.location.isEmpty
                            ? 'Location not set'
                            : listing.location,
                      ),
                    ],
                  ),
                ),
                OrderStatusChip(
                  icon: Icons.circle_outlined,
                  label: listing.status,
                  tone: listing.status,
                ),
              ],
            ),
            if (hasVariants) ...[
              const Divider(height: 20),
              ...listing.variants
                  .take(4)
                  .map(
                    (variant) => Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: Row(
                        children: [
                          Expanded(child: Text(variant.label)),
                          Text(
                            '${money(variant.price ?? listing.price)} · ${variant.quantity}',
                          ),
                        ],
                      ),
                    ),
                  ),
              if (listing.variants.length > 4)
                Text('+${listing.variants.length - 4} more variants'),
            ],
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton.icon(
                  onPressed: busy ? null : onEdit,
                  icon: const Icon(Icons.edit_outlined),
                  label: const Text('Edit'),
                ),
                OutlinedButton.icon(
                  onPressed: busy ? null : onInventory,
                  icon: const Icon(Icons.warehouse_outlined),
                  label: const Text('Inventory'),
                ),
                if (listing.status != 'active')
                  OutlinedButton.icon(
                    onPressed: busy ? null : onActivate,
                    icon: const Icon(Icons.visibility_outlined),
                    label: const Text('Activate'),
                  ),
                if (listing.status != 'draft')
                  OutlinedButton.icon(
                    onPressed: busy ? null : onDraft,
                    icon: const Icon(Icons.drafts_outlined),
                    label: const Text('Draft'),
                  ),
                if (listing.status != 'sold')
                  OutlinedButton.icon(
                    onPressed: busy ? null : onSold,
                    icon: const Icon(Icons.sell_outlined),
                    label: const Text('Sold'),
                  ),
                TextButton.icon(
                  onPressed: busy ? null : onDelete,
                  icon: const Icon(Icons.delete_outline),
                  label: const Text('Delete'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class SellerInventoryUpdate {
  const SellerInventoryUpdate({
    required this.lowestPrice,
    required this.totalQuantity,
    required this.variants,
  });

  final double lowestPrice;
  final int totalQuantity;
  final List<Map<String, dynamic>> variants;
}

class SellerInventoryDialog extends StatefulWidget {
  const SellerInventoryDialog({required this.listing, super.key});

  final Listing listing;

  @override
  State<SellerInventoryDialog> createState() => _SellerInventoryDialogState();
}

class _SellerInventoryDialogState extends State<SellerInventoryDialog> {
  late final TextEditingController priceController;
  late final TextEditingController quantityController;
  late final List<TextEditingController> variantPriceControllers;
  late final List<TextEditingController> variantQuantityControllers;

  @override
  void initState() {
    super.initState();
    priceController = TextEditingController(
      text: widget.listing.price.toStringAsFixed(2),
    );
    quantityController = TextEditingController(
      text: '${widget.listing.quantity}',
    );
    variantPriceControllers = widget.listing.variants
        .map(
          (variant) => TextEditingController(
            text: (variant.price ?? widget.listing.price).toStringAsFixed(2),
          ),
        )
        .toList();
    variantQuantityControllers = widget.listing.variants
        .map((variant) => TextEditingController(text: '${variant.quantity}'))
        .toList();
  }

  @override
  void dispose() {
    priceController.dispose();
    quantityController.dispose();
    for (final controller in variantPriceControllers) {
      controller.dispose();
    }
    for (final controller in variantQuantityControllers) {
      controller.dispose();
    }
    super.dispose();
  }

  void _save() {
    if (widget.listing.variants.isEmpty) {
      final price = double.tryParse(priceController.text.trim());
      final quantity = int.tryParse(quantityController.text.trim());
      if (price == null || price <= 0 || quantity == null || quantity < 0) {
        showSnack(context, 'Enter a valid price and quantity.');
        return;
      }
      Navigator.of(context).pop(
        SellerInventoryUpdate(
          lowestPrice: price,
          totalQuantity: quantity,
          variants: const <Map<String, dynamic>>[],
        ),
      );
      return;
    }

    final variants = <Map<String, dynamic>>[];
    for (var index = 0; index < widget.listing.variants.length; index += 1) {
      final variant = widget.listing.variants[index];
      final price = double.tryParse(variantPriceControllers[index].text.trim());
      final quantity = int.tryParse(
        variantQuantityControllers[index].text.trim(),
      );
      if (price == null || price <= 0 || quantity == null || quantity < 0) {
        showSnack(context, 'Enter valid price and quantity for every variant.');
        return;
      }
      variants.add(
        variant.toInventoryJson(nextPrice: price, nextQuantity: quantity),
      );
    }
    final totalQuantity = variants.fold<int>(
      0,
      (total, variant) => total + intValue(variant['quantity']),
    );
    final lowestPrice = variants
        .map((variant) => numberValue(variant['price']))
        .reduce(min);
    Navigator.of(context).pop(
      SellerInventoryUpdate(
        lowestPrice: lowestPrice,
        totalQuantity: totalQuantity,
        variants: variants,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final listing = widget.listing;
    return AlertDialog(
      title: const Text('Inventory'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              listing.title,
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 12),
            if (listing.variants.isEmpty) ...[
              TextField(
                controller: priceController,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Price',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: quantityController,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Quantity',
                  border: OutlineInputBorder(),
                ),
              ),
            ] else ...[
              ...listing.variants.asMap().entries.map((entry) {
                final index = entry.key;
                final variant = entry.value;
                return Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        variant.label.isEmpty
                            ? 'Variant ${index + 1}'
                            : variant.label,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: variantPriceControllers[index],
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(
                                labelText: 'Price',
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: TextField(
                              controller: variantQuantityControllers[index],
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(
                                labelText: 'Quantity',
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                );
              }),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton.icon(
          onPressed: _save,
          icon: const Icon(Icons.save_outlined),
          label: const Text('Save inventory'),
        ),
      ],
    );
  }
}

class SellerListingVariantDraft {
  SellerListingVariantDraft({
    this.id = '',
    this.size = '',
    this.color = '',
    this.price = '',
    this.quantity = '',
  });

  String id;
  String size;
  String color;
  String price;
  String quantity;

  Map<String, String> get optionValues => {
    if (size.trim().isNotEmpty) 'Size': size.trim(),
    if (color.trim().isNotEmpty) 'Color': color.trim(),
  };
}

class SellerListingEditor extends StatefulWidget {
  const SellerListingEditor({
    required this.listing,
    required this.onCancel,
    required this.onSaved,
    super.key,
  });

  final Listing? listing;
  final VoidCallback onCancel;
  final VoidCallback onSaved;

  @override
  State<SellerListingEditor> createState() => _SellerListingEditorState();
}

class _SellerListingEditorState extends State<SellerListingEditor> {
  final api = EcommerceApiClient();
  final titleController = TextEditingController();
  final priceController = TextEditingController();
  final quantityController = TextEditingController();
  final postageController = TextEditingController();
  final descriptionController = TextEditingController();
  final shippingController = TextEditingController();
  final locationController = TextEditingController();
  final imageUrls = <String>[];
  final mediumImageUrls = <String>[];
  final thumbnailImageUrls = <String>[];
  final imageFiles = <XFile>[];
  final variantRows = <SellerListingVariantDraft>[];
  bool variantsEnabled = false;
  bool freePostage = true;
  bool saving = false;
  String category = 'Electronics';
  String productType = 'electronics-gadgets';
  String condition = 'New';
  String status = 'active';

  bool get isEditing => widget.listing != null;

  @override
  void initState() {
    super.initState();
    final listing = widget.listing;
    if (listing != null) {
      titleController.text = listing.title;
      priceController.text = listing.price.toStringAsFixed(2);
      quantityController.text = '${listing.quantity}';
      postageController.text = listing.postageCost.toStringAsFixed(2);
      descriptionController.text = listing.description;
      shippingController.text = listing.shipping;
      locationController.text = listing.location;
      imageUrls.addAll(listing.imageUrls);
      mediumImageUrls.addAll(listing.mediumImageUrls);
      thumbnailImageUrls.addAll(listing.thumbnailImageUrls);
      variantsEnabled = listing.variants.isNotEmpty;
      freePostage = listing.postageCost <= 0;
      category = mobileSellerCategories.contains(listing.category)
          ? listing.category
          : 'Electronics';
      productType =
          mobileProductTypeItems(
            category,
          ).any((item) => item.value == listing.coverStyle)
          ? listing.coverStyle
          : defaultMobileProductType(category);
      condition = mobileSellerConditions.contains(listing.condition)
          ? listing.condition
          : 'New';
      status = listing.status == 'draft' || listing.status == 'sold'
          ? listing.status
          : 'active';
      variantRows.addAll(
        listing.variants.map(
          (variant) => SellerListingVariantDraft(
            id: variant.id,
            size: variant.optionValues['Size'] ?? '',
            color: variant.optionValues['Color'] ?? '',
            price: (variant.price ?? listing.price).toStringAsFixed(2),
            quantity: '${variant.quantity}',
          ),
        ),
      );
    } else {
      shippingController.text = 'Dispatches within 2 business days';
      postageController.text = '0.00';
      _loadSellerLocation();
    }
    if (variantRows.isEmpty) _addVariantRow();
  }

  @override
  void dispose() {
    titleController.dispose();
    priceController.dispose();
    quantityController.dispose();
    postageController.dispose();
    descriptionController.dispose();
    shippingController.dispose();
    locationController.dispose();
    super.dispose();
  }

  Future<void> _loadSellerLocation() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    final profile = await userProfileData(user);
    if (!mounted || locationController.text.trim().isNotEmpty) return;
    locationController.text = stringValue(profile['location'], '');
  }

  void _addVariantRow() {
    variantRows.add(SellerListingVariantDraft(quantity: '1'));
  }

  Future<void> _pickImages() async {
    final remaining =
        AppConfig.maxListingPhotos - imageUrls.length - imageFiles.length;
    if (remaining <= 0) {
      showSnack(
        context,
        'You can add up to ${AppConfig.maxListingPhotos} photos.',
      );
      return;
    }
    final picked = await ImagePicker().pickMultiImage(
      maxWidth: 1600,
      imageQuality: 84,
    );
    if (picked.isEmpty) return;
    setState(() {
      imageFiles.addAll(picked.take(remaining));
    });
  }

  void _removeExistingImage(String url) => setState(() {
    final index = imageUrls.indexOf(url);
    imageUrls.remove(url);
    if (index >= 0 && index < mediumImageUrls.length) {
      mediumImageUrls.removeAt(index);
    }
    if (index >= 0 && index < thumbnailImageUrls.length) {
      thumbnailImageUrls.removeAt(index);
    }
  });
  void _removePickedImage(XFile file) =>
      setState(() => imageFiles.remove(file));

  Future<Map<String, List<String>>> _uploadPickedImages(
    User user,
    String slug,
  ) async {
    final uploaded = <String>[];
    final medium = <String>[];
    final thumbnails = <String>[];
    for (var index = 0; index < imageFiles.length; index += 1) {
      final image = imageFiles[index];
      final bytes = await image.readAsBytes();
      final contentType = image.mimeType ?? 'image/jpeg';
      if (!isAllowedImageUpload(
        bytes: bytes.length,
        contentType: contentType,
        maxBytes: AppConfig.listingUploadMaxBytes,
      )) {
        throw Exception('Listing photos must be image files up to 8 MB.');
      }
      final mediumVariant = await resizedMobileImageVariant(
        bytes,
        contentType,
        maxDimension: 820,
      );
      final thumbnailVariant = await resizedMobileImageVariant(
        bytes,
        contentType,
        maxDimension: 260,
      );
      final extension = imageExtensionForContentType(contentType);
      final timestamp = DateTime.now().millisecondsSinceEpoch;
      final basePath =
          'listing-images/${user.uid}/$slug-mobile-${index + 1}-$timestamp';
      final imageRef = FirebaseStorage.instance.ref(
        '$basePath-large.$extension',
      );
      final mediumRef = FirebaseStorage.instance.ref(
        '$basePath-medium.${mediumVariant.extension}',
      );
      final thumbnailRef = FirebaseStorage.instance.ref(
        '$basePath-thumbnail.${thumbnailVariant.extension}',
      );
      await Future.wait([
        imageRef.putData(bytes, SettableMetadata(contentType: contentType)),
        mediumRef.putData(
          mediumVariant.bytes,
          SettableMetadata(contentType: mediumVariant.contentType),
        ),
        thumbnailRef.putData(
          thumbnailVariant.bytes,
          SettableMetadata(contentType: thumbnailVariant.contentType),
        ),
      ]);
      uploaded.add(await imageRef.getDownloadURL());
      medium.add(await mediumRef.getDownloadURL());
      thumbnails.add(await thumbnailRef.getDownloadURL());
    }
    return {
      'imageUrls': uploaded,
      'mediumImageUrls': medium,
      'thumbnailImageUrls': thumbnails,
    };
  }

  Future<void> _deleteUploadedImages(List<String> urls) async {
    await Future.wait(
      urls.map((url) async {
        try {
          await FirebaseStorage.instance.refFromURL(url).delete();
        } catch (_) {
          // Best-effort cleanup for photos uploaded before a listing save failed.
        }
      }),
    );
  }

  List<Map<String, dynamic>> _variantPayload(double fallbackPrice) {
    if (!variantsEnabled) return const <Map<String, dynamic>>[];
    return variantRows
        .map((row) {
          final options = row.optionValues;
          final price = double.tryParse(row.price.trim());
          final quantity = int.tryParse(row.quantity.trim());
          if (options.isEmpty ||
              price == null ||
              price < 0 ||
              quantity == null ||
              quantity < 0) {
            return null;
          }
          final id = row.id.trim().isNotEmpty
              ? row.id.trim()
              : options.values
                    .join('-')
                    .toLowerCase()
                    .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
                    .replaceAll(RegExp(r'^-+|-+$'), '');
          return {
            'id': id.isEmpty
                ? 'variant-${DateTime.now().millisecondsSinceEpoch}'
                : id,
            'optionValues': options,
            'price': price,
            'quantity': quantity,
            'status': quantity > 0 ? 'active' : 'out_of_stock',
            'imageUrl': '',
          };
        })
        .whereType<Map<String, dynamic>>()
        .toList();
  }

  Future<void> _save() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      showSnack(context, 'Sign in from Profile first.');
      return;
    }
    final profile = await userProfileData(user);
    if (!mounted) return;
    if (!hasMobileSellerAccess(profile)) {
      showSnack(context, 'Seller access is required.');
      return;
    }
    final title = titleController.text.trim();
    final description = descriptionController.text.trim();
    final shipping = shippingController.text.trim();
    final location = locationController.text.trim();
    final postageCost = freePostage
        ? 0.0
        : double.tryParse(postageController.text.trim());
    final basePrice = double.tryParse(priceController.text.trim());
    final baseQuantity = int.tryParse(quantityController.text.trim());
    if (title.isEmpty ||
        description.isEmpty ||
        shipping.isEmpty ||
        location.isEmpty) {
      showSnack(context, 'Fill in title, description, shipping, and location.');
      return;
    }
    if (postageCost == null || postageCost < 0) {
      showSnack(context, 'Enter a valid postage cost.');
      return;
    }
    if (!variantsEnabled &&
        (basePrice == null ||
            basePrice < 0 ||
            baseQuantity == null ||
            baseQuantity < 0)) {
      showSnack(context, 'Enter a valid price and quantity.');
      return;
    }

    final slug = widget.listing?.slug ?? buildMobileListingSlug(title);
    setState(() => saving = true);
    var uploadedImageGroups = const <String, List<String>>{};
    try {
      uploadedImageGroups = await _uploadPickedImages(user, slug);
      final uploadedUrls = uploadedImageGroups['imageUrls'] ?? const <String>[];
      final uploadedMediumUrls =
          uploadedImageGroups['mediumImageUrls'] ?? const <String>[];
      final uploadedThumbnailUrls =
          uploadedImageGroups['thumbnailImageUrls'] ?? const <String>[];
      final nextImageUrls = [
        ...imageUrls,
        ...uploadedUrls,
      ].take(AppConfig.maxListingPhotos).toList();
      final nextMediumImageUrls = [
        ...imageUrls.asMap().entries.map(
          (entry) => entry.key < mediumImageUrls.length
              ? mediumImageUrls[entry.key]
              : entry.value,
        ),
        ...uploadedMediumUrls,
      ].take(nextImageUrls.length).toList();
      final nextThumbnailImageUrls = [
        ...imageUrls.asMap().entries.map(
          (entry) => entry.key < thumbnailImageUrls.length
              ? thumbnailImageUrls[entry.key]
              : entry.key < mediumImageUrls.length
              ? mediumImageUrls[entry.key]
              : entry.value,
        ),
        ...uploadedThumbnailUrls,
      ].take(nextImageUrls.length).toList();
      final variants = _variantPayload(basePrice ?? 0);
      if (variantsEnabled && variants.isEmpty) {
        throw Exception('Add at least one valid size or color variant.');
      }
      final listingPrice = variantsEnabled
          ? variants.map((variant) => numberValue(variant['price'])).reduce(min)
          : basePrice ?? 0;
      final listingQuantity = variantsEnabled
          ? variants.fold<int>(
              0,
              (total, variant) => total + intValue(variant['quantity']),
            )
          : baseQuantity ?? 0;
      if (listingQuantity < 1 && status == 'active') {
        throw Exception('Active listings need at least 1 item available.');
      }
      final sellerName = profileDisplayName(user, profile);
      final payload = {
        'title': title,
        'slug': slug,
        'category': category,
        'condition': condition,
        'price': listingPrice,
        'quantity': listingQuantity,
        'sellerId': user.uid,
        'sellerEmail': profileEmail(user, profile),
        'sellerName': sellerName,
        'sellerHandle': stringValue(
          profile['handle'],
          user.email?.split('@').first ?? 'seller',
        ),
        'sellerRating': 5,
        'sellerLocation': location,
        'location': location,
        'description': description,
        'itemSpecifics': const <String>[],
        'shipping': shipping,
        'postageCost': postageCost,
        'status': listingQuantity > 0
            ? status
            : status == 'draft'
            ? 'draft'
            : 'sold',
        'moderationState': 'clear',
        'moderationNote': '',
        'moderationAppealNote': '',
        'coverStyle': productType,
        'colors': const <String>['#111111', '#2563eb'],
        'primaryImageUrl': nextImageUrls.isNotEmpty ? nextImageUrls.first : '',
        'imageUrls': nextImageUrls,
        'mediumImageUrls': nextMediumImageUrls,
        'thumbnailImageUrls': nextThumbnailImageUrls,
        'imageRotations': nextImageUrls.map((_) => 0).toList(),
        'variantOptions': variantsEnabled
            ? [
                if (variantRows.any((row) => row.size.trim().isNotEmpty))
                  {
                    'name': 'Size',
                    'values': variantRows
                        .map((row) => row.size.trim())
                        .where((value) => value.isNotEmpty)
                        .toSet()
                        .toList(),
                  },
                if (variantRows.any((row) => row.color.trim().isNotEmpty))
                  {
                    'name': 'Color',
                    'values': variantRows
                        .map((row) => row.color.trim())
                        .where((value) => value.isNotEmpty)
                        .toSet()
                        .toList(),
                  },
              ]
            : const <Map<String, dynamic>>[],
        'variants': variants,
      };
      final listing = widget.listing;
      await api.post(
        '/api/listings',
        user: user,
        body: {
          'action': listing == null ? 'create' : 'update',
          if (listing != null) 'listingId': listing.id,
          'listing': payload,
        },
      );
      if (mounted) widget.onSaved();
    } catch (error) {
      await _deleteUploadedImages([
        ...?uploadedImageGroups['imageUrls'],
        ...?uploadedImageGroups['mediumImageUrls'],
        ...?uploadedImageGroups['thumbnailImageUrls'],
      ]);
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final productTypeItems = mobileProductTypeItems(category);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            IconButton(
              onPressed: saving ? null : widget.onCancel,
              icon: const Icon(Icons.arrow_back),
              tooltip: 'Back',
            ),
            Expanded(
              child: Text(
                isEditing ? 'Edit listing' : 'Create listing',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
            ),
            FilledButton.icon(
              onPressed: saving ? null : _save,
              icon: Icon(
                isEditing ? Icons.save_outlined : Icons.publish_outlined,
              ),
              label: Text(
                saving
                    ? 'Saving...'
                    : isEditing
                    ? 'Save'
                    : 'Publish',
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        _SellerTextField(controller: titleController, label: 'Product title'),
        Row(
          children: [
            Expanded(
              child: DropdownButtonFormField<String>(
                isExpanded: true,
                selectedItemBuilder: (context) => mobileSellerCategories
                    .map(
                      (value) => Text(
                        value,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    )
                    .toList(),
                // ignore: deprecated_member_use
                value: category,
                decoration: const InputDecoration(
                  labelText: 'Category',
                  border: OutlineInputBorder(),
                ),
                items: mobileSellerCategories
                    .map(
                      (value) => DropdownMenuItem(
                        value: value,
                        child: Text(
                          value,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    )
                    .toList(),
                onChanged: saving
                    ? null
                    : (value) => setState(() {
                        category = value ?? 'Electronics';
                        productType = defaultMobileProductType(category);
                      }),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: DropdownButtonFormField<String>(
                isExpanded: true,
                selectedItemBuilder: (context) => productTypeItems
                    .map(
                      (item) => DefaultTextStyle.merge(
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        child: item.child,
                      ),
                    )
                    .toList(),
                // ignore: deprecated_member_use
                value: productTypeItems.any((item) => item.value == productType)
                    ? productType
                    : productTypeItems.first.value,
                decoration: const InputDecoration(
                  labelText: 'Product type',
                  border: OutlineInputBorder(),
                ),
                items: productTypeItems,
                onChanged: saving
                    ? null
                    : (value) =>
                          setState(() => productType = value ?? productType),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          // ignore: deprecated_member_use
          value: condition,
          decoration: const InputDecoration(
            labelText: 'Condition',
            border: OutlineInputBorder(),
          ),
          items: mobileSellerConditions
              .map(
                (value) => DropdownMenuItem(value: value, child: Text(value)),
              )
              .toList(),
          onChanged: saving
              ? null
              : (value) => setState(() => condition = value ?? 'New'),
        ),
        const SizedBox(height: 12),
        SwitchListTile(
          value: variantsEnabled,
          onChanged: saving
              ? null
              : (value) => setState(() => variantsEnabled = value),
          title: const Text('Product has variants'),
          subtitle: const Text(
            'Use size and color rows with separate price and quantity.',
          ),
        ),
        if (!variantsEnabled) ...[
          Row(
            children: [
              Expanded(
                child: _SellerTextField(
                  controller: priceController,
                  label: 'Price',
                  keyboardType: TextInputType.number,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _SellerTextField(
                  controller: quantityController,
                  label: 'Quantity',
                  keyboardType: TextInputType.number,
                ),
              ),
            ],
          ),
        ] else ...[
          ...variantRows.asMap().entries.map((entry) {
            final index = entry.key;
            final row = entry.value;
            return SellerVariantRowEditor(
              row: row,
              canRemove: variantRows.length > 1,
              onChanged: () => setState(() {}),
              onRemove: () => setState(() => variantRows.removeAt(index)),
            );
          }),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              onPressed: saving ? null : () => setState(_addVariantRow),
              icon: const Icon(Icons.add_outlined),
              label: const Text('Add variant'),
            ),
          ),
        ],
        const SizedBox(height: 12),
        SwitchListTile(
          value: freePostage,
          onChanged: saving
              ? null
              : (value) => setState(() => freePostage = value),
          title: const Text('Free postage'),
        ),
        if (!freePostage)
          _SellerTextField(
            controller: postageController,
            label: 'Postage cost',
            keyboardType: TextInputType.number,
          ),
        _SellerTextField(controller: locationController, label: 'Location'),
        _SellerTextField(
          controller: shippingController,
          label: 'Shipping notes',
        ),
        _SellerTextField(
          controller: descriptionController,
          label: 'Description',
          minLines: 4,
        ),
        const SizedBox(height: 12),
        Text('Photos', style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            ...imageUrls.map(
              (url) => SellerImageThumb(
                url: url,
                onRemove: () => _removeExistingImage(url),
              ),
            ),
            ...imageFiles.map(
              (file) => SellerImageFileThumb(
                file: file,
                onRemove: () => _removePickedImage(file),
              ),
            ),
            OutlinedButton.icon(
              onPressed: saving ? null : _pickImages,
              icon: const Icon(Icons.photo_library_outlined),
              label: const Text('Add photos'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          // ignore: deprecated_member_use
          value: status,
          decoration: const InputDecoration(
            labelText: 'Status',
            border: OutlineInputBorder(),
          ),
          items: const [
            DropdownMenuItem(value: 'active', child: Text('Active')),
            DropdownMenuItem(value: 'draft', child: Text('Draft')),
            DropdownMenuItem(value: 'sold', child: Text('Sold')),
          ],
          onChanged: saving
              ? null
              : (value) => setState(() => status = value ?? 'active'),
        ),
      ],
    );
  }
}

class _SellerTextField extends StatelessWidget {
  const _SellerTextField({
    required this.controller,
    required this.label,
    this.keyboardType,
    this.minLines = 1,
  });

  final TextEditingController controller;
  final String label;
  final TextInputType? keyboardType;
  final int minLines;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: TextField(
        controller: controller,
        keyboardType: keyboardType,
        minLines: minLines,
        maxLines: minLines == 1 ? 1 : 6,
        decoration: InputDecoration(
          labelText: label,
          border: const OutlineInputBorder(),
        ),
      ),
    );
  }
}

class SellerVariantRowEditor extends StatelessWidget {
  const SellerVariantRowEditor({
    required this.row,
    required this.canRemove,
    required this.onChanged,
    required this.onRemove,
    super.key,
  });

  final SellerListingVariantDraft row;
  final bool canRemove;
  final VoidCallback onChanged;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: row.size,
                    decoration: const InputDecoration(
                      labelText: 'Size',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (value) {
                      row.size = value;
                      onChanged();
                    },
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextFormField(
                    initialValue: row.color,
                    decoration: const InputDecoration(
                      labelText: 'Color',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (value) {
                      row.color = value;
                      onChanged();
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    initialValue: row.price,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Price',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (value) => row.price = value,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextFormField(
                    initialValue: row.quantity,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Quantity',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (value) => row.quantity = value,
                  ),
                ),
                IconButton(
                  onPressed: canRemove ? onRemove : null,
                  icon: const Icon(Icons.delete_outline),
                  tooltip: 'Remove variant',
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class SellerImageThumb extends StatelessWidget {
  const SellerImageThumb({
    required this.url,
    required this.onRemove,
    super.key,
  });

  final String url;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        ListingImage(url: url, size: 84),
        Positioned(
          top: 0,
          right: 0,
          child: IconButton.filledTonal(
            onPressed: onRemove,
            icon: const Icon(Icons.close, size: 16),
            tooltip: 'Remove photo',
          ),
        ),
      ],
    );
  }
}

class SellerImageFileThumb extends StatelessWidget {
  const SellerImageFileThumb({
    required this.file,
    required this.onRemove,
    super.key,
  });

  final XFile file;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: Image.file(
            File(file.path),
            width: 84,
            height: 84,
            fit: BoxFit.cover,
          ),
        ),
        Positioned(
          top: 0,
          right: 0,
          child: IconButton.filledTonal(
            onPressed: onRemove,
            icon: const Icon(Icons.close, size: 16),
            tooltip: 'Remove photo',
          ),
        ),
      ],
    );
  }
}

String buildMobileListingSlug(String title) {
  final base = title
      .toLowerCase()
      .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
      .replaceAll(RegExp(r'^-+|-+$'), '');
  final suffix = DateTime.now().millisecondsSinceEpoch.toRadixString(36);
  return '${base.isEmpty ? 'listing' : base}-$suffix';
}

class SellerReturnsScreen extends StatefulWidget {
  const SellerReturnsScreen({super.key});

  static final targetReturnNotifier = ValueNotifier<String>('');

  @override
  State<SellerReturnsScreen> createState() => _SellerReturnsScreenState();
}

class _SellerReturnsScreenState extends State<SellerReturnsScreen> {
  final api = EcommerceApiClient();
  Future<List<SellerReturnRequest>>? returnsFuture;
  String futureUserId = '';
  String pendingActionId = '';
  String targetReturnId = '';
  int currentPage = 0;

  @override
  void initState() {
    super.initState();
    SellerReturnsScreen.targetReturnNotifier.addListener(_handleTargetReturn);
  }

  @override
  void dispose() {
    SellerReturnsScreen.targetReturnNotifier.removeListener(
      _handleTargetReturn,
    );
    super.dispose();
  }

  void _handleTargetReturn() {
    final id = SellerReturnsScreen.targetReturnNotifier.value;
    if (id.isEmpty) return;
    SellerReturnsScreen.targetReturnNotifier.value = '';
    setState(() {
      targetReturnId = id;
      currentPage = 0;
    });
  }

  Future<List<SellerReturnRequest>> _loadReturns(User user) async {
    final result = await api.get('/api/returns', user: user);
    final rows = result['requests'];
    if (rows is! List) return const <SellerReturnRequest>[];
    return rows
        .whereType<Map>()
        .map(
          (row) => SellerReturnRequest.fromMap(Map<String, dynamic>.from(row)),
        )
        .toList()
      ..sort((left, right) => left.status.compareTo(right.status));
  }

  Future<List<SellerReturnRequest>> _futureFor(User user) {
    if (futureUserId != user.uid || returnsFuture == null) {
      futureUserId = user.uid;
      returnsFuture = _loadReturns(user);
      currentPage = 0;
    }
    return returnsFuture!;
  }

  void _refresh(User user) {
    setState(() {
      futureUserId = user.uid;
      returnsFuture = _loadReturns(user);
    });
  }

  Future<void> _updateReturn(
    User user,
    SellerReturnRequest request,
    String action, {
    String returnInstructions = '',
    String refundReference = '',
  }) async {
    setState(() => pendingActionId = '${request.id}:$action');
    try {
      await api.patch(
        '/api/returns',
        user: user,
        body: {
          'action': action,
          'returnRequestId': request.id,
          'returnInstructions': returnInstructions,
          'refundReference': refundReference,
        },
      );
      if (mounted) {
        showSnack(
          context,
          action == 'approve'
              ? 'Return approved.'
              : action == 'decline'
              ? 'Return declined.'
              : action == 'mark_received'
              ? 'Return marked received.'
              : 'Refund recorded and return closed.',
        );
        _refresh(user);
      }
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingActionId = '');
    }
  }

  Future<void> _approve(User user, SellerReturnRequest request) async {
    final instructions = await showDialog<String>(
      context: context,
      builder: (context) => SellerTextInputDialog(
        title: 'Approve return',
        label: 'Return instructions',
        initialValue: request.returnInstructions.isNotEmpty
            ? request.returnInstructions
            : 'Please post the item back in its original packaging and include the order number.',
        minLines: 4,
        icon: Icons.assignment_return_outlined,
        actionLabel: 'Approve',
      ),
    );
    if (instructions == null) return;
    await _updateReturn(
      user,
      request,
      'approve',
      returnInstructions: instructions.trim(),
    );
  }

  Future<void> _recordRefund(User user, SellerReturnRequest request) async {
    final reference = await showDialog<String>(
      context: context,
      builder: (context) => SellerTextInputDialog(
        title: 'Record refund',
        label: 'Refund reference',
        initialValue: request.refundReference,
        icon: Icons.currency_exchange_outlined,
        actionLabel: 'Record refund',
      ),
    );
    if (reference == null) return;
    await _updateReturn(
      user,
      request,
      'issue_refund',
      refundReference: reference.trim(),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AuthGate(
      builder: (user) => FutureBuilder<List<SellerReturnRequest>>(
        future: _futureFor(user),
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return RetryEmptyState(
              icon: Icons.error_outline,
              title: 'Returns unavailable',
              message: cleanError(snapshot.error!),
              onRetry: () => _refresh(user),
            );
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final requests = [...snapshot.data!];
          if (targetReturnId.isNotEmpty) {
            requests.sort((left, right) {
              final leftMatch =
                  left.id == targetReturnId ||
                  left.sellerOrderId == targetReturnId;
              final rightMatch =
                  right.id == targetReturnId ||
                  right.sellerOrderId == targetReturnId;
              if (leftMatch && !rightMatch) return -1;
              if (!leftMatch && rightMatch) return 1;
              return left.status.compareTo(right.status);
            });
          }
          if (requests.isEmpty) {
            return const EmptyState(
              icon: Icons.assignment_return_outlined,
              title: 'No return requests',
              message: 'Buyer return requests will appear here.',
            );
          }
          final totalPages = mobileTotalPages(requests.length);
          final selectedPage = clampedMobilePage(currentPage, requests.length);
          if (selectedPage != currentPage) currentPage = selectedPage;
          final pageStart = selectedPage * mobileListPageSize;
          final pageEnd = (pageStart + mobileListPageSize)
              .clamp(0, requests.length)
              .toInt();
          final pageRequests = requests.sublist(pageStart, pageEnd);
          return RefreshIndicator(
            onRefresh: () async => _refresh(user),
            child: ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount:
                  pageRequests.length +
                  (requests.length > mobileListPageSize ? 1 : 0),
              separatorBuilder: (_, __) => const SizedBox(height: 12),
              itemBuilder: (context, index) {
                if (index >= pageRequests.length) {
                  return MobilePaginationControls(
                    currentPage: selectedPage,
                    totalPages: totalPages,
                    startItem: pageStart + 1,
                    endItem: pageEnd,
                    totalItems: requests.length,
                    onPrevious: selectedPage == 0
                        ? null
                        : () => setState(() => currentPage = selectedPage - 1),
                    onNext: selectedPage >= totalPages - 1
                        ? null
                        : () => setState(() => currentPage = selectedPage + 1),
                  );
                }
                final request = pageRequests[index];
                return SellerReturnCard(
                  request: request,
                  busyActionId: pendingActionId,
                  onApprove: () => _approve(user, request),
                  onDecline: () => _updateReturn(user, request, 'decline'),
                  onMarkReceived: () =>
                      _updateReturn(user, request, 'mark_received'),
                  onRecordRefund: () => _recordRefund(user, request),
                );
              },
            ),
          );
        },
      ),
    );
  }
}

class SellerReturnCard extends StatelessWidget {
  const SellerReturnCard({
    required this.request,
    required this.busyActionId,
    required this.onApprove,
    required this.onDecline,
    required this.onMarkReceived,
    required this.onRecordRefund,
    super.key,
  });

  final SellerReturnRequest request;
  final String busyActionId;
  final VoidCallback onApprove;
  final VoidCallback onDecline;
  final VoidCallback onMarkReceived;
  final VoidCallback onRecordRefund;

  bool _busy(String action) => busyActionId == '${request.id}:$action';

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    request.itemTitle,
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                OrderStatusChip(
                  icon: Icons.assignment_return_outlined,
                  label: returnStatusLabel(request.status),
                  tone: request.status,
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text('${request.buyerLabel} · Order ${shortId(request.orderId)}'),
            const Divider(height: 24),
            Text('Reason: ${request.reason}'),
            if (request.details.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(request.details),
            ],
            if (request.returnInstructions.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('Instructions: ${request.returnInstructions}'),
            ],
            if (request.returnTrackingNumber.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('Return tracking: ${request.returnTrackingNumber}'),
            ],
            if (request.refundReference.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('Refund: ${request.refundReference}'),
            ],
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (request.status == 'requested') ...[
                  FilledButton.icon(
                    onPressed: busyActionId.isEmpty ? onApprove : null,
                    icon: const Icon(Icons.check_circle_outline),
                    label: Text(_busy('approve') ? 'Approving...' : 'Approve'),
                  ),
                  TextButton.icon(
                    onPressed: busyActionId.isEmpty ? onDecline : null,
                    icon: const Icon(Icons.block_outlined),
                    label: Text(_busy('decline') ? 'Declining...' : 'Decline'),
                  ),
                ],
                if (request.status == 'approved' ||
                    request.status == 'in_transit')
                  FilledButton.icon(
                    onPressed: busyActionId.isEmpty ? onMarkReceived : null,
                    icon: const Icon(Icons.inventory_outlined),
                    label: Text(
                      _busy('mark_received') ? 'Saving...' : 'Mark received',
                    ),
                  ),
                if (request.status == 'received')
                  FilledButton.icon(
                    onPressed: busyActionId.isEmpty ? onRecordRefund : null,
                    icon: const Icon(Icons.currency_exchange_outlined),
                    label: Text(
                      _busy('issue_refund') ? 'Closing...' : 'Record refund',
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class SellerTextInputDialog extends StatefulWidget {
  const SellerTextInputDialog({
    required this.title,
    required this.label,
    required this.icon,
    required this.actionLabel,
    this.initialValue = '',
    this.minLines = 1,
    super.key,
  });

  final String title;
  final String label;
  final String initialValue;
  final int minLines;
  final IconData icon;
  final String actionLabel;

  @override
  State<SellerTextInputDialog> createState() => _SellerTextInputDialogState();
}

class _SellerTextInputDialogState extends State<SellerTextInputDialog> {
  late final TextEditingController controller;

  @override
  void initState() {
    super.initState();
    controller = TextEditingController(text: widget.initialValue);
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.title),
      content: TextField(
        controller: controller,
        autofocus: true,
        minLines: widget.minLines,
        maxLines: widget.minLines == 1 ? 1 : 6,
        decoration: InputDecoration(
          labelText: widget.label,
          border: const OutlineInputBorder(),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton.icon(
          onPressed: () => Navigator.of(context).pop(controller.text),
          icon: Icon(widget.icon),
          label: Text(widget.actionLabel),
        ),
      ],
    );
  }
}
