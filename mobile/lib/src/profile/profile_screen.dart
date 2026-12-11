import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../app_config.dart';
import '../api/ecommerce_api_client.dart' show isAllowedImageUpload;
import '../auth/auth_screen.dart';
import '../models/mobile_models.dart';
import '../orders/order_widgets.dart';
import '../widgets/common_widgets.dart';

Future<void> unregisterCurrentNotificationToken() async {
  final user = FirebaseAuth.instance.currentUser;
  if (user == null) return;

  try {
    final token = await FirebaseMessaging.instance.getToken();
    if (token != null && token.isNotEmpty) {
      await FirebaseFirestore.instance.collection('users').doc(user.uid).set({
        'notificationToken': FieldValue.delete(),
        'notificationTokenUpdatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    }
    await FirebaseMessaging.instance.deleteToken();
  } catch (error, stack) {
    debugPrint('Push notification unregister failed: $error');
    if (!kDebugMode) {
      await FirebaseCrashlytics.instance.recordError(
        error,
        stack,
        fatal: false,
      );
    }
  }
}

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  bool uploadingAvatar = false;
  bool savingProfile = false;

  Future<void> _openProfileEditor(
    User user, {
    required String displayName,
    required String handle,
    required String location,
  }) async {
    final input = await showDialog<ProfileEditInput>(
      context: context,
      builder: (context) => ProfileEditorDialog(
        displayName: displayName,
        handle: handle,
        location: location,
      ),
    );
    if (input == null) return;
    setState(() => savingProfile = true);
    try {
      final nextHandle = input.handle
          .toLowerCase()
          .replaceAll(RegExp(r'[^a-z0-9._-]'), '')
          .replaceAll(RegExp(r'^@+'), '');
      await FirebaseFirestore.instance.collection('users').doc(user.uid).set({
        'displayName': input.displayName,
        'handle': nextHandle,
        'location': input.location,
      }, SetOptions(merge: true));
      if (user.displayName != input.displayName) {
        await user.updateDisplayName(input.displayName);
      }
      if (mounted) showSnack(context, 'Profile updated.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => savingProfile = false);
    }
  }

  Future<void> _updateProfileImage(User user, String currentPhotoUrl) async {
    final image = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 720,
      imageQuality: 85,
    );
    if (image == null) return;

    setState(() => uploadingAvatar = true);
    try {
      final bytes = await image.readAsBytes();
      final contentType = image.mimeType ?? 'image/jpeg';
      if (!isAllowedImageUpload(
        bytes: bytes.length,
        contentType: contentType,
        maxBytes: AppConfig.avatarUploadMaxBytes,
      )) {
        throw Exception('Profile images must be image files up to 5 MB.');
      }
      final extension = contentType.contains('png') ? 'png' : 'jpg';
      final avatarRef = FirebaseStorage.instance.ref(
        'user-avatars/${user.uid}/profile-${DateTime.now().millisecondsSinceEpoch}.$extension',
      );
      await avatarRef.putData(
        bytes,
        SettableMetadata(contentType: contentType),
      );
      final photoUrl = await avatarRef.getDownloadURL();
      await FirebaseFirestore.instance.collection('users').doc(user.uid).set({
        'photoURL': photoUrl,
      }, SetOptions(merge: true));
      await user.updatePhotoURL(photoUrl);
      if (mounted) {
        showSnack(
          context,
          currentPhotoUrl.isEmpty
              ? 'Profile image uploaded.'
              : 'Profile image updated.',
        );
      }
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => uploadingAvatar = false);
    }
  }

  Future<void> _openPrivacyPolicy() async {
    final uri = Uri.tryParse(AppConfig.privacyPolicyUrl);
    if (uri == null || uri.scheme.isEmpty || uri.host.isEmpty) {
      showSnack(context, 'Privacy policy link is not configured.');
      return;
    }
    final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!opened && mounted) {
      showSnack(context, 'Privacy policy could not be opened.');
    }
  }

  Future<void> _sendPasswordReset(User user) async {
    final email = user.email?.trim() ?? '';
    if (email.isEmpty) {
      showSnack(context, 'This account does not have an email address.');
      return;
    }
    try {
      await FirebaseAuth.instance.sendPasswordResetEmail(email: email);
      if (mounted) showSnack(context, 'Password reset email sent.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    }
  }

  Future<void> _changePassword(User user) async {
    final email = user.email?.trim() ?? '';
    if (email.isEmpty) {
      showSnack(context, 'This account does not have an email address.');
      return;
    }
    final input = await showDialog<PasswordChangeInput>(
      context: context,
      builder: (_) => const PasswordChangeDialog(),
    );
    if (input == null) return;
    try {
      final credential = EmailAuthProvider.credential(
        email: email,
        password: input.currentPassword,
      );
      await user.reauthenticateWithCredential(credential);
      await user.updatePassword(input.newPassword);
      if (mounted) showSnack(context, 'Password changed.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    }
  }

  Future<void> _sendVerificationEmail(User user) async {
    try {
      await user.sendEmailVerification();
      if (mounted) {
        showSnack(context, 'Verification email sent. Check your inbox.');
      }
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    }
  }

  Future<void> _refreshVerification(User user) async {
    try {
      await user.reload();
      final refreshedUser = FirebaseAuth.instance.currentUser;
      if (refreshedUser?.emailVerified ?? false) {
        await refreshedUser!.getIdToken(true);
      }
      if (!mounted) {
        return;
      }
      setState(() {});
      if (refreshedUser?.emailVerified ?? false) {
        showSnack(context, 'Your email is verified. You can now use Baanto.');
      } else {
        showSnack(
          context,
          'Your email is not verified yet. Open the verification link, then try again.',
        );
      }
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    }
  }

  Future<void> _signOut() async {
    await unregisterCurrentNotificationToken();
    await GoogleSignIn.instance.signOut();
    await FirebaseAuth.instance.signOut();
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<User?>(
      stream: FirebaseAuth.instance.authStateChanges(),
      builder: (context, snapshot) {
        final user = snapshot.data;
        if (user == null) return const AuthScreen();

        return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
          stream: FirebaseFirestore.instance
              .collection('users')
              .doc(user.uid)
              .snapshots(),
          builder: (context, profileSnapshot) {
            final profile =
                profileSnapshot.data?.data() ?? const <String, dynamic>{};
            final displayName = stringValue(
              profile['displayName'],
              user.displayName ?? user.email?.split('@').first ?? 'Member',
            );
            final email = stringValue(profile['email'], user.email ?? '');
            final handle = stringValue(profile['handle'], '');
            final profileLocation = stringValue(profile['location'], '');
            final location = profileLocation.isEmpty
                ? 'Not set'
                : profileLocation;
            final photoUrl = stringValue(
              profile['photoURL'],
              user.photoURL ?? '',
            );
            final accountStatus = stringValue(
              profile['accountStatus'],
              'active',
            );
            final canResetPassword = user.providerData.any(
              (provider) => provider.providerId == 'password',
            );

            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                ProfileHeaderCard(
                  displayName: displayName,
                  email: email,
                  photoUrl: photoUrl,
                  location: location,
                  uploadingAvatar: uploadingAvatar,
                  onUpdatePhoto: () => _updateProfileImage(user, photoUrl),
                ),
                const SizedBox(height: 12),
                if (!user.emailVerified && email.isNotEmpty) ...[
                  Card(
                    color: Theme.of(context).colorScheme.errorContainer,
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(
                                Icons.mark_email_unread_outlined,
                                color: Theme.of(
                                  context,
                                ).colorScheme.onErrorContainer,
                              ),
                              const SizedBox(width: 10),
                              Text(
                                'Verify your email',
                                style: Theme.of(context).textTheme.titleMedium
                                    ?.copyWith(
                                      fontWeight: FontWeight.w700,
                                      color: Theme.of(
                                        context,
                                      ).colorScheme.onErrorContainer,
                                    ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(
                            'Verify your email before you can give, request, save, or message about items.',
                            style: TextStyle(
                              color: Theme.of(
                                context,
                              ).colorScheme.onErrorContainer,
                            ),
                          ),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              OutlinedButton(
                                onPressed: () => _sendVerificationEmail(user),
                                child: const Text('Resend email'),
                              ),
                              FilledButton(
                                onPressed: () => _refreshVerification(user),
                                child: const Text("I've verified"),
                              ),
                            ],
                          ),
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
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Account details',
                                style: Theme.of(context).textTheme.titleMedium,
                              ),
                            ),
                            IconButton(
                              tooltip: 'Edit profile',
                              onPressed: savingProfile
                                  ? null
                                  : () => _openProfileEditor(
                                      user,
                                      displayName: displayName,
                                      handle: handle,
                                      location: profileLocation,
                                    ),
                              icon: savingProfile
                                  ? const SizedBox.square(
                                      dimension: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Icon(Icons.edit_outlined),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        ProfileDetailRow(
                          icon: Icons.alternate_email,
                          label: 'Handle',
                          value: handle.isEmpty ? 'Not set' : '@$handle',
                        ),
                        ProfileDetailRow(
                          icon: Icons.location_on_outlined,
                          label: 'Location',
                          value: location,
                        ),
                        ProfileDetailRow(
                          icon: Icons.verified_user_outlined,
                          label: 'Status',
                          value: orderStatusLabel(accountStatus),
                        ),
                      ],
                    ),
                  ),
                ),
                if (canResetPassword) ...[
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    onPressed: () => _changePassword(user),
                    icon: const Icon(Icons.password_outlined),
                    label: const Text('Change password'),
                  ),
                  TextButton(
                    onPressed: () => _sendPasswordReset(user),
                    child: const Text('Forgot your current password?'),
                  ),
                ],
                OutlinedButton.icon(
                  onPressed: _openPrivacyPolicy,
                  icon: const Icon(Icons.privacy_tip_outlined),
                  label: const Text('Privacy policy'),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _signOut,
                  icon: const Icon(Icons.logout),
                  label: const Text('Sign out'),
                ),
              ],
            );
          },
        );
      },
    );
  }
}

