import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';

Future<void> sendConversationMessage({
  required User user,
  required Map<String, dynamic> conversation,
  required Map<String, dynamic> sender,
  required String body,
  List<String> attachmentUrls = const [],
  List<String> attachmentMediumUrls = const [],
  List<String> attachmentThumbnailUrls = const [],
}) async {
  final conversationId = conversation['id'] as String? ?? '';
  if (conversationId.isEmpty) throw StateError('Conversation is unavailable.');
  final firestore = FirebaseFirestore.instance;
  final conversationRef = firestore
      .collection('conversations')
      .doc(conversationId);
  final messageRef = conversationRef.collection('messages').doc();
  final buyerId = conversation['buyerId'] as String? ?? '';
  final sellerId = conversation['sellerId'] as String? ?? '';

  await firestore.runTransaction((transaction) async {
    final existing = await transaction.get(conversationRef);
    if (existing.exists) {
      transaction.update(conversationRef, {
        'lastMessageText': body,
        'lastMessageSenderId': user.uid,
        'lastMessageAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    } else {
      final data = Map<String, dynamic>.from(conversation)..remove('id');
      data.addAll({
        'participantIds': [buyerId, sellerId],
        'lastMessageText': body,
        'lastMessageSenderId': user.uid,
        'lastMessageAt': FieldValue.serverTimestamp(),
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
      transaction.set(conversationRef, data);
    }
    transaction.set(messageRef, {
      'senderId': user.uid,
      'senderName': sender['name'] as String? ?? 'Baanto member',
      'senderPhotoURL': sender['photoURL'] as String? ?? '',
      'body': body,
      'attachmentUrls': attachmentUrls,
      'attachmentMediumUrls': attachmentMediumUrls,
      'attachmentThumbnailUrls': attachmentThumbnailUrls,
      'createdAt': FieldValue.serverTimestamp(),
    });
  });
}
