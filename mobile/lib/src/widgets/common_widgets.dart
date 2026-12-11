import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

const mobileListPageSize = 10;

int mobileTotalPages(int itemCount, {int pageSize = mobileListPageSize}) =>
    itemCount <= 0 ? 1 : ((itemCount - 1) ~/ pageSize) + 1;

int clampedMobilePage(
  int page,
  int itemCount, {
  int pageSize = mobileListPageSize,
}) {
  final totalPages = mobileTotalPages(itemCount, pageSize: pageSize);
  return page.clamp(0, totalPages - 1);
}

class MobilePaginationControls extends StatelessWidget {
  const MobilePaginationControls({
    required this.currentPage,
    required this.totalPages,
    required this.startItem,
    required this.endItem,
    required this.totalItems,
    required this.onPrevious,
    required this.onNext,
    super.key,
  });

  final int currentPage;
  final int totalPages;
  final int startItem;
  final int endItem;
  final int totalItems;
  final VoidCallback? onPrevious;
  final VoidCallback? onNext;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Showing $startItem-$endItem of $totalItems',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium,
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                IconButton.outlined(
                  tooltip: 'Previous page',
                  onPressed: onPrevious,
                  icon: const Icon(Icons.chevron_left),
                ),
                Expanded(
                  child: Text(
                    'Page ${currentPage + 1} of $totalPages',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.labelLarge,
                  ),
                ),
                IconButton.filled(
                  tooltip: 'Next page',
                  onPressed: onNext,
                  icon: const Icon(Icons.chevron_right),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class AuthGate extends StatelessWidget {
  const AuthGate({required this.builder, super.key});

  final Widget Function(User user) builder;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, snapshot) {
        final user = snapshot.data;
        if (user == null) return const AuthRequired();
        return builder(user);
      },
    );
  }
}

class AuthRequired extends StatelessWidget {
  const AuthRequired({super.key});

  @override
  Widget build(BuildContext context) {
    return const EmptyState(
      icon: Icons.lock_outline,
      title: 'Sign in required',
      message: 'Open Profile to sign in before using this buyer feature.',
    );
  }
}

class ListingImage extends StatelessWidget {
  const ListingImage({
    required this.url,
    this.size,
    this.height,
    this.radius = 16,
    super.key,
  });

  final String url;
  final double? size;
  final double? height;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final width = size ?? double.infinity;
    final imageHeight = size ?? height ?? 160;
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: Container(
        width: width,
        height: imageHeight,
        color: Theme.of(context).colorScheme.surfaceContainerHighest,
        child: url.isEmpty
            ? const Icon(Icons.image_outlined, size: 40)
            : Image.network(
                url,
                fit: BoxFit.cover,
                loadingBuilder: (context, child, loadingProgress) {
                  if (loadingProgress == null) return child;
                  return Center(
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      value: loadingProgress.expectedTotalBytes == null
                          ? null
                          : loadingProgress.cumulativeBytesLoaded /
                                loadingProgress.expectedTotalBytes!,
                    ),
                  );
                },
                errorBuilder: (_, __, ___) => Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: const [
                    Icon(Icons.broken_image_outlined),
                    SizedBox(height: 6),
                    Text('Image unavailable'),
                  ],
                ),
              ),
      ),
    );
  }
}

class SummaryRow extends StatelessWidget {
  const SummaryRow({
    required this.label,
    required this.value,
    this.isTotal = false,
    super.key,
  });

  final String label;
  final String value;
  final bool isTotal;

  @override
  Widget build(BuildContext context) {
    final style = isTotal
        ? Theme.of(context).textTheme.titleLarge
        : Theme.of(context).textTheme.bodyLarge;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: style),
          Text(value, style: style?.copyWith(fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}

class LoadingSkeletonList extends StatelessWidget {
  const LoadingSkeletonList({this.itemCount = 5, super.key});

  final int itemCount;

  @override
  Widget build(BuildContext context) {
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      physics: const AlwaysScrollableScrollPhysics(),
      itemCount: itemCount,
      separatorBuilder: (_, __) => const SizedBox(height: 12),
      itemBuilder: (context, index) => const SkeletonCard(),
    );
  }
}

class SkeletonCard extends StatelessWidget {
  const SkeletonCard({super.key});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SkeletonBox(width: 72, height: 72, radius: 12),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: const [
                  SkeletonBox(width: 180, height: 18),
                  SizedBox(height: 10),
                  SkeletonBox(width: double.infinity, height: 14),
                  SizedBox(height: 8),
                  SkeletonBox(width: 120, height: 14),
                  SizedBox(height: 14),
                  SkeletonBox(width: 96, height: 32, radius: 16),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class SkeletonBox extends StatelessWidget {
  const SkeletonBox({
    required this.width,
    required this.height,
    this.radius = 8,
    super.key,
  });

  final double width;
  final double height;
  final double radius;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(radius),
      ),
    );
  }
}

