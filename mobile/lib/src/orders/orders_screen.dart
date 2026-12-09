import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../api/ecommerce_api_client.dart';
import '../app_config.dart';
import '../auth/profile_helpers.dart';
import '../cart/cart_widgets.dart';
import '../checkout/checkout_links.dart';
import '../listing/listing_detail.dart';
import '../models/mobile_models.dart';
import '../orders/order_widgets.dart';
import '../widgets/common_widgets.dart';

class OrdersScreen extends StatefulWidget {
  const OrdersScreen({super.key});

  static final targetOrderNotifier = ValueNotifier<String>('');

  static final paymentReturnNotifier = ValueNotifier<OrderPaymentReturnEvent?>(
    null,
  );

  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  final api = EcommerceApiClient();
  final paymentSessionsByOrderId = <String, String>{};
  String pendingPaymentOrderId = '';
  String paymentConfirmationErrorOrderId = '';
  String paymentConfirmationErrorMessage = '';
  String recentlyConfirmedOrderId = '';
  String pendingReturnId = '';
  String pendingReturnTrackingId = '';
  String pendingMessageSegmentId = '';
  int currentPage = 0;
  String targetOrderId = '';
  BuyerOrder? selectedOrder;
  int refreshNonce = 0;

  Future<void> _refreshOrders(User user) async {
    try {
      await Future.wait([
        FirebaseFirestore.instance
            .collection('orders')
            .where('userId', isEqualTo: user.uid)
            .get(),
        FirebaseFirestore.instance
            .collection('sellerOrders')
            .where('buyerId', isEqualTo: user.uid)
            .get(),
      ]);
    } finally {
      if (mounted) setState(() => refreshNonce++);
    }
  }

  void _retryOrders() => setState(() => refreshNonce++);

  @override
  void initState() {
    super.initState();
    OrdersScreen.paymentReturnNotifier.addListener(_handlePaymentReturn);
    OrdersScreen.targetOrderNotifier.addListener(_handleTargetOrder);
  }

  @override
  void dispose() {
    OrdersScreen.paymentReturnNotifier.removeListener(_handlePaymentReturn);
    OrdersScreen.targetOrderNotifier.removeListener(_handleTargetOrder);
    super.dispose();
  }

  void _handleTargetOrder() {
    final orderId = OrdersScreen.targetOrderNotifier.value;
    if (orderId.isEmpty) return;
    OrdersScreen.targetOrderNotifier.value = '';
    setState(() => targetOrderId = orderId);
  }

