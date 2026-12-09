import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../app_config.dart';
import '../models/mobile_models.dart';
import '../widgets/common_widgets.dart';

class PaymentProcessingPanel extends StatelessWidget {
  const PaymentProcessingPanel({
    required this.processing,
    required this.title,
    required this.message,
    required this.error,
    required this.retryLabel,
    required this.onRetry,
    this.compact = false,
    super.key,
  });

  final bool processing;
  final String title;
  final String message;
  final String error;
  final String retryLabel;
  final VoidCallback? onRetry;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final hasError = error.isNotEmpty;
    final iconColor = hasError ? colorScheme.error : colorScheme.primary;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: hasError
            ? colorScheme.errorContainer
            : colorScheme.primaryContainer,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Padding(
        padding: EdgeInsets.all(compact ? 10 : 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                if (processing)
                  SizedBox(
                    width: compact ? 16 : 18,
                    height: compact ? 16 : 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: iconColor,
                    ),
                  )
                else
                  Icon(
                    hasError ? Icons.error_outline : Icons.schedule_outlined,
                    color: iconColor,
                    size: compact ? 18 : 20,
                  ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    hasError ? 'Payment needs confirmation' : title,
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      color: hasError
                          ? colorScheme.onErrorContainer
                          : colorScheme.onPrimaryContainer,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              hasError ? error : message,
              style: TextStyle(
                color: hasError
                    ? colorScheme.onErrorContainer
                    : colorScheme.onPrimaryContainer,
              ),
            ),
            if (hasError && onRetry != null) ...[
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh_outlined),
                label: Text(retryLabel),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class PaymentReceiptCard extends StatelessWidget {
  const PaymentReceiptCard({required this.order, super.key});

  final BuyerOrder order;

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
                const Icon(Icons.check_circle_outline, color: Colors.green),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Payment received',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text('Your order is confirmed and the seller has been notified.'),
            const Divider(height: 24),
            SummaryRow(label: 'Receipt', value: shortId(order.id)),
            SummaryRow(label: 'Paid', value: money(order.total), isTotal: true),
          ],
        ),
      ),
    );
  }
}

class OrderStatusChip extends StatelessWidget {
  const OrderStatusChip({
    required this.icon,
    required this.label,
    required this.tone,
    super.key,
  });

  final IconData icon;
  final String label;
  final String tone;

  @override
  Widget build(BuildContext context) {
    final normalizedTone = tone.toLowerCase();
    final isGood = normalizedTone == 'paid' || normalizedTone == 'completed';
    final isWarning = normalizedTone == 'pending' || normalizedTone == 'placed';
    final colorScheme = Theme.of(context).colorScheme;
    final background = isGood
        ? Colors.green.shade50
        : isWarning
        ? Colors.amber.shade50
        : colorScheme.surfaceContainerHighest;
    final foreground = isGood
        ? Colors.green.shade800
        : isWarning
        ? Colors.amber.shade900
        : colorScheme.onSurfaceVariant;

    return Chip(
      avatar: Icon(icon, size: 16, color: foreground),
      label: Text(label),
      backgroundColor: background,
      labelStyle: TextStyle(color: foreground, fontWeight: FontWeight.w700),
      side: BorderSide.none,
      visualDensity: VisualDensity.compact,
    );
  }
}

String orderDateLabel(DateTime? value) {
  if (value == null) return 'Just now';
  return DateFormat('d MMM yyyy, h:mma').format(value).toLowerCase();
}

String orderStatusLabel(String value) {
  final normalized = value.trim().toLowerCase().replaceAll('_', ' ');
  if (normalized.isEmpty) return 'Placed';
  return normalized
      .split(' ')
      .map(
        (word) => word.isEmpty
            ? word
            : '${word[0].toUpperCase()}${word.substring(1)}',
      )
      .join(' ');
}

String paymentStatusLabel(String value) {
  final normalized = value.trim().toLowerCase();
  if (normalized == 'pending') return 'Payment pending';
  if (normalized == 'paid') return 'Paid';
  if (normalized == 'refunded') return 'Refunded';
  return orderStatusLabel(value);
}

String returnStatusLabel(String value) {
  final normalized = value.trim().toLowerCase();
  if (normalized == 'requested') return 'Return requested';
  if (normalized == 'approved') return 'Return approved';
  if (normalized == 'in_transit') return 'Return in transit';
  if (normalized == 'received') return 'Return received';
  if (normalized == 'declined') return 'Return declined';
  if (normalized == 'closed') return 'Return closed';
  return orderStatusLabel(value);
}

class OrderMetric extends StatelessWidget {
  const OrderMetric({
    required this.label,
    required this.value,
    this.alignEnd = false,
    super.key,
  });

  final String label;
  final String value;
  final bool alignEnd;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: alignEnd
          ? CrossAxisAlignment.end
          : CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.labelMedium),
        const SizedBox(height: 4),
        Text(
          value,
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
      ],
    );
  }
}

class BuyerOrderItemRow extends StatelessWidget {
  const BuyerOrderItemRow({required this.item, super.key});

  final BuyerOrderItem item;

  @override
  Widget build(BuildContext context) {
    final meta = [
      if (item.variantLabel.isNotEmpty) item.variantLabel,
      if (item.sellerName.isNotEmpty) 'Sold by ${item.sellerName}',
      if (item.deliveryLabel.isNotEmpty) item.deliveryLabel,
    ];

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: Theme.of(context).colorScheme.primaryContainer,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(
              Icons.inventory_2_outlined,
              color: Theme.of(context).colorScheme.onPrimaryContainer,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                if (meta.isNotEmpty)
                  Text(
                    meta.join(' · '),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                Text(
                  '${item.quantity} × ${money(item.price)}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Text(
            money(item.itemTotal),
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
        ],
      ),
    );
  }
}