class RefreshableEmptyState extends StatelessWidget {
  const RefreshableEmptyState({
    required this.icon,
    required this.title,
    required this.message,
    required this.onRefresh,
    super.key,
  });

  final IconData icon;
  final String title;
  final String message;
  final Future<void> Function() onRefresh;

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          SizedBox(height: MediaQuery.sizeOf(context).height * 0.16),
          EmptyState(icon: icon, title: title, message: message),
        ],
      ),
    );
  }
}

class RetryEmptyState extends StatelessWidget {
  const RetryEmptyState({
    required this.icon,
    required this.title,
    required this.message,
    required this.onRetry,
    super.key,
  });

  final IconData icon;
  final String title;
  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 48),
            const SizedBox(height: 12),
            Text(
              title,
              style: Theme.of(context).textTheme.titleLarge,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 8),
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: 16),
            OutlinedButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh),
              label: const Text('Try again'),
            ),
          ],
        ),
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({
    required this.icon,
    required this.title,
    required this.message,
    super.key,
  });

  final IconData icon;
  final String title;
  final String message;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 56, color: Theme.of(context).colorScheme.primary),
            const SizedBox(height: 16),
            Text(
              title,
              style: Theme.of(context).textTheme.headlineSmall,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 8),
            Text(message, textAlign: TextAlign.center),
          ],
        ),
      ),
    );
  }
}

void showSnack(BuildContext context, String message) {
  final messenger = ScaffoldMessenger.of(context);
  messenger.hideCurrentSnackBar();
  messenger.showSnackBar(SnackBar(content: Text(message)));
}

String cleanError(Object error) {
  if (error is FirebaseAuthException) {
    switch (error.code) {
      case 'email-already-in-use':
        return 'An account already exists for this email. Sign in instead, or use Forgot password to set a password.';
      case 'operation-not-allowed':
        return 'Email and password sign-in is not enabled yet. Enable it in Firebase Authentication.';
      case 'invalid-email':
        return 'Enter a valid email address.';
      case 'weak-password':
        return 'Choose a password with at least 6 characters.';
      case 'user-not-found':
      case 'wrong-password':
      case 'invalid-credential':
        return 'Incorrect email or password. Try again or use Forgot password.';
      case 'too-many-requests':
        return 'Too many attempts. Please wait a little and try again.';
      case 'requires-recent-login':
        return 'Sign in again, then try changing your password.';
      case 'network-request-failed':
        return 'Network unavailable. Check your connection and try again.';
    }
  }
  final text = error.toString().replaceFirst('Exception: ', '').trim();
  if (text.contains('firebase_auth/')) {
    return 'Authentication failed. Check your email and password.';
  }
  if (text.contains('network-request-failed') ||
      text.contains('SocketException')) {
    return 'Network unavailable. Check your connection and try again.';
  }
  if (text.contains('TimeoutException')) {
    return 'Request timed out. Check your connection and try again.';
  }
  if (text.contains('App Check token is required') ||
      text.contains('App Check token is invalid')) {
    return 'App security verification failed. Update the app or try again later.';
  }
  if (text.contains('permission-denied')) {
    return 'You do not have permission to do that.';
  }
  return text.isEmpty ? 'Something went wrong. Please try again.' : text;
}

String shortId(String value) =>
    value.length <= 6 ? value : value.substring(0, 6);

String shortDateTime(DateTime? value) {
  if (value == null) return '';
  return DateFormat('d MMM, h:mma').format(value).toLowerCase();
}

class ProfileAvatar extends StatelessWidget {
  const ProfileAvatar({
    required this.photoUrl,
    required this.fallbackText,
    super.key,
  });

  final String photoUrl;
  final String fallbackText;

  @override
  Widget build(BuildContext context) {
    final initial = fallbackText.trim().isEmpty
        ? 'E'
        : fallbackText.trim().substring(0, 1).toUpperCase();
    return CircleAvatar(
      radius: 44,
      backgroundImage: photoUrl.isEmpty ? null : NetworkImage(photoUrl),
      child: photoUrl.isEmpty
          ? Text(initial, style: Theme.of(context).textTheme.headlineMedium)
          : null,
    );
  }
}