  Future<void> _handlePaymentReturn() async {
    final event = OrdersScreen.paymentReturnNotifier.value;
    if (event == null || event.orderId.isEmpty || event.sessionId.isEmpty) {
      return;
    }
    OrdersScreen.paymentReturnNotifier.value = null;
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      if (mounted) showSnack(context, 'Sign in to check payment status.');
      return;
    }
    if (mounted) {
      setState(() {
        pendingPaymentOrderId = event.orderId;
        paymentSessionsByOrderId[event.orderId] = event.sessionId;
        paymentConfirmationErrorOrderId = '';
        paymentConfirmationErrorMessage = '';
      });
    }
    try {
      await api.post(
        '/api/orders',
        user: user,
        body: {
          'action': 'mark_paid',
          'orderId': event.orderId,
          'stripeCheckoutSessionId': event.sessionId,
        },
      );
      if (mounted) {
        setState(() {
          paymentSessionsByOrderId.remove(event.orderId);
          paymentConfirmationErrorOrderId = '';
          paymentConfirmationErrorMessage = '';
          recentlyConfirmedOrderId = event.orderId;
          targetOrderId = event.orderId;
          selectedOrder = null;
        });
      }
      if (mounted) {
        showSnack(context, 'Payment received. Opening your receipt...');
      }
    } catch (error) {
      final message = cleanError(error);
      if (mounted) {
        setState(() {
          paymentConfirmationErrorOrderId = event.orderId;
          paymentConfirmationErrorMessage = message;
          targetOrderId = event.orderId;
        });
      }
      if (mounted) showSnack(context, message);
    } finally {
      if (mounted) setState(() => pendingPaymentOrderId = '');
    }
  }

  Future<List<BuyerOrder>> _ordersWithSellerSegments(
    User user,
    List<BuyerOrder> orders,
  ) async {
    if (orders.isEmpty) return orders;
    final snapshot = await FirebaseFirestore.instance
        .collection('sellerOrders')
        .where('buyerId', isEqualTo: user.uid)
        .get();
    final segmentsByOrderId = <String, List<BuyerSellerOrderSegment>>{};
    for (final doc in snapshot.docs) {
      final segment = BuyerSellerOrderSegment.fromDoc(doc);
      if (segment.orderId.isEmpty) continue;
      segmentsByOrderId.putIfAbsent(segment.orderId, () => []).add(segment);
    }
    return orders
        .map(
          (order) => order.copyWith(
            sellerOrders: segmentsByOrderId[order.id] ?? const [],
          ),
        )
        .toList();
  }

  Future<void> _requestReturn(
    User user,
    BuyerSellerOrderSegment segment,
  ) async {
    final request = await showDialog<ReturnRequestInput>(
      context: context,
      builder: (context) => ReturnRequestDialog(segment: segment),
    );
    if (request == null) return;
    setState(() => pendingReturnId = segment.id);
    try {
      await api.post(
        '/api/returns',
        user: user,
        body: {
          'sellerOrderId': segment.id,
          'reason': request.reason,
          'details': request.details,
        },
      );
      if (mounted) showSnack(context, 'Return request sent to the seller.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingReturnId = '');
    }
  }

  Future<void> _addReturnTracking(
    User user,
    BuyerSellerOrderSegment segment,
  ) async {
    final trackingNumber = await showDialog<String>(
      context: context,
      builder: (context) => ReturnTrackingDialog(segment: segment),
    );
    if (trackingNumber == null || trackingNumber.trim().isEmpty) return;
    setState(() => pendingReturnTrackingId = segment.id);
    try {
      await api.patch(
        '/api/returns',
        user: user,
        body: {
          'action': 'add_tracking',
          'sellerOrderId': segment.id,
          'returnTrackingNumber': trackingNumber.trim(),
        },
      );
      if (mounted) showSnack(context, 'Return tracking submitted.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingReturnTrackingId = '');
    }
  }

  Future<void> _contactSellerForSegment(
    User user,
    BuyerSellerOrderSegment segment,
  ) async {
    var listingId = '';
    for (final item in segment.items) {
      if (item.listingId.isNotEmpty) {
        listingId = item.listingId;
        break;
      }
    }
    if (listingId.isEmpty) {
      showSnack(context, 'Seller messaging is unavailable for this order.');
      return;
    }
    setState(() => pendingMessageSegmentId = segment.id);
    try {
      final listingDoc = await FirebaseFirestore.instance
          .collection('listings')
          .doc(listingId)
          .get();
      if (!listingDoc.exists) {
        throw Exception('Listing could not be found.');
      }
      final listing = Listing.fromDoc(listingDoc);
      if (!mounted) return;
      if (listing.sellerId == user.uid) {
        showSnack(context, 'This is your listing.');
        return;
      }
      final message = await showDialog<String>(
        context: context,
        builder: (context) => ContactSellerDialog(listing: listing),
      );
      if (message == null || message.trim().isEmpty) return;
      final profile = await userProfileData(user);
      await api.post(
        '/api/messages',
        user: user,
        body: {
          'conversation': conversationPayloadForListing(listing, user, profile),
          'sender': senderPayload(user, profile),
          'body': message.trim(),
          'attachmentUrls': <String>[],
        },
      );
      if (mounted) showSnack(context, 'Message sent.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingMessageSegmentId = '');
    }
  }

  Future<void> _startOrderPayment(User user, BuyerOrder order) async {
    if (order.paymentStatus.toLowerCase() != 'pending') {
      showSnack(context, 'This order is already marked paid.');
      return;
    }
    setState(() {
      pendingPaymentOrderId = order.id;
      paymentConfirmationErrorOrderId = '';
      paymentConfirmationErrorMessage = '';
    });
    try {
      final result = await api.post(
        '/api/stripe/order-payment',
        user: user,
        body: {
          'orderId': order.id,
          'successUrl': mobileCheckoutSuccessUrl(
            flow: 'order',
            orderId: order.id,
          ),
          'cancelUrl': mobileCheckoutCancelUrl(
            flow: 'order',
            orderId: order.id,
          ),
        },
      );
      final url = mapValue(result, 'url');
      final sessionId = mapValue(result, 'id');
      if (url.isEmpty || sessionId.isEmpty) {
        throw Exception('Payment could not be started.');
      }
      setState(() => paymentSessionsByOrderId[order.id] = sessionId);
      await openExternalPaymentUrl(url);
      if (mounted) {
        showSnack(
          context,
          'Complete payment in Stripe. You will return here automatically.',
        );
      }
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => pendingPaymentOrderId = '');
    }
  }

  Future<void> _confirmOrderPayment(User user, BuyerOrder order) async {
    final sessionId = paymentSessionsByOrderId[order.id] ?? '';
    if (sessionId.isEmpty) {
      showSnack(context, 'Start payment first.');
      return;
    }
    setState(() {
      pendingPaymentOrderId = order.id;
      paymentConfirmationErrorOrderId = '';
      paymentConfirmationErrorMessage = '';
    });
    try {
      await api.post(
        '/api/orders',
        user: user,
        body: {
          'action': 'mark_paid',
          'orderId': order.id,
          'stripeCheckoutSessionId': sessionId,
        },
      );
      setState(() {
        paymentSessionsByOrderId.remove(order.id);
        paymentConfirmationErrorOrderId = '';
        paymentConfirmationErrorMessage = '';
        recentlyConfirmedOrderId = order.id;
        targetOrderId = order.id;
        selectedOrder = null;
      });
      if (mounted) {
        showSnack(context, 'Payment received. Opening your receipt...');
      }
    } catch (error) {
      final message = cleanError(error);
      if (mounted) {
        setState(() {
          paymentConfirmationErrorOrderId = order.id;
          paymentConfirmationErrorMessage = message;
        });
        showSnack(context, message);
      }
    } finally {
      if (mounted) setState(() => pendingPaymentOrderId = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthGate(
      builder: (user) => StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        key: ValueKey('buyer-orders-$refreshNonce'),
        stream: FirebaseFirestore.instance
            .collection('orders')
            .where('userId', isEqualTo: user.uid)
            .snapshots(),
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return RetryEmptyState(
              icon: Icons.wifi_off_outlined,
              title: 'Orders could not load',
              message: 'Check your connection and try again.',
              onRetry: _retryOrders,
            );
          }
          if (!snapshot.hasData) {
            return const LoadingSkeletonList(itemCount: 4);
          }
          final orders = snapshot.data!.docs.map(BuyerOrder.fromDoc).toList()
            ..sort(
              (left, right) => (right.createdAt ?? DateTime(0)).compareTo(
                left.createdAt ?? DateTime(0),
              ),
            );
          if (orders.isEmpty) {
            return RefreshableEmptyState(
              icon: Icons.receipt_long_outlined,
              title: 'No orders yet',
              message: 'Checkout orders will appear here.',
              onRefresh: () => _refreshOrders(user),
            );
          }
          return FutureBuilder<List<BuyerOrder>>(
            future: _ordersWithSellerSegments(user, orders),
            builder: (context, enrichedSnapshot) {
              if (enrichedSnapshot.hasError) {
                return RetryEmptyState(
                  icon: Icons.cloud_off_outlined,
                  title: 'Order details could not load',
                  message: 'Tracking and return details could not be fetched.',
                  onRetry: _retryOrders,
                );
              }
              if (!enrichedSnapshot.hasData) {
                return const LoadingSkeletonList(itemCount: 4);
              }
              final enrichedOrders = [...enrichedSnapshot.data!];
              if (targetOrderId.isNotEmpty) {
                BuyerOrder? targetOrder;
                for (final order in enrichedOrders) {
                  final isMatch =
                      order.id == targetOrderId ||
                      order.sellerOrders.any(
                        (segment) => segment.id == targetOrderId,
                      );
                  if (isMatch) {
                    targetOrder = order;
                    break;
                  }
                }
                if (targetOrder != null && selectedOrder == null) {
                  selectedOrder = targetOrder;
                  targetOrderId = '';
                } else {
                  enrichedOrders.sort((left, right) {
                    final leftMatch =
                        left.id == targetOrderId ||
                        left.sellerOrders.any(
                          (segment) => segment.id == targetOrderId,
                        );
                    final rightMatch =
                        right.id == targetOrderId ||
                        right.sellerOrders.any(
                          (segment) => segment.id == targetOrderId,
                        );
                    if (leftMatch && !rightMatch) return -1;
                    if (!leftMatch && rightMatch) return 1;
                    return (right.createdAt ?? DateTime(0)).compareTo(
                      left.createdAt ?? DateTime(0),
                    );
                  });
                }
              }
              BuyerOrder? currentSelection;
              if (selectedOrder != null) {
                for (final order in enrichedOrders) {
                  if (order.id == selectedOrder!.id) {
                    currentSelection = order;
                    break;
                  }
                }
                if (currentSelection == null) selectedOrder = null;
              }
              if (currentSelection != null) {
                return BuyerOrderDetailScreen(
                  order: currentSelection,
                  paymentInProgress:
                      pendingPaymentOrderId == currentSelection.id,
                  hasPendingPaymentSession: paymentSessionsByOrderId
                      .containsKey(currentSelection.id),
                  paymentError:
                      paymentConfirmationErrorOrderId == currentSelection.id
                      ? paymentConfirmationErrorMessage
                      : '',
                  showReceipt: recentlyConfirmedOrderId == currentSelection.id,
                  pendingReturnId: pendingReturnId,
                  pendingReturnTrackingId: pendingReturnTrackingId,
                  pendingMessageSegmentId: pendingMessageSegmentId,
                  onBack: () => setState(() => selectedOrder = null),
                  onPayNow: () => _startOrderPayment(user, currentSelection!),
                  onConfirmPaid: () =>
                      _confirmOrderPayment(user, currentSelection!),
                  onRequestReturn: (segment) => _requestReturn(user, segment),
                  onAddReturnTracking: (segment) =>
                      _addReturnTracking(user, segment),
                  onContactSeller: (segment) =>
                      _contactSellerForSegment(user, segment),
                );
              }
              final totalPages = mobileTotalPages(enrichedOrders.length);
              final selectedPage = clampedMobilePage(
                currentPage,
                enrichedOrders.length,
              );
              if (selectedPage != currentPage) currentPage = selectedPage;
              final pageStart = selectedPage * mobileListPageSize;
              final pageEnd = (pageStart + mobileListPageSize)
                  .clamp(0, enrichedOrders.length)
                  .toInt();
              final pageOrders = enrichedOrders.sublist(pageStart, pageEnd);
              return RefreshIndicator(
                onRefresh: () => _refreshOrders(user),
                child: ListView.separated(
                  padding: const EdgeInsets.all(16),
                  physics: const AlwaysScrollableScrollPhysics(),
                  itemCount:
                      pageOrders.length +
                      1 +
                      (enrichedOrders.length > mobileListPageSize ? 1 : 0),
                  separatorBuilder: (_, __) => const SizedBox(height: 12),
                  itemBuilder: (context, index) {
                    if (index == 0) {
                      return OrdersSummaryCard(orders: enrichedOrders);
                    }
                    if (index > pageOrders.length) {
                      return MobilePaginationControls(
                        currentPage: selectedPage,
                        totalPages: totalPages,
                        startItem: pageStart + 1,
                        endItem: pageEnd,
                        totalItems: enrichedOrders.length,
                        onPrevious: selectedPage == 0
                            ? null
                            : () => setState(
                                () => currentPage = selectedPage - 1,
                              ),
                        onNext: selectedPage >= totalPages - 1
                            ? null
                            : () => setState(
                                () => currentPage = selectedPage + 1,
                              ),
                      );
                    }
                    final order = pageOrders[index - 1];
                    return BuyerOrderCard(
                      order: order,
                      paymentInProgress: pendingPaymentOrderId == order.id,
                      hasPendingPaymentSession: paymentSessionsByOrderId
                          .containsKey(order.id),
                      paymentError: paymentConfirmationErrorOrderId == order.id
                          ? paymentConfirmationErrorMessage
                          : '',
                      onOpen: () => setState(() => selectedOrder = order),
                      onPayNow: () => _startOrderPayment(user, order),
                      onConfirmPaid: () => _confirmOrderPayment(user, order),
                    );
                  },
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class OrdersSummaryCard extends StatelessWidget {
  const OrdersSummaryCard({required this.orders, super.key});

  final List<BuyerOrder> orders;

  @override
  Widget build(BuildContext context) {
    final pendingCount = orders
        .where((order) => order.paymentStatus.toLowerCase() == 'pending')
        .length;
    final totalSpend = orders.fold<double>(
      0,
      (total, order) => total + order.total,
    );

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Expanded(
              child: OrderMetric(label: 'Orders', value: '${orders.length}'),
            ),
            Expanded(
              child: OrderMetric(
                label: 'Pending payment',
                value: '$pendingCount',
              ),
            ),
            Expanded(
              child: OrderMetric(
                label: 'Total',
                value: money(totalSpend),
                alignEnd: true,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class BuyerOrderCard extends StatelessWidget {
  const BuyerOrderCard({
    required this.order,
    required this.paymentInProgress,
    required this.hasPendingPaymentSession,
    required this.paymentError,
    required this.onOpen,
    required this.onPayNow,
    required this.onConfirmPaid,
    super.key,
  });

  final BuyerOrder order;
  final bool paymentInProgress;
  final bool hasPendingPaymentSession;
  final String paymentError;
  final VoidCallback onOpen;
  final VoidCallback onPayNow;
  final VoidCallback onConfirmPaid;

  @override
  Widget build(BuildContext context) {
    final firstItem = order.items.isEmpty ? null : order.items.first;
    final extraItemCount = order.items.length > 1 ? order.items.length - 1 : 0;
    final sellerCount = order.sellerOrders.length;
    final trackingCount = order.sellerOrders
        .where((segment) => segment.trackingNumber.isNotEmpty)
        .length;
    final returnCount = order.sellerOrders
        .where((segment) => segment.returnRequestStatus.isNotEmpty)
        .length;

    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onOpen,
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
                          'Order ${shortId(order.id)}',
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          orderDateLabel(order.createdAt),
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  Text(
                    money(order.total),
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                    ),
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
                    icon: order.paymentStatus.toLowerCase() == 'paid'
                        ? Icons.payments_outlined
                        : Icons.schedule_outlined,
                    label: paymentStatusLabel(order.paymentStatus),
                    tone: order.paymentStatus,
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (firstItem != null) ...[
                Text(
                  firstItem.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 2),
                Text(
                  '${order.itemCount} item${order.itemCount == 1 ? '' : 's'}'
                  '${extraItemCount > 0 ? ' · +$extraItemCount more line${extraItemCount == 1 ? '' : 's'}' : ''}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
              if (sellerCount > 0 || trackingCount > 0 || returnCount > 0) ...[
                const SizedBox(height: 8),
                Text(
                  [
                    if (sellerCount > 0)
                      '$sellerCount seller${sellerCount == 1 ? '' : 's'}',
                    if (trackingCount > 0)
                      '$trackingCount tracking update${trackingCount == 1 ? '' : 's'}',
                    if (returnCount > 0)
                      '$returnCount return update${returnCount == 1 ? '' : 's'}',
                  ].join(' · '),
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
              const SizedBox(height: 12),
              if (paymentInProgress ||
                  paymentError.isNotEmpty ||
                  (hasPendingPaymentSession &&
                      order.paymentStatus.toLowerCase() == 'pending')) ...[
                PaymentProcessingPanel(
                  processing: paymentInProgress,
                  title: paymentInProgress
                      ? 'Confirming payment'
                      : 'Stripe payment pending',
                  message: paymentInProgress
                      ? 'We are checking Stripe and updating this order.'
                      : 'Stripe is the source of truth. Check status if it does not update automatically.',
                  error: paymentError,
                  retryLabel: 'Check status',
                  onRetry: paymentInProgress ? null : onConfirmPaid,
                  compact: true,
                ),
                const SizedBox(height: 12),
              ],
              Row(
                children: [
                  OutlinedButton.icon(
                    onPressed: onOpen,
                    icon: const Icon(Icons.receipt_long_outlined),
                    label: const Text('View details'),
                  ),
                  if (order.paymentStatus.toLowerCase() == 'pending') ...[
                    const SizedBox(width: 8),
                    FilledButton.icon(
                      onPressed: paymentInProgress ? null : onPayNow,
                      icon: const Icon(Icons.payments_outlined),
                      label: Text(paymentInProgress ? 'Starting...' : 'Pay'),
                    ),
                  ],
                ],
              ),
              if (hasPendingPaymentSession &&
                  order.paymentStatus.toLowerCase() == 'pending') ...[
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: paymentInProgress ? null : onConfirmPaid,
                  icon: const Icon(Icons.verified_outlined),
                  label: const Text('Check payment status'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class BuyerOrderDetailScreen extends StatelessWidget {
  const BuyerOrderDetailScreen({
    required this.order,
    required this.paymentInProgress,
    required this.hasPendingPaymentSession,
    required this.paymentError,
    required this.showReceipt,
    required this.pendingReturnId,
    required this.pendingReturnTrackingId,
    required this.pendingMessageSegmentId,
    required this.onBack,
    required this.onPayNow,
    required this.onConfirmPaid,
    required this.onRequestReturn,
    required this.onAddReturnTracking,
    required this.onContactSeller,
    super.key,
  });

  final BuyerOrder order;
  final bool paymentInProgress;
  final bool hasPendingPaymentSession;
  final String paymentError;
  final bool showReceipt;
  final String pendingReturnId;
  final String pendingReturnTrackingId;
  final String pendingMessageSegmentId;
  final VoidCallback onBack;
  final VoidCallback onPayNow;
  final VoidCallback onConfirmPaid;
  final ValueChanged<BuyerSellerOrderSegment> onRequestReturn;
  final ValueChanged<BuyerSellerOrderSegment> onAddReturnTracking;
  final ValueChanged<BuyerSellerOrderSegment> onContactSeller;

  @override
  Widget build(BuildContext context) {
    final address = order.shippingAddress;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            IconButton.filledTonal(
              onPressed: onBack,
              icon: const Icon(Icons.arrow_back),
              tooltip: 'Back to orders',
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Order ${shortId(order.id)}',
                    style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  Text(
                    orderDateLabel(order.createdAt),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            Text(
              money(order.total),
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
            ),
          ],
        ),
        const SizedBox(height: 16),
        if (showReceipt) ...[
          PaymentReceiptCard(order: order),
          const SizedBox(height: 12),
        ],
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Payment',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    OrderStatusChip(
                      icon: order.paymentStatus.toLowerCase() == 'paid'
                          ? Icons.payments_outlined
                          : Icons.schedule_outlined,
                      label: paymentStatusLabel(order.paymentStatus),
                      tone: order.paymentStatus,
                    ),
                    OrderStatusChip(
                      icon: Icons.local_shipping_outlined,
                      label: orderStatusLabel(order.status),
                      tone: order.status,
                    ),
                    if (order.paymentProvider.isNotEmpty)
                      OrderStatusChip(
                        icon: Icons.account_balance_wallet_outlined,
                        label: order.paymentProvider,
                        tone: order.paymentStatus,
                      ),
                  ],
                ),
                if (paymentInProgress ||
                    paymentError.isNotEmpty ||
                    (hasPendingPaymentSession &&
                        order.paymentStatus.toLowerCase() == 'pending')) ...[
                  const SizedBox(height: 12),
                  PaymentProcessingPanel(
                    processing: paymentInProgress,
                    title: paymentInProgress
                        ? 'Confirming payment'
                        : 'Stripe payment pending',
                    message: paymentInProgress
                        ? 'We are checking Stripe and updating this order. This usually only takes a few seconds.'
                        : 'Stripe is the source of truth. Check status if it does not update automatically.',
                    error: paymentError,
                    retryLabel: 'Check status',
                    onRetry: paymentInProgress ? null : onConfirmPaid,
                  ),
                ],
                if (order.paymentStatus.toLowerCase() == 'pending') ...[
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    onPressed: paymentInProgress ? null : onPayNow,
                    icon: const Icon(Icons.payments_outlined),
                    label: Text(
                      paymentInProgress ? 'Starting payment...' : 'Pay now',
                    ),
                  ),
                  if (hasPendingPaymentSession) ...[
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: paymentInProgress ? null : onConfirmPaid,
                      icon: const Icon(Icons.verified_outlined),
                      label: const Text('Check payment status'),
                    ),
                  ],
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Items',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 12),
                ...order.items.map((item) => BuyerOrderItemRow(item: item)),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Tracking, returns, and messages',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 12),
                if (order.sellerOrders.isEmpty)
                  Text(
                    'Seller fulfilment updates will appear here.',
                    style: Theme.of(context).textTheme.bodySmall,
                  )
                else
                  ...order.sellerOrders.map(
                    (segment) => Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        ReturnActionPanel(
                          segment: segment,
                          requestingReturn: pendingReturnId == segment.id,
                          addingTracking: pendingReturnTrackingId == segment.id,
                          onRequestReturn: () => onRequestReturn(segment),
                          onAddTracking: () => onAddReturnTracking(segment),
                        ),
                        OutlinedButton.icon(
                          onPressed: pendingMessageSegmentId == segment.id
                              ? null
                              : () => onContactSeller(segment),
                          icon: const Icon(Icons.chat_bubble_outline),
                          label: Text(
                            pendingMessageSegmentId == segment.id
                                ? 'Sending message...'
                                : 'Message seller',
                          ),
                        ),
                        const SizedBox(height: 10),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Refunds',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 8),
                if (order.sellerOrders.any(
                  (segment) => segment.returnRefundReference.isNotEmpty,
                ))
                  ...order.sellerOrders
                      .where(
                        (segment) => segment.returnRefundReference.isNotEmpty,
                      )
                      .map(
                        (segment) => Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Text(
                            '${segment.sellerName}: ${segment.returnRefundReference}',
                          ),
                        ),
                      )
                else
                  Text(
                    'Refund details will appear after the seller records them.',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        if (address != null && address.summaryLines.isNotEmpty) ...[
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Shipping address',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(address.summaryLines.join('\n')),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
        ],
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                SummaryRow(label: 'Items', value: money(order.subtotal)),
                SummaryRow(
                  label: 'Delivery',
                  value: money(order.shippingTotal),
                ),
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
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class ReturnRequestInput {
  const ReturnRequestInput({required this.reason, required this.details});

  final String reason;
  final String details;
}

class ReturnRequestDialog extends StatefulWidget {
  const ReturnRequestDialog({required this.segment, super.key});

  final BuyerSellerOrderSegment segment;

  @override
  State<ReturnRequestDialog> createState() => _ReturnRequestDialogState();
}

class _ReturnRequestDialogState extends State<ReturnRequestDialog> {
  final detailsController = TextEditingController();
  String reason = 'Changed my mind';

  @override
  void dispose() {
    detailsController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    const reasons = [
      'Changed my mind',
      'Item not as described',
      'Wrong item received',
      'Arrived damaged',
      'Does not fit',
    ];
    return AlertDialog(
      title: const Text('Request return'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Seller: ${widget.segment.sellerName}'),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            // ignore: deprecated_member_use
            value: reason,
            decoration: const InputDecoration(
              labelText: 'Reason',
              border: OutlineInputBorder(),
            ),
            items: reasons
                .map(
                  (entry) => DropdownMenuItem(value: entry, child: Text(entry)),
                )
                .toList(),
            onChanged: (value) => setState(() => reason = value ?? reason),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: detailsController,
            minLines: 3,
            maxLines: 5,
            decoration: const InputDecoration(
              labelText: 'Details',
              hintText: 'Add any details for the seller',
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
          onPressed: () => Navigator.of(context).pop(
            ReturnRequestInput(
              reason: reason,
              details: detailsController.text.trim(),
            ),
          ),
          icon: const Icon(Icons.assignment_return_outlined),
          label: const Text('Send request'),
        ),
      ],
    );
  }
}

class ReturnTrackingDialog extends StatefulWidget {
  const ReturnTrackingDialog({required this.segment, super.key});

  final BuyerSellerOrderSegment segment;

  @override
  State<ReturnTrackingDialog> createState() => _ReturnTrackingDialogState();
}

class _ReturnTrackingDialogState extends State<ReturnTrackingDialog> {
  final controller = TextEditingController();

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Return tracking'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (widget.segment.returnInstructions.isNotEmpty) ...[
            Text(widget.segment.returnInstructions),
            const SizedBox(height: 12),
          ],
          TextField(
            controller: controller,
            autofocus: true,
            decoration: const InputDecoration(
              labelText: 'Tracking number',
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
          icon: const Icon(Icons.local_shipping_outlined),
          label: const Text('Submit'),
        ),
      ],
    );
  }
}

class ReturnActionPanel extends StatelessWidget {
  const ReturnActionPanel({
    required this.segment,
    required this.requestingReturn,
    required this.addingTracking,
    required this.onRequestReturn,
    required this.onAddTracking,
    super.key,
  });

  final BuyerSellerOrderSegment segment;
  final bool requestingReturn;
  final bool addingTracking;
  final VoidCallback onRequestReturn;
  final VoidCallback onAddTracking;

  @override
  Widget build(BuildContext context) {
    final status = segment.returnRequestStatus.trim();
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      segment.sellerName,
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                  OrderStatusChip(
                    icon: Icons.local_shipping_outlined,
                    label: orderStatusLabel(segment.status),
                    tone: segment.status,
                  ),
                ],
              ),
              if (segment.trackingNumber.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text('Tracking: ${segment.trackingNumber}'),
              ],
              if (status.isNotEmpty) ...[
                const SizedBox(height: 8),
                OrderStatusChip(
                  icon: Icons.assignment_return_outlined,
                  label: returnStatusLabel(status),
                  tone: status,
                ),
                if (segment.returnInstructions.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(segment.returnInstructions),
                ],
                if (segment.returnTrackingNumber.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text('Return tracking: ${segment.returnTrackingNumber}'),
                ],
                if (segment.returnRefundReference.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text('Refund: ${segment.returnRefundReference}'),
                ],
              ],
              if (segment.canRequestReturn) ...[
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: requestingReturn ? null : onRequestReturn,
                  icon: const Icon(Icons.assignment_return_outlined),
                  label: Text(
                    requestingReturn ? 'Sending request...' : 'Request return',
                  ),
                ),
              ] else if (segment.canAddReturnTracking) ...[
                const SizedBox(height: 8),
                FilledButton.icon(
                  onPressed: addingTracking ? null : onAddTracking,
                  icon: const Icon(Icons.local_shipping_outlined),
                  label: Text(
                    addingTracking ? 'Submitting...' : 'Add return tracking',
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
