import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../api/ecommerce_api_client.dart';
import '../app_config.dart';
import '../auth/profile_helpers.dart';
import '../models/mobile_models.dart';
import '../utils/mobile_image_variants.dart';
import '../widgets/common_widgets.dart';

class MessagesScreen extends StatefulWidget {
  const MessagesScreen({required this.api, super.key});

  static final targetConversationNotifier = ValueNotifier<String>('');

  final EcommerceApiClient api;

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  ConversationSummary? selectedConversation;
  String pendingTargetConversationId = '';

  @override
  void initState() {
    super.initState();
    MessagesScreen.targetConversationNotifier.addListener(
      _handleTargetConversation,
    );
  }

  @override
  void dispose() {
    MessagesScreen.targetConversationNotifier.removeListener(
      _handleTargetConversation,
    );
    super.dispose();
  }

  void _handleTargetConversation() {
    final conversationId = MessagesScreen.targetConversationNotifier.value;
    if (conversationId.isEmpty) return;
    MessagesScreen.targetConversationNotifier.value = '';
    setState(() {
      pendingTargetConversationId = conversationId;
      selectedConversation = null;
    });
  }

  Future<void> _openConversation(
    User user,
    ConversationSummary conversation,
  ) async {
    setState(() => selectedConversation = conversation);
    try {
      await widget.api.post(
        '/api/messages',
        user: user,
        body: {'action': 'mark_seen', 'conversationId': conversation.id},
      );
    } catch (_) {
      // Read receipts should not block opening the thread.
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthGate(
      builder: (user) => StreamBuilder<List<ConversationSummary>>(
        stream: conversationSummariesForUser(user),
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return EmptyState(
              icon: Icons.error_outline,
              title: 'Messages could not be loaded',
              message: cleanError(snapshot.error ?? 'Unknown error'),
            );
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final conversations = snapshot.data!;

          if (pendingTargetConversationId.isNotEmpty) {
            final target = conversations
                .where(
                  (conversation) =>
                      conversation.id == pendingTargetConversationId,
                )
                .firstOrNull;
            if (target != null) {
              pendingTargetConversationId = '';
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (mounted) _openConversation(user, target);
              });
            }
          }

          final currentSelection = selectedConversation == null
              ? null
              : conversations
                    .where(
                      (conversation) =>
                          conversation.id == selectedConversation!.id,
                    )
                    .firstOrNull;
          if (selectedConversation != null && currentSelection == null) {
            selectedConversation = null;
          }

          if (currentSelection != null) {
            return MessageThreadPanel(
              user: user,
              api: widget.api,
              conversation: currentSelection,
              onBack: () => setState(() => selectedConversation = null),
            );
          }

          if (conversations.isEmpty) {
            return const EmptyState(
              icon: Icons.chat_bubble_outline,
              title: 'No messages yet',
              message:
                  'Contact a seller from a listing to start a conversation.',
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemBuilder: (context, index) => ConversationTile(
              conversation: conversations[index],
              currentUserId: user.uid,
              onTap: () => _openConversation(user, conversations[index]),
            ),
            separatorBuilder: (context, index) => const SizedBox(height: 8),
            itemCount: conversations.length,
          );
        },
      ),
    );
  }
}

class ConversationTile extends StatelessWidget {
  const ConversationTile({
    required this.conversation,
    required this.currentUserId,
    required this.onTap,
    super.key,
  });

  final ConversationSummary conversation;
  final String currentUserId;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final unread =
        conversation.isUnread &&
        conversation.lastMessageSenderId != currentUserId;
    final title = conversation.titleFor(currentUserId);
    return Card(
      child: ListTile(
        onTap: onTap,
        leading: ProfileAvatar(
          photoUrl: conversation.photoFor(currentUserId),
          fallbackText: title,
        ),
        title: Row(
          children: [
            Expanded(
              child: Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontWeight: unread ? FontWeight.w800 : FontWeight.w600,
                ),
              ),
            ),
            if (conversation.lastMessageAt != null)
              Text(
                shortDateTime(conversation.lastMessageAt),
                style: Theme.of(context).textTheme.labelSmall,
              ),
          ],
        ),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              conversation.listingTitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 2),
            Text(
              conversation.lastMessageText.isEmpty
                  ? 'Open conversation'
                  : conversation.lastMessageText,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontWeight: unread ? FontWeight.w700 : FontWeight.w400,
              ),
            ),
          ],
        ),
        trailing: unread
            ? Icon(
                Icons.circle,
                size: 10,
                color: Theme.of(context).colorScheme.primary,
              )
            : const Icon(Icons.chevron_right),
      ),
    );
  }
}