class ProfileEditInput {
  const ProfileEditInput({
    required this.displayName,
    required this.handle,
    required this.location,
  });

  final String displayName;
  final String handle;
  final String location;
}

class PasswordChangeInput {
  const PasswordChangeInput({
    required this.currentPassword,
    required this.newPassword,
  });

  final String currentPassword;
  final String newPassword;
}

class PasswordChangeDialog extends StatefulWidget {
  const PasswordChangeDialog({super.key});

  @override
  State<PasswordChangeDialog> createState() => _PasswordChangeDialogState();
}

class _PasswordChangeDialogState extends State<PasswordChangeDialog> {
  final formKey = GlobalKey<FormState>();
  final currentPassword = TextEditingController();
  final newPassword = TextEditingController();
  final confirmPassword = TextEditingController();

  @override
  void dispose() {
    currentPassword.dispose();
    newPassword.dispose();
    confirmPassword.dispose();
    super.dispose();
  }

  void _submit() {
    if (!formKey.currentState!.validate()) return;
    Navigator.of(context).pop(
      PasswordChangeInput(
        currentPassword: currentPassword.text,
        newPassword: newPassword.text,
      ),
    );
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Change password'),
    content: Form(
      key: formKey,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextFormField(
            controller: currentPassword,
            obscureText: true,
            autofillHints: const [AutofillHints.password],
            decoration: const InputDecoration(labelText: 'Current password'),
            validator: (value) =>
                (value ?? '').isEmpty ? 'Enter your current password' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: newPassword,
            obscureText: true,
            autofillHints: const [AutofillHints.newPassword],
            decoration: const InputDecoration(labelText: 'New password'),
            validator: (value) =>
                (value ?? '').length < 6 ? 'Use at least 6 characters' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: confirmPassword,
            obscureText: true,
            autofillHints: const [AutofillHints.newPassword],
            decoration: const InputDecoration(
              labelText: 'Confirm new password',
            ),
            validator: (value) =>
                value != newPassword.text ? 'Passwords do not match' : null,
            onFieldSubmitted: (_) => _submit(),
          ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: const Text('Cancel'),
      ),
      FilledButton(onPressed: _submit, child: const Text('Change password')),
    ],
  );
}

