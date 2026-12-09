import 'package:flutter/material.dart';

import '../app_config.dart';
import '../models/mobile_models.dart';
import '../widgets/common_widgets.dart';

class CheckoutConfirmation {
  const CheckoutConfirmation({
    required this.orderId,
    required this.paymentStatus,
    required this.total,
    required this.itemCount,
  });

  final String orderId;
  final String paymentStatus;
  final double total;
  final int itemCount;
}

class CheckoutFinalizationStatus {
  const CheckoutFinalizationStatus({
    required this.status,
    required this.orderId,
    required this.paymentStatus,
    required this.total,
    required this.itemCount,
  });

  final String status;
  final String orderId;
  final String paymentStatus;
  final double total;
  final int itemCount;

  bool get isFinalized => status == 'finalized' && orderId.isNotEmpty;
}

class OrderPaymentReturnEvent {
  const OrderPaymentReturnEvent({
    required this.orderId,
    required this.sessionId,
  });

  final String orderId;
  final String sessionId;
}

class CheckoutReturnEvent {
  const CheckoutReturnEvent._({required this.status, required this.sessionId});

  final String status;
  final String sessionId;

  bool get isSuccess => status == 'success';

  factory CheckoutReturnEvent.success({required String sessionId}) =>
      CheckoutReturnEvent._(status: 'success', sessionId: sessionId);
}

class OrderConfirmationScreen extends StatelessWidget {
  const OrderConfirmationScreen({
    required this.orderId,
    required this.paymentStatus,
    required this.total,
    required this.itemCount,
    required this.onViewOrders,
    super.key,
  });

  final String orderId;
  final String paymentStatus;
  final double total;
  final int itemCount;
  final VoidCallback onViewOrders;

  @override
  Widget build(BuildContext context) {
    final paid = paymentStatus.toLowerCase() == 'paid';
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        const SizedBox(height: 24),
        Icon(
          paid ? Icons.check_circle_outline : Icons.schedule_outlined,
          size: 72,
          color: paid ? Colors.green : Theme.of(context).colorScheme.primary,
        ),
        const SizedBox(height: 16),
        Text(
          paid ? 'Payment received' : 'Order placed',
          style: Theme.of(
            context,
          ).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 8),
        Text(
          paid
              ? 'Your order is confirmed and the seller has been notified.'
              : 'Your order is ready. Pay from Orders when you are ready.',
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 24),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                SummaryRow(label: 'Order', value: shortId(orderId)),
                SummaryRow(label: 'Items', value: '$itemCount'),
                SummaryRow(label: 'Total', value: money(total), isTotal: true),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        FilledButton.icon(
          onPressed: onViewOrders,
          icon: const Icon(Icons.receipt_long_outlined),
          label: const Text('View orders'),
        ),
      ],
    );
  }
}

class CheckoutAddressSelector extends StatelessWidget {
  const CheckoutAddressSelector({
    required this.addressBook,
    required this.selectedAddressId,
    required this.onChanged,
    required this.onAdd,
    required this.onEdit,
    required this.onSetPrimary,
    super.key,
  });

  final AddressBook addressBook;
  final String selectedAddressId;
  final ValueChanged<String?> onChanged;
  final VoidCallback onAdd;
  final VoidCallback? onEdit;
  final VoidCallback? onSetPrimary;