class MessageThreadPanel extends StatefulWidget {
  const MessageThreadPanel({
    required this.user,
    required this.api,
    required this.conversation,
    required this.onBack,
    super.key,
  });

  final User user;
  final EcommerceApiClient api;
  final ConversationSummary conversation;
  final VoidCallback onBack;

  @override
  State<MessageThreadPanel> createState() => _MessageThreadPanelState();
}

class _MessageThreadPanelState extends State<MessageThreadPanel> {
  final controller = TextEditingController();
  final pickedImages = <XFile>[];
  bool sending = false;

  @override
  void dispose() {
    controller.dispose();
    pickedImages.clear();
    super.dispose();
  }

  Future<void> _pickImages() async {
    if (sending) return;
    final remaining = AppConfig.maxMessageImages - pickedImages.length;
    if (remaining <= 0) {
      showSnack(context, "You can attach up to 4 images.");
      return;
    }

    final picked = await ImagePicker().pickMultiImage(
      maxWidth: 1200,
      imageQuality: 82,
    );
    if (picked.isEmpty) return;

    setState(() {
      pickedImages.addAll(picked.take(remaining));
    });
  }

  void _removePickedImage(XFile image) {
    setState(() => pickedImages.remove(image));
  }

  Future<Map<String, List<String>>> _uploadPickedImages() async {
    final uploaded = <String>[];
    final medium = <String>[];
    final thumbnails = <String>[];
    for (var index = 0; index < pickedImages.length; index += 1) {
      final image = pickedImages[index];
      final bytes = await image.readAsBytes();
      final contentType = image.mimeType ?? "image/jpeg";
      if (!isAllowedImageUpload(
        bytes: bytes.length,
        contentType: contentType,
        maxBytes: AppConfig.messageUploadMaxBytes,
      )) {
        throw Exception("Message images must be image files up to 8 MB.");
      }
      final mediumVariant = await resizedMobileImageVariant(
        bytes,
        contentType,
        maxDimension: 720,
      );
      final thumbnailVariant = await resizedMobileImageVariant(
        bytes,
        contentType,
        maxDimension: 240,
      );
      final extension = imageExtensionForContentType(contentType);
      final timestamp = DateTime.now().millisecondsSinceEpoch;
      final position = index + 1;
      final basePath =
          "conversation-images/${widget.conversation.id}/${widget.user.uid}/message-$timestamp-$position";
      final imageRef = FirebaseStorage.instance.ref(
        "$basePath-large.$extension",
      );
      final mediumRef = FirebaseStorage.instance.ref(
        "$basePath-medium.${mediumVariant.extension}",
      );
      final thumbnailRef = FirebaseStorage.instance.ref(
        "$basePath-thumbnail.${thumbnailVariant.extension}",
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
      'attachmentUrls': uploaded,
      'attachmentMediumUrls': medium,
      'attachmentThumbnailUrls': thumbnails,
    };
  }

  Future<void> _send() async {
    final body = controller.text.trim();
    if ((body.isEmpty && pickedImages.isEmpty) || sending) return;
    setState(() => sending = true);
    try {
      final profile = await userProfileData(widget.user);
      final attachments = await _uploadPickedImages();
      await widget.api.post(
        '/api/messages',
        user: widget.user,
        body: {
          'conversation': widget.conversation.toApiJson(),
          'sender': senderPayload(widget.user, profile),
          'body': body,
          'attachmentUrls': attachments['attachmentUrls'] ?? const <String>[],
          'attachmentMediumUrls':
              attachments['attachmentMediumUrls'] ?? const <String>[],
          'attachmentThumbnailUrls':
              attachments['attachmentThumbnailUrls'] ?? const <String>[],
        },
      );
      controller.clear();
      setState(() => pickedImages.clear());
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final otherName = widget.conversation.titleFor(widget.user.uid);
    return Column(
      children: [
        Material(
          color: Theme.of(context).colorScheme.surface,
          child: SafeArea(
            bottom: false,
            child: ListTile(
              leading: IconButton(
                tooltip: 'Back',
                onPressed: widget.onBack,
                icon: const Icon(Icons.arrow_back),
              ),
              title: Text(
                otherName,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              subtitle: Text(
                widget.conversation.listingTitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
            stream: FirebaseFirestore.instance
                .collection('conversations')
                .doc(widget.conversation.id)
                .collection('messages')
                .orderBy('createdAt')
                .snapshots(),
            builder: (context, snapshot) {
              if (!snapshot.hasData) {
                return const Center(child: CircularProgressIndicator());
              }
              final messages = snapshot.data!.docs
                  .map(ConversationMessage.fromDoc)
                  .toList();
              if (messages.isEmpty) {
                return const EmptyState(
                  icon: Icons.chat_bubble_outline,
                  title: 'No messages yet',
                  message: 'Send the first message to start the conversation.',
                );
              }
              return ListView.builder(
                reverse: true,
                padding: const EdgeInsets.all(16),
                itemCount: messages.length,
                itemBuilder: (context, index) {
                  final message = messages[messages.length - 1 - index];
                  return MessageBubble(
                    message: message,
                    isOwn: message.senderId == widget.user.uid,
                  );
                },
              );
            },
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (pickedImages.isNotEmpty) ...[
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: pickedImages
                        .map(
                          (image) => InputChip(
                            avatar: const Icon(Icons.image_outlined),
                            label: Text(
                              image.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            onDeleted: sending
                                ? null
                                : () => _removePickedImage(image),
                          ),
                        )
                        .toList(),
                  ),
                  const SizedBox(height: 8),
                ],
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: TextField(
                        controller: controller,
                        minLines: 1,
                        maxLines: 4,
                        textInputAction: TextInputAction.newline,
                        decoration: const InputDecoration(
                          hintText: 'Write a message',
                          border: OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton(
                      tooltip: 'Attach images',
                      onPressed: sending ? null : _pickImages,
                      icon: const Icon(Icons.photo_library_outlined),
                    ),
                    const SizedBox(width: 4),
                    IconButton.filled(
                      tooltip: 'Send',
                      onPressed: sending ? null : _send,
                      icon: sending
                          ? const SizedBox.square(
                              dimension: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.send_outlined),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class MessageBubble extends StatelessWidget {
  const MessageBubble({required this.message, required this.isOwn, super.key});

  final ConversationMessage message;
  final bool isOwn;

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    final attachmentCount = message.attachmentUrls.length;
    final attachmentNoun = attachmentCount == 1 ? "image" : "images";
    return Align(
      alignment: isOwn ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 320),
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: isOwn
              ? colorScheme.primaryContainer
              : colorScheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (message.body.isNotEmpty) Text(message.body),
            if (message.body.isEmpty && message.attachmentUrls.isNotEmpty)
              Text(
                "Sent $attachmentCount $attachmentNoun.",
                style: Theme.of(context).textTheme.bodySmall,
              ),
            if (message.attachmentUrls.isNotEmpty) ...[
              if (message.body.isNotEmpty) const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: message.attachmentUrls
                    .asMap()
                    .entries
                    .map(
                      (entry) => SizedBox(
                        width: 92,
                        child: ListingImage(
                          url:
                              message.attachmentThumbnailUrls.length > entry.key
                              ? message.attachmentThumbnailUrls[entry.key]
                              : entry.value,
                          size: 92,
                        ),
                      ),
                    )
                    .toList(),
              ),
            ],
            if (message.createdAt != null) ...[
              const SizedBox(height: 4),
              Text(
                shortDateTime(message.createdAt),
                style: Theme.of(context).textTheme.labelSmall,
              ),
            ],
          ],
        ),
      ),
    );
  }
}