class ProfileEditorDialog extends StatefulWidget {
  const ProfileEditorDialog({
    required this.displayName,
    required this.handle,
    required this.location,
    super.key,
  });

  final String displayName;
  final String handle;
  final String location;

  @override
  State<ProfileEditorDialog> createState() => _ProfileEditorDialogState();
}

class _ProfileEditorDialogState extends State<ProfileEditorDialog> {
  final formKey = GlobalKey<FormState>();
  late final TextEditingController nameController;
  late final TextEditingController handleController;
  late final TextEditingController locationController;

  @override
  void initState() {
    super.initState();
    nameController = TextEditingController(text: widget.displayName);
    handleController = TextEditingController(text: widget.handle);
    locationController = TextEditingController(text: widget.location);
  }

  @override
  void dispose() {
    nameController.dispose();
    handleController.dispose();
    locationController.dispose();
    super.dispose();
  }

  String? _required(String? value) {
    return value == null || value.trim().isEmpty ? 'Required' : null;
  }

  String? _handleError(String? value) {
    final handle = (value ?? '').trim();
    if (handle.isEmpty) return null;
    final normalized = handle.replaceAll(RegExp(r'^@+'), '');
    if (!RegExp(r'^[A-Za-z0-9._-]{3,30}$').hasMatch(normalized)) {
      return 'Use 3-30 letters, numbers, dots, dashes, or underscores';
    }
    return null;
  }