  @override
  Widget build(BuildContext context) {
    final selectedAddress = addressBook.addressFor(selectedAddressId);
    final missingFields = missingAddressFields(selectedAddress);
    final isPrimary =
        selectedAddress != null &&
        selectedAddress.id == addressBook.primaryAddressId;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Shipping address',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
                IconButton(
                  tooltip: 'Add address',
                  onPressed: onAdd,
                  icon: const Icon(Icons.add_location_alt_outlined),
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (addressBook.addresses.isEmpty) ...[
              const Text('Add a shipping address before checkout.'),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  onPressed: onAdd,
                  icon: const Icon(Icons.add_location_alt_outlined),
                  label: const Text('Add shipping address'),
                ),
              ),
            ] else ...[
              DropdownButtonFormField<String>(
                // ignore: deprecated_member_use
                value: selectedAddress?.id,
                decoration: const InputDecoration(
                  labelText: 'Saved address',
                  border: OutlineInputBorder(),
                ),
                items: addressBook.addresses
                    .map(
                      (address) => DropdownMenuItem<String>(
                        value: address.id,
                        child: Text(
                          address.id == addressBook.primaryAddressId
                              ? '${address.displayLabel} · Default'
                              : address.displayLabel,
                        ),
                      ),
                    )
                    .toList(),
                onChanged: onChanged,
              ),
              if (selectedAddress != null) ...[
                const SizedBox(height: 10),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    border: Border.all(color: Colors.grey.shade300),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              selectedAddress.displayLabel,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          if (isPrimary)
                            const Chip(
                              visualDensity: VisualDensity.compact,
                              label: Text('Default'),
                            ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      ...selectedAddress.summaryLines.map(
                        (line) => Text(
                          line,
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
                      if (selectedAddress.phone.isNotEmpty)
                        Text(
                          selectedAddress.phone,
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      if (missingFields.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        Text(
                          'Missing: ${missingFields.join(', ')}',
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      ],
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          OutlinedButton.icon(
                            onPressed: onEdit,
                            icon: const Icon(Icons.edit_outlined),
                            label: const Text('Edit'),
                          ),
                          OutlinedButton.icon(
                            onPressed: onSetPrimary,
                            icon: const Icon(Icons.check_circle_outline),
                            label: const Text('Use as default'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}

class DeliveryBreakdownCard extends StatelessWidget {
  const DeliveryBreakdownCard({required this.entries, super.key});

  final List<CartEntry> entries;

  @override
  Widget build(BuildContext context) {
    final total = entries.fold<double>(
      0,
      (runningTotal, entry) => runningTotal + entry.deliveryFee,
    );
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.local_shipping_outlined, size: 20),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Postage',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
                Text(
                  total <= 0 ? 'Free' : money(total),
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
              ],
            ),
            const SizedBox(height: 8),
            ...entries.map((entry) {
              final label = entry.listing.hasFreePostage
                  ? 'Free postage'
                  : '${money(entry.deliveryFee)} postage';
              return Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Text(
                        entry.listing.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Text(label),
                  ],
                ),
              );
            }),
          ],
        ),
      ),
    );
  }
}

class CartEntryTile extends StatelessWidget {
  const CartEntryTile({required this.entry, required this.onRemove, super.key});

  final CartEntry entry;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        leading: ListingImage(url: entry.selection.imageUrl, size: 56),
        title: Text(entry.listing.title),
        subtitle: Text(
          [
            if (entry.displayVariantLabel.isNotEmpty) entry.displayVariantLabel,
            '${entry.quantity} x ${money(entry.unitPrice)}',
          ].join(' · '),
        ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              money(entry.lineTotal),
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            const SizedBox(width: 4),
            IconButton(
              tooltip: 'Remove',
              visualDensity: VisualDensity.compact,
              onPressed: onRemove,
              icon: const Icon(Icons.delete_outline),
            ),
          ],
        ),
      ),
    );
  }
}

class CouponBox extends StatelessWidget {
  const CouponBox({
    required this.value,
    required this.appliedCode,
    required this.discountTotal,
    required this.onChanged,
    required this.onApply,
    required this.onRemove,
    super.key,
  });

  final String value;
  final String appliedCode;
  final double discountTotal;
  final ValueChanged<String> onChanged;
  final VoidCallback onApply;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Coupon', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    decoration: const InputDecoration(
                      labelText: 'Coupon code',
                      border: OutlineInputBorder(),
                    ),
                    textCapitalization: TextCapitalization.characters,
                    onChanged: onChanged,
                    controller: TextEditingController(text: value)
                      ..selection = TextSelection.collapsed(
                        offset: value.length,
                      ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(onPressed: onApply, child: const Text('Apply')),
              ],
            ),
            if (appliedCode.isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Chip(
                    label: Text('$appliedCode saves ${money(discountTotal)}'),
                  ),
                  TextButton(onPressed: onRemove, child: const Text('Remove')),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
