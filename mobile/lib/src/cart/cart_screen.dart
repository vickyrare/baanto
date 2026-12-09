import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../api/ecommerce_api_client.dart';
import '../app_config.dart';
import '../cart/cart_widgets.dart';
import '../checkout/checkout_links.dart';
import '../models/mobile_models.dart';
import '../orders/order_widgets.dart';
import '../profile/profile_screen.dart';
import '../widgets/common_widgets.dart';

class CartScreen extends StatefulWidget {
  const CartScreen({required this.api, required this.onViewOrders, super.key});

  static final checkoutReturnNotifier = ValueNotifier<CheckoutReturnEvent?>(
    null,
  );

  final EcommerceApiClient api;
  final VoidCallback onViewOrders;

  @override
  State<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends State<CartScreen> {
  String couponCode = '';
  String appliedCouponCode = '';
  String selectedAddressId = '';
  double discountTotal = 0;
  bool placingOrder = false;
  String pendingStripeSessionId = '';
  String pendingStripeReturnSessionId = '';
  String stripeConfirmationError = '';
  CheckoutConfirmation? confirmation;
  int refreshNonce = 0;

  @override
  void initState() {
    super.initState();
    CartScreen.checkoutReturnNotifier.addListener(_handleCheckoutReturn);
  }

  @override
  void dispose() {
    CartScreen.checkoutReturnNotifier.removeListener(_handleCheckoutReturn);
    super.dispose();
  }

  void _handleCheckoutReturn() {
    final event = CartScreen.checkoutReturnNotifier.value;
    if (event == null || !event.isSuccess || event.sessionId.isEmpty) return;
    CartScreen.checkoutReturnNotifier.value = null;
    if (pendingStripeSessionId.isNotEmpty &&
        event.sessionId != pendingStripeSessionId) {
      showSnack(context, 'Stripe returned for another checkout session.');
      return;
    }
    setState(() {
      pendingStripeSessionId = event.sessionId;
      pendingStripeReturnSessionId = event.sessionId;
      stripeConfirmationError = '';
    });
    showSnack(context, 'Stripe payment returned. Waiting for confirmation...');
  }

  Future<void> _refreshCart(User user) async {
    try {
      await Future.wait([
        FirebaseFirestore.instance
            .collection('cartItems')
            .where('userId', isEqualTo: user.uid)
            .get(),
        FirebaseFirestore.instance.collection('users').doc(user.uid).get(),
      ]);
    } finally {
      if (mounted) setState(() => refreshNonce++);
    }
  }

  void _retryCart() => setState(() => refreshNonce++);

  @override
  Widget build(BuildContext context) {
    return AuthGate(
      builder: (user) {
        final currentConfirmation = confirmation;
        if (currentConfirmation != null) {
          return OrderConfirmationScreen(
            orderId: currentConfirmation.orderId,
            paymentStatus: currentConfirmation.paymentStatus,
            total: currentConfirmation.total,
            itemCount: currentConfirmation.itemCount,
            onViewOrders: widget.onViewOrders,
          );
        }

        return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          key: ValueKey('cart-items-$refreshNonce'),
          stream: FirebaseFirestore.instance
              .collection('cartItems')
              .where('userId', isEqualTo: user.uid)
              .snapshots(),
          builder: (context, snapshot) {
            if (snapshot.hasError) {
              return RetryEmptyState(
                icon: Icons.wifi_off_outlined,
                title: 'Cart could not load',
                message: 'Check your connection and try again.',
                onRetry: _retryCart,
              );
            }
            if (!snapshot.hasData) {
              return const LoadingSkeletonList(itemCount: 3);
            }
            final cartDocs = snapshot.data!.docs;
            if (cartDocs.isEmpty) {
              return RefreshableEmptyState(
                icon: Icons.shopping_cart_outlined,
                title: 'Your cart is empty',
                message: 'Add an item from Browse to check out.',
                onRefresh: () => _refreshCart(user),
              );
            }

            return FutureBuilder<List<CartEntry>>(
              future: _entries(cartDocs),
              builder: (context, entrySnapshot) {
                if (entrySnapshot.hasError) {
                  return RetryEmptyState(
                    icon: Icons.cloud_off_outlined,
                    title: 'Cart details could not load',
                    message: 'Some cart items could not be fetched.',
                    onRetry: _retryCart,
                  );
                }
                if (!entrySnapshot.hasData) {
                  return const LoadingSkeletonList(itemCount: 3);
                }
                final entries = entrySnapshot.data!;
                final subtotal = entries.fold<double>(
                  0,
                  (runningTotal, entry) => runningTotal + entry.itemTotal,
                );
                final delivery = entries.fold<double>(
                  0,
                  (runningTotal, entry) => runningTotal + entry.deliveryFee,
                );
                final safeDiscount = discountTotal
                    .clamp(0, subtotal)
                    .toDouble();
                final total = subtotal + delivery - safeDiscount;

                return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
                  key: ValueKey('cart-profile-$refreshNonce'),
                  stream: FirebaseFirestore.instance
                      .collection('users')
                      .doc(user.uid)
                      .snapshots(),
                  builder: (context, profileSnapshot) {
                    if (profileSnapshot.hasError) {
                      return RetryEmptyState(
                        icon: Icons.wifi_off_outlined,
                        title: 'Checkout details could not load',
                        message:
                            'Your address book could not be loaded right now.',
                        onRetry: _retryCart,
                      );
                    }
                    if (!profileSnapshot.hasData) {
                      return const LoadingSkeletonList(itemCount: 2);
                    }
                    final addressBook = parseAddressBook(
                      profileSnapshot.data?.data(),
                    );
                    final selectedAddress = addressBook.addressFor(
                      selectedAddressId,
                    );
                    final addressReady = missingAddressFields(
                      selectedAddress,
                    ).isEmpty;
                    if (pendingStripeReturnSessionId.isNotEmpty &&
                        !placingOrder &&
                        addressReady) {
                      final returnedSessionId = pendingStripeReturnSessionId;
                      pendingStripeReturnSessionId = '';
                      WidgetsBinding.instance.addPostFrameCallback((_) {
                        if (!mounted) return;
                        pendingStripeSessionId = returnedSessionId;
                        _pollStripeCheckoutFinalization(user);
                      });
                    }
                    return RefreshIndicator(
                      onRefresh: () => _refreshCart(user),
                      child: ListView(
                        padding: const EdgeInsets.all(16),
                        physics: const AlwaysScrollableScrollPhysics(),
                        children: [
                          Text(
                            'Cart',
                            style: Theme.of(context).textTheme.headlineSmall,
                          ),
                          const SizedBox(height: 12),
                          ...entries.map(
                            (entry) => CartEntryTile(
                              entry: entry,
                              onRemove: () => _removeCartEntry(user, entry),
                            ),
                          ),
                          const SizedBox(height: 16),
                          CouponBox(
                            value: couponCode,
                            appliedCode: appliedCouponCode,
                            discountTotal: safeDiscount,
                            onChanged: (value) => setState(() {
                              couponCode = value;
                              appliedCouponCode = '';
                              discountTotal = 0;
                            }),
                            onApply: () => _applyCoupon(user, entries),
                            onRemove: () => setState(() {
                              couponCode = '';
                              appliedCouponCode = '';
                              discountTotal = 0;
                            }),
                          ),
                          const SizedBox(height: 16),
                          CheckoutAddressSelector(
                            addressBook: addressBook,
                            selectedAddressId: selectedAddress?.id ?? '',
                            onChanged: (value) =>
                                setState(() => selectedAddressId = value ?? ''),
                            onAdd: () => _openCheckoutAddressEditor(
                              user,
                              addressBook,
                              makePrimary: addressBook.addresses.isEmpty,
                            ),
                            onEdit: selectedAddress == null
                                ? null
                                : () => _openCheckoutAddressEditor(
                                    user,
                                    addressBook,
                                    address: selectedAddress,
                                  ),
                            onSetPrimary:
                                selectedAddress == null ||
                                    selectedAddress.id ==
                                        addressBook.primaryAddressId
                                ? null
                                : () => _setCheckoutPrimaryAddress(
                                    user,
                                    selectedAddress,
                                  ),
                          ),
                          const SizedBox(height: 16),
                          DeliveryBreakdownCard(entries: entries),
                          const SizedBox(height: 12),
                          SummaryRow(label: 'Items', value: money(subtotal)),
                          SummaryRow(label: 'Postage', value: money(delivery)),
                          if (safeDiscount > 0)
                            SummaryRow(
                              label: 'Coupon',
                              value: '-${money(safeDiscount)}',
                            ),
                          const Divider(height: 24),
                          SummaryRow(
                            label: 'Total',
                            value: money(total),
                            isTotal: true,
                          ),
                          const SizedBox(height: 16),
                          if (pendingStripeSessionId.isNotEmpty ||
                              pendingStripeReturnSessionId.isNotEmpty ||
                              stripeConfirmationError.isNotEmpty) ...[
                            PaymentProcessingPanel(
                              processing:
                                  placingOrder ||
                                  pendingStripeReturnSessionId.isNotEmpty,
                              title: pendingStripeReturnSessionId.isNotEmpty
                                  ? 'Confirming Stripe payment'
                                  : 'Stripe checkout started',
                              message: pendingStripeReturnSessionId.isNotEmpty
                                  ? 'Keep this screen open while we verify the payment and create your order.'
                                  : 'After paying in Stripe, return here. The app will wait for Stripe to confirm your order.',
                              error: stripeConfirmationError,
                              retryLabel: 'Check status',
                              onRetry: placingOrder
                                  ? null
                                  : () => _pollStripeCheckoutFinalization(user),
                            ),
                            const SizedBox(height: 12),
                          ],
                          FilledButton.icon(
                            onPressed: placingOrder
                                ? null
                                : () => _startStripeCheckout(
                                    user,
                                    entries,
                                    selectedAddress,
                                    total,
                                  ),
                            icon: const Icon(Icons.payments_outlined),
                            label: Text(
                              placingOrder
                                  ? 'Starting payment...'
                                  : addressReady
                                  ? 'Pay now'
                                  : 'Add shipping address first',
                            ),
                          ),
                          if (pendingStripeSessionId.isNotEmpty) ...[
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: placingOrder
                                  ? null
                                  : () => _pollStripeCheckoutFinalization(user),
                              icon: const Icon(Icons.verified_outlined),
                              label: const Text('Check payment status'),
                            ),
                          ],
                          const SizedBox(height: 8),
                          TextButton.icon(
                            onPressed: placingOrder
                                ? null
                                : () => _placeOrder(
                                    user,
                                    entries,
                                    selectedAddress,
                                    paymentProvider: 'pay_later',
                                    paymentStatus: 'pending',
                                  ),
                            icon: const Icon(Icons.schedule_outlined),
                            label: Text(
                              addressReady
                                  ? 'Place order, pay later'
                                  : 'Add shipping address first',
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                );
              },
            );
          },
        );
      },
    );
  }

  Future<List<CartEntry>> _entries(
    List<QueryDocumentSnapshot<Map<String, dynamic>>> cartDocs,
  ) async {
    final entries = <CartEntry>[];
    for (final cartDoc in cartDocs) {
      final data = cartDoc.data();
      final listingId = data['listingId'];
      if (listingId is! String || listingId.isEmpty) continue;
      final listingDoc = await FirebaseFirestore.instance
          .collection('listings')
          .doc(listingId)
          .get();
      if (!listingDoc.exists) continue;
      entries.add(
        CartEntry(
          cartDocId: cartDoc.id,
          listing: Listing.fromDoc(listingDoc),
          quantity: intValue(data['quantity']).clamp(1, 999).toInt(),
          variantId: stringValue(data['variantId'], ''),
          variantLabel: stringValue(data['variantLabel'], ''),
        ),
      );
    }
    return entries;
  }

  Future<void> _removeCartEntry(User user, CartEntry entry) async {
    try {
      await widget.api.post(
        '/api/cart',
        user: user,
        body: {
          'action': 'remove',
          'listingId': entry.listing.id,
          'cartItemId': entry.cartDocId,
        },
      );
      setState(() {
        couponCode = '';
        appliedCouponCode = '';
        discountTotal = 0;
      });
      if (mounted) showSnack(context, 'Removed from cart.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    }
  }

  Future<void> _applyCoupon(User user, List<CartEntry> entries) async {
    try {
      final result = await widget.api.post(
        '/api/coupons',
        user: user,
        body: {
          'action': 'validate',
          'code': couponCode,
          'items': entries
              .map(
                (entry) => {
                  'sellerId': entry.listing.sellerId,
                  'sellerName': entry.listing.sellerName,
                  'price': entry.unitPrice,
                  'quantity': entry.quantity,
                },
              )
              .toList(),
        },
      );
      final coupon = result['coupon'];
      final double total = coupon is Map<String, dynamic>
          ? numberValue(coupon['discountTotal'])
          : 0.0;
      final code = coupon is Map<String, dynamic>
          ? stringValue(coupon['code'], '')
          : '';
      setState(() {
        appliedCouponCode = code;
        couponCode = code;
        discountTotal = total;
      });
      if (mounted) showSnack(context, 'Coupon $code applied.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    }
  }

  List<Map<String, dynamic>> _checkoutItems(List<CartEntry> entries) {
    return entries
        .map(
          (entry) => {
            'listingId': entry.listing.id,
            if (entry.variantId.isNotEmpty) 'variantId': entry.variantId,
            'quantity': entry.quantity,
            'deliveryOption': 'standard',
          },
        )
        .toList();
  }

  Future<void> _openCheckoutAddressEditor(
    User user,
    AddressBook addressBook, {
    UserAddress? address,
    bool makePrimary = false,
  }) async {
    final nextAddress = await showDialog<UserAddress>(
      context: context,
      builder: (context) => AddressEditorDialog(address: address),
    );
    if (nextAddress == null) return;
    try {
      await saveUserAddress(
        user: user,
        addressBook: addressBook,
        address: nextAddress,
        makePrimary: makePrimary,
      );
      setState(() => selectedAddressId = nextAddress.id);
      if (mounted) showSnack(context, 'Shipping address saved.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    }
  }

  Future<void> _setCheckoutPrimaryAddress(
    User user,
    UserAddress address,
  ) async {
    try {
      await EcommerceApiClient().post(
        '/api/mobile/profile',
        user: user,
        body: {'action': 'set_primary_address', 'addressId': address.id},
      );
      setState(() => selectedAddressId = address.id);
      if (mounted) {
        showSnack(context, '${address.displayLabel} set as default.');
      }
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    }
  }

  bool _ensureShippingAddress(UserAddress? shippingAddress) {
    final missingFields = missingAddressFields(shippingAddress);
    if (missingFields.isNotEmpty) {
      showSnack(
        context,
        'Complete shipping address first: ${missingFields.join(', ')}.',
      );
      return false;
    }
    return true;
  }

  Future<void> _startStripeCheckout(
    User user,
    List<CartEntry> entries,
    UserAddress? shippingAddress,
    double total,
  ) async {
    if (!_ensureShippingAddress(shippingAddress)) return;
    setState(() {
      placingOrder = true;
      stripeConfirmationError = '';
    });
    try {
      final result = await widget.api.post(
        '/api/stripe/checkout',
        user: user,
        body: {
          'userId': user.uid,
          'couponCode': appliedCouponCode.isEmpty ? null : appliedCouponCode,
          'successUrl': mobileCheckoutSuccessUrl(flow: 'cart'),
          'cancelUrl': mobileCheckoutCancelUrl(flow: 'cart'),
          'shippingAddress': shippingAddress!.toOrderJson(),
          'items': _checkoutItems(entries),
        },
      );
      final url = mapValue(result, 'url');
      final sessionId = mapValue(result, 'id');
      if (url.isEmpty || sessionId.isEmpty) {
        throw Exception('Payment could not be started.');
      }
      setState(() => pendingStripeSessionId = sessionId);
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
      if (mounted) setState(() => placingOrder = false);
    }
  }

  Future<CheckoutFinalizationStatus> _checkoutFinalizationStatus(
    User user,
    String sessionId,
  ) async {
    final result = await widget.api.get(
      '/api/mobile/checkout-status?session_id=${Uri.encodeComponent(sessionId)}',
      user: user,
    );
    return CheckoutFinalizationStatus(
      status: mapValue(result, 'status'),
      orderId: mapValue(result, 'orderId'),
      paymentStatus: stringValue(result['paymentStatus'], 'paid'),
      total: numberValue(result['total']),
      itemCount: intValue(result['itemCount']),
    );
  }

  Future<void> _pollStripeCheckoutFinalization(User user) async {
    if (pendingStripeSessionId.isEmpty) return;
    final sessionId = pendingStripeSessionId;
    setState(() {
      placingOrder = true;
      pendingStripeReturnSessionId = sessionId;
      stripeConfirmationError = '';
    });
    try {
      CheckoutFinalizationStatus status = const CheckoutFinalizationStatus(
        status: 'pending',
        orderId: '',
        paymentStatus: 'paid',
        total: 0,
        itemCount: 0,
      );
      for (var attempt = 0; attempt < 8; attempt += 1) {
        status = await _checkoutFinalizationStatus(user, sessionId);
        if (status.isFinalized) break;
        await Future<void>.delayed(const Duration(seconds: 2));
      }
      if (!status.isFinalized) {
        throw Exception(
          'Payment is still processing. We will update your order when Stripe confirms it.',
        );
      }
      if (!mounted) return;
      setState(() {
        couponCode = '';
        appliedCouponCode = '';
        discountTotal = 0;
        pendingStripeSessionId = '';
        pendingStripeReturnSessionId = '';
        stripeConfirmationError = '';
        confirmation = CheckoutConfirmation(
          orderId: status.orderId,
          paymentStatus: status.paymentStatus.isEmpty
              ? 'paid'
              : status.paymentStatus,
          total: status.total,
          itemCount: status.itemCount,
        );
      });
    } catch (error) {
      final message = cleanError(error);
      if (mounted) {
        setState(() => stripeConfirmationError = message);
        showSnack(context, message);
      }
    } finally {
      if (mounted) setState(() => placingOrder = false);
    }
  }

  Future<void> _placeOrder(
    User user,
    List<CartEntry> entries,
    UserAddress? shippingAddress, {
    required String paymentProvider,
    required String paymentStatus,
    String stripeCheckoutSessionId = '',
  }) async {
    if (!_ensureShippingAddress(shippingAddress)) return;
    setState(() => placingOrder = true);
    try {
      final result = await widget.api.post(
        '/api/checkout/order',
        user: user,
        body: {
          'paymentProvider': paymentProvider,
          'paymentStatus': paymentStatus,
          if (stripeCheckoutSessionId.isNotEmpty)
            'stripeCheckoutSessionId': stripeCheckoutSessionId,
          'couponCode': appliedCouponCode.isEmpty ? null : appliedCouponCode,
          'shippingAddress': shippingAddress!.toOrderJson(),
          'items': _checkoutItems(entries),
        },
      );
      final orderId = mapValue(result, 'orderId');
      final confirmedSubtotal = entries.fold<double>(
        0,
        (runningTotal, entry) => runningTotal + entry.itemTotal,
      );
      final confirmedDelivery = entries.fold<double>(
        0,
        (runningTotal, entry) => runningTotal + entry.deliveryFee,
      );
      final confirmedDiscount = discountTotal
          .clamp(0, confirmedSubtotal)
          .toDouble();
      final confirmedItemCount = entries.fold<int>(
        0,
        (runningTotal, entry) => runningTotal + entry.quantity,
      );
      setState(() {
        couponCode = '';
        appliedCouponCode = '';
        discountTotal = 0;
        pendingStripeSessionId = '';
        pendingStripeReturnSessionId = '';
        stripeConfirmationError = '';
        confirmation = CheckoutConfirmation(
          orderId: orderId,
          paymentStatus: paymentStatus,
          total: confirmedSubtotal + confirmedDelivery - confirmedDiscount,
          itemCount: confirmedItemCount,
        );
      });
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => placingOrder = false);
    }
  }
}
