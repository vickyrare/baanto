String _stringValue(Object? value) {
  if (value is String && value.trim().isNotEmpty) return value.trim();
  return '';
}

class NotificationTarget {
  const NotificationTarget({
    required this.type,
    this.conversationId = '',
    this.orderId = '',
    this.sellerOrderId = '',
    this.returnRequestId = '',
    this.listingId = '',
    this.savedDocId = '',
  });

  final String type;
  final String conversationId;
  final String orderId;
  final String sellerOrderId;
  final String returnRequestId;
  final String listingId;
  final String savedDocId;

  bool get targetsMessage =>
      type.contains('message') || conversationId.isNotEmpty;
  bool get targetsSellerSale =>
      type.contains('sale') || type.contains('seller_order');
  bool get targetsReturn =>
      type.contains('return') || returnRequestId.isNotEmpty;
  bool get targetsSaved => type.contains('saved') || savedDocId.isNotEmpty;
  bool get targetsListing => listingId.isNotEmpty;

  factory NotificationTarget.fromData(Map<String, dynamic> data) {
    String value(String key) => _stringValue(data[key]);
    return NotificationTarget(
      type: value('type').toLowerCase(),
      conversationId: value('conversationId'),
      orderId: value('orderId'),
      sellerOrderId: value('sellerOrderId'),
      returnRequestId: value('returnRequestId'),
      listingId: value('listingId'),
      savedDocId: value('savedDocId'),
    );
  }
}

String notificationTypeLabel(Map<String, dynamic> data) {
  final type = (data['type'] ?? '').toString();
  if (type.contains('message')) return 'You have a new message.';
  if (type.contains('return')) return 'A return was updated.';
  if (type.contains('sale')) return 'You have a new sale.';
  if (type.contains('order')) return 'An order was updated.';
  return '';
}
