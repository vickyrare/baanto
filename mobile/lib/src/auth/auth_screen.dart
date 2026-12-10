import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:google_sign_in/google_sign_in.dart';

import '../app_config.dart';
import '../models/mobile_models.dart';
import '../widgets/common_widgets.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final formKey = GlobalKey<FormState>();
  final nameController = TextEditingController();
  final emailController = TextEditingController();
  final passwordController = TextEditingController();
  bool loading = false;
  bool creatingAccount = false;
  bool obscurePassword = true;

  @override
  void dispose() {
    nameController.dispose();
    emailController.dispose();
    passwordController.dispose();
    super.dispose();
  }

  String? _emailError(String? value) {
    final email = value?.trim() ?? '';
    if (email.isEmpty) return 'Enter your email';
    if (!email.contains('@') || !email.contains('.')) {
      return 'Enter a valid email';
    }
    return null;
  }

  String? _passwordError(String? value) {
    if ((value ?? '').length < 6) return 'Use at least 6 characters';
    return null;
  }

  String? _nameError(String? value) {
    if (!creatingAccount) return null;
    if ((value ?? '').trim().isEmpty) return 'Enter your name';
    return null;
  }

  Future<void> _syncUserProfile(User user, {String? displayName}) async {
    final name = stringValue(
      displayName,
      user.displayName ?? user.email?.split('@').first ?? 'Buyer',
    );
    if (user.displayName == null || user.displayName!.trim().isEmpty) {
      await user.updateDisplayName(name);
    }
    await FirebaseFirestore.instance.collection('users').doc(user.uid).set({
      'displayName': name,
      'email': user.email ?? emailController.text.trim(),
      'photoURL': user.photoURL ?? '',
    }, SetOptions(merge: true));
  }

  Future<void> _submitEmailAuth() async {
    if (!formKey.currentState!.validate()) return;
    setState(() => loading = true);
    try {
      final email = emailController.text.trim();
      final password = passwordController.text;
      final credential = creatingAccount
          ? await FirebaseAuth.instance.createUserWithEmailAndPassword(
              email: email,
              password: password,
            )
          : await FirebaseAuth.instance.signInWithEmailAndPassword(
              email: email,
              password: password,
            );
      final user = credential.user;
      if (user != null) {
        await _syncUserProfile(
          user,
          displayName: creatingAccount ? nameController.text.trim() : null,
        );
        if (creatingAccount && !user.emailVerified) {
          await user.sendEmailVerification();
        }
      }
      if (mounted && creatingAccount) {
        showSnack(context, 'Account created. Check your email to verify it.');
      }
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _sendPasswordReset() async {
    final email = emailController.text.trim();
    final error = _emailError(email);
    if (error != null) {
      showSnack(context, error);
      return;
    }
    setState(() => loading = true);
    try {
      await FirebaseAuth.instance.sendPasswordResetEmail(email: email);
      if (mounted) showSnack(context, 'Password reset email sent.');
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _signInWithGoogle() async {
    setState(() => loading = true);
    try {
      try {
        await GoogleSignIn.instance.signOut();
      } catch (_) {
        // Clearing a stale Google session should not block a fresh sign-in attempt.
      }

      final googleUser = await GoogleSignIn.instance.authenticate();
      final googleAuth = googleUser.authentication;
      if (googleAuth.idToken == null) {
        throw FirebaseAuthException(
          code: 'missing-google-id-token',
          message: 'Google did not return an ID token for Firebase sign-in.',
        );
      }
      final credential = GoogleAuthProvider.credential(
        idToken: googleAuth.idToken,
      );
      final result = await FirebaseAuth.instance.signInWithCredential(
        credential,
      );
      final user = result.user;
      if (user != null) await _syncUserProfile(user);
    } on GoogleSignInException catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } catch (error) {
      if (mounted) showSnack(context, cleanError(error));
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  void _toggleAuthMode() {
    setState(() => creatingAccount = !creatingAccount);
  }

  @override
  Widget build(BuildContext context) {
    final title = creatingAccount ? 'Create account' : 'Sign in';
    final actionLabel = creatingAccount ? 'Create account' : 'Sign in';
    final scheme = Theme.of(context).colorScheme;
    return ListView(
      padding: const EdgeInsets.fromLTRB(18, 20, 18, 18),
      children: [
        Card(
          clipBehavior: Clip.antiAlias,
          child: Padding(
            padding: const EdgeInsets.all(22),
            child: Form(
              key: formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Align(
                    alignment: Alignment.center,
                    child: Container(
                      width: 68,
                      height: 68,
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                          colors: [scheme.primary, const Color(0xFF22C55E)],
                        ),
                        borderRadius: BorderRadius.circular(24),
                        boxShadow: [
                          BoxShadow(
                            color: scheme.primary.withValues(alpha: 0.22),
                            blurRadius: 24,
                            offset: const Offset(0, 12),
                          ),
                        ],
                      ),
                      child: const Icon(
                        Icons.storefront_outlined,
                        color: Colors.white,
                        size: 34,
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),
                  Text(
                    title,
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Use your ${AppConfig.appName} account to save items, add to cart, and track orders.',
                    textAlign: TextAlign.center,
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      color: scheme.onSurfaceVariant,
                      height: 1.35,
                    ),
                  ),
                  const SizedBox(height: 24),
                  if (AppConfig.googleServerClientId.isNotEmpty) ...[
                    OutlinedButton.icon(
                      onPressed: loading ? null : _signInWithGoogle,
                      icon: SvgPicture.asset(
                        'assets/google_g_logo.svg',
                        width: 20,
                        height: 20,
                      ),
                      label: const Text('Continue with Google'),
                    ),
                    const SizedBox(height: 20),
                    Row(
                      children: [
                        const Expanded(child: Divider()),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 12),
                          child: Text(
                            'or',
                            style: Theme.of(context).textTheme.labelMedium,
                          ),
                        ),
                        const Expanded(child: Divider()),
                      ],
                    ),
                    const SizedBox(height: 20),
                  ],
                  if (creatingAccount) ...[
                    TextFormField(
                      controller: nameController,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Name',
                        prefixIcon: Icon(Icons.person_outline),
                        border: OutlineInputBorder(),
                      ),
                      validator: _nameError,
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextFormField(
                    controller: emailController,
                    keyboardType: TextInputType.emailAddress,
                    textInputAction: TextInputAction.next,
                    autofillHints: const [AutofillHints.email],
                    decoration: const InputDecoration(
                      labelText: 'Email',
                      prefixIcon: Icon(Icons.email_outlined),
                      border: OutlineInputBorder(),
                    ),
                    validator: _emailError,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: passwordController,
                    obscureText: obscurePassword,
                    textInputAction: TextInputAction.done,
                    autofillHints: const [AutofillHints.password],
                    decoration: InputDecoration(
                      labelText: 'Password',
                      prefixIcon: const Icon(Icons.lock_outline),
                      suffixIcon: IconButton(
                        tooltip: obscurePassword
                            ? 'Show password'
                            : 'Hide password',
                        onPressed: () =>
                            setState(() => obscurePassword = !obscurePassword),
                        icon: Icon(
                          obscurePassword
                              ? Icons.visibility_outlined
                              : Icons.visibility_off_outlined,
                        ),
                      ),
                      border: const OutlineInputBorder(),
                    ),
                    validator: _passwordError,
                    onFieldSubmitted: (_) =>
                        loading ? null : _submitEmailAuth(),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: loading ? null : _submitEmailAuth,
                    icon: loading
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Icon(
                            creatingAccount
                                ? Icons.person_add_alt_1_outlined
                                : Icons.login,
                          ),
                    label: Text(loading ? 'Please wait...' : actionLabel),
                  ),
                  if (!creatingAccount)
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: loading ? null : _sendPasswordReset,
                        child: const Text('Forgot password?'),
                      ),
                    ),
                  const SizedBox(height: 8),
                  TextButton(
                    onPressed: loading ? null : _toggleAuthMode,
                    child: Text(
                      creatingAccount
                          ? 'Already have an account? Sign in'
                          : 'New here? Create an account',
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}
