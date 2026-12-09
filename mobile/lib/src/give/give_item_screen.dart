import 'package:flutter/material.dart';

class GiveItemScreen extends StatelessWidget {
  const GiveItemScreen({
    required this.isSignedIn,
    required this.onContinue,
    super.key,
  });

  final bool isSignedIn;
  final VoidCallback onContinue;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, 32),
      children: [
        Container(
          padding: const EdgeInsets.all(24),
          decoration: BoxDecoration(
            color: scheme.primaryContainer,
            borderRadius: BorderRadius.circular(24),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                Icons.volunteer_activism_outlined,
                color: scheme.onPrimaryContainer,
                size: 36,
              ),
              const SizedBox(height: 18),
              Text(
                'Pass something useful on',
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                  color: scheme.onPrimaryContainer,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Post an item for free and let someone nearby request it. You choose who receives it and when collection happens.',
                style: Theme.of(context).textTheme.bodyLarge?.copyWith(
                  color: scheme.onPrimaryContainer,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 28),
        Text(
          'How Baanto keeps giving simple',
          style: Theme.of(
            context,
          ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 14),
        const _GivingStep(
          icon: Icons.add_a_photo_outlined,
          title: '1. Add clear photos',
          detail: 'Show the condition honestly so people know what to expect.',
        ),
        const _GivingStep(
          icon: Icons.mark_email_unread_outlined,
          title: '2. Review requests',
          detail:
              'Choose one person privately. There is no first-come pressure.',
        ),
        const _GivingStep(
          icon: Icons.location_on_outlined,
          title: '3. Arrange collection safely',
          detail: 'Keep your exact address private until you accept a request.',
        ),
        const SizedBox(height: 24),
        FilledButton.icon(
          onPressed: onContinue,
          icon: Icon(
            isSignedIn ? Icons.add_circle_outline : Icons.person_outline,
          ),
          label: Text(
            isSignedIn ? 'Continue to give an item' : 'Sign in to give an item',
          ),
        ),
        const SizedBox(height: 12),
        Text(
          'Baanto never allows sales, deposits, or delivery charges. If someone asks for money, report them.',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant),
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}

class _GivingStep extends StatelessWidget {
  const _GivingStep({
    required this.icon,
    required this.title,
    required this.detail,
  });

  final IconData icon;
  final String title;
  final String detail;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CircleAvatar(
            backgroundColor: scheme.secondaryContainer,
            foregroundColor: scheme.onSecondaryContainer,
            child: Icon(icon),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 3),
                Text(detail),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