  void _submit() {
    if (!formKey.currentState!.validate()) return;
    Navigator.of(context).pop(
      ProfileEditInput(
        displayName: nameController.text.trim(),
        handle: handleController.text.trim().replaceAll(RegExp(r'^@+'), ''),
        location: locationController.text.trim(),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Edit profile'),
      content: Form(
        key: formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextFormField(
              controller: nameController,
              textCapitalization: TextCapitalization.words,
              validator: _required,
              decoration: const InputDecoration(
                labelText: 'Display name',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: handleController,
              validator: _handleError,
              decoration: const InputDecoration(
                labelText: 'Handle',
                prefixText: '@',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: locationController,
              textCapitalization: TextCapitalization.words,
              validator: _required,
              decoration: const InputDecoration(
                labelText: 'Location',
                hintText: 'City, state, or country',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton.icon(
          onPressed: _submit,
          icon: const Icon(Icons.save_outlined),
          label: const Text('Save'),
        ),
      ],
    );
  }
}

class ProfileHeaderCard extends StatelessWidget {
  const ProfileHeaderCard({
    required this.displayName,
    required this.email,
    required this.photoUrl,
    required this.location,
    required this.uploadingAvatar,
    required this.onUpdatePhoto,
    super.key,
  });

  final String displayName;
  final String email;
  final String photoUrl;
  final String location;
  final bool uploadingAvatar;
  final VoidCallback onUpdatePhoto;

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
                ProfileAvatar(photoUrl: photoUrl, fallbackText: displayName),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        displayName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      if (email.isNotEmpty)
                        Text(
                          email,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ProfileInfoChip(
                  icon: Icons.location_on_outlined,
                  label: location,
                ),
              ],
            ),
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: uploadingAvatar ? null : onUpdatePhoto,
                icon: uploadingAvatar
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.photo_camera_outlined),
                label: Text(
                  uploadingAvatar
                      ? 'Uploading...'
                      : photoUrl.isEmpty
                      ? 'Upload profile image'
                      : 'Update profile image',
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class ProfileInfoChip extends StatelessWidget {
  const ProfileInfoChip({required this.icon, required this.label, super.key});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Chip(
      avatar: Icon(icon, size: 16),
      label: Text(label),
      visualDensity: VisualDensity.compact,
    );
  }
}

class AddressManagementCard extends StatelessWidget {
  const AddressManagementCard({
    required this.addressBook,
    required this.onAdd,
    required this.onEdit,
    required this.onDelete,
    required this.onSetPrimary,
    super.key,
  });

  final AddressBook addressBook;
  final VoidCallback onAdd;
  final ValueChanged<UserAddress> onEdit;
  final ValueChanged<UserAddress> onDelete;
  final ValueChanged<UserAddress> onSetPrimary;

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
                    'Shipping addresses',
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
            if (addressBook.addresses.isEmpty)
              const Text('No saved addresses yet.')
            else
              ...addressBook.addresses.map(
                (address) => AddressCard(
                  address: address,
                  isPrimary: address.id == addressBook.primaryAddressId,
                  onEdit: () => onEdit(address),
                  onDelete: () => onDelete(address),
                  onSetPrimary: () => onSetPrimary(address),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class AddressCard extends StatelessWidget {
  const AddressCard({
    required this.address,
    required this.isPrimary,
    required this.onEdit,
    required this.onDelete,
    required this.onSetPrimary,
    super.key,
  });

  final UserAddress address;
  final bool isPrimary;
  final VoidCallback onEdit;
  final VoidCallback onDelete;
  final VoidCallback onSetPrimary;

  @override
  Widget build(BuildContext context) {
    final missingFields = missingAddressFields(address);
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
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
                  address.displayLabel,
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              if (isPrimary) const Chip(label: Text('Primary')),
            ],
          ),
          const SizedBox(height: 6),
          ...address.summaryLines.map((line) => Text(line)),
          if (missingFields.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              'Missing: ${missingFields.join(', ')}',
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          ],
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              OutlinedButton.icon(
                onPressed: onEdit,
                icon: const Icon(Icons.edit_outlined),
                label: const Text('Edit'),
              ),
              OutlinedButton.icon(
                onPressed: isPrimary ? null : onSetPrimary,
                icon: const Icon(Icons.check_circle_outline),
                label: const Text('Primary'),
              ),
              TextButton.icon(
                onPressed: onDelete,
                icon: const Icon(Icons.delete_outline),
                label: const Text('Delete'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class AddressEditorDialog extends StatefulWidget {
  const AddressEditorDialog({this.address, super.key});

  final UserAddress? address;

  @override
  State<AddressEditorDialog> createState() => _AddressEditorDialogState();
}

class _AddressEditorDialogState extends State<AddressEditorDialog> {
  final formKey = GlobalKey<FormState>();
  late final TextEditingController labelController;
  late final TextEditingController recipientNameController;
  late final TextEditingController street1Controller;
  late final TextEditingController street2Controller;
  late final TextEditingController cityController;
  late final TextEditingController stateController;
  late final TextEditingController postalCodeController;
  late final TextEditingController countryController;
  late final TextEditingController phoneController;

  @override
  void initState() {
    super.initState();
    final address = widget.address;
    labelController = TextEditingController(text: address?.label ?? '');
    recipientNameController = TextEditingController(
      text: address?.recipientName ?? '',
    );
    street1Controller = TextEditingController(text: address?.street1 ?? '');
    street2Controller = TextEditingController(text: address?.street2 ?? '');
    cityController = TextEditingController(text: address?.city ?? '');
    stateController = TextEditingController(text: address?.state ?? '');
    postalCodeController = TextEditingController(
      text: address?.postalCode ?? '',
    );
    countryController = TextEditingController(text: address?.country ?? 'PK');
    phoneController = TextEditingController(text: address?.phone ?? '');
  }

  @override
  void dispose() {
    labelController.dispose();
    recipientNameController.dispose();
    street1Controller.dispose();
    street2Controller.dispose();
    cityController.dispose();
    stateController.dispose();
    postalCodeController.dispose();
    countryController.dispose();
    phoneController.dispose();
    super.dispose();
  }

  String? _requiredValue(String? value) {
    return value == null || value.trim().isEmpty ? 'Required' : null;
  }

  String? _postalCodeError(String? value) {
    final text = value?.trim() ?? '';
    if (text.isEmpty) return 'Required';
    if (!RegExp(r'^[A-Za-z0-9][A-Za-z0-9 -]{2,11}$').hasMatch(text)) {
      return 'Use 3-12 letters or numbers';
    }
    return null;
  }

  String? _phoneError(String? value) {
    final text = value?.trim() ?? '';
    if (text.isEmpty) return null;
    if (!RegExp(r'^\+?[0-9 ()-]{7,20}$').hasMatch(text)) {
      return 'Enter a valid phone number';
    }
    return null;
  }

  String? _countryError(String? value) {
    final text = value?.trim() ?? '';
    if (text.isEmpty) return 'Required';
    if (text.length < 2) return 'Use at least 2 characters';
    return null;
  }

  void _submit() {
    if (!formKey.currentState!.validate()) return;
    final address = UserAddress(
      id:
          widget.address?.id ??
          'address-${DateTime.now().millisecondsSinceEpoch}',
      label: labelController.text.trim(),
      recipientName: recipientNameController.text.trim(),
      street1: street1Controller.text.trim(),
      street2: street2Controller.text.trim(),
      city: cityController.text.trim(),
      state: stateController.text.trim(),
      postalCode: postalCodeController.text.trim(),
      country: countryController.text.trim(),
      phone: phoneController.text.trim(),
    );
    Navigator.of(context).pop(address);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.address == null ? 'Add address' : 'Edit address'),
      content: SingleChildScrollView(
        child: Form(
          key: formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextFormField(
                controller: labelController,
                decoration: const InputDecoration(labelText: 'Label'),
              ),
              TextFormField(
                controller: recipientNameController,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Recipient name'),
                validator: _requiredValue,
              ),
              TextFormField(
                controller: street1Controller,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Street'),
                validator: _requiredValue,
              ),
              TextFormField(
                controller: street2Controller,
                decoration: const InputDecoration(labelText: 'Street 2'),
              ),
              TextFormField(
                controller: cityController,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'City'),
                validator: _requiredValue,
              ),
              TextFormField(
                controller: stateController,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'State'),
                validator: _requiredValue,
              ),
              TextFormField(
                controller: postalCodeController,
                decoration: const InputDecoration(labelText: 'Postcode'),
                keyboardType: TextInputType.streetAddress,
                validator: _postalCodeError,
              ),
              TextFormField(
                controller: countryController,
                decoration: const InputDecoration(labelText: 'Country'),
                textCapitalization: TextCapitalization.characters,
                validator: _countryError,
              ),
              TextFormField(
                controller: phoneController,
                decoration: const InputDecoration(labelText: 'Phone'),
                keyboardType: TextInputType.phone,
                validator: _phoneError,
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(onPressed: _submit, child: const Text('Save')),
      ],
    );
  }
}

class ProfileDetailRow extends StatelessWidget {
  const ProfileDetailRow({
    required this.icon,
    required this.label,
    required this.value,
    super.key,
  });

  final IconData icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 20, color: Theme.of(context).colorScheme.primary),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: Theme.of(context).textTheme.labelMedium),
                const SizedBox(height: 2),
                Text(value),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
