import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../app_config.dart';

class EcommerceApiClient {
  EcommerceApiClient({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;

  Uri _uri(String path) =>
      Uri.parse('${AppConfig.appUrl.replaceAll(RegExp(r'/+$'), '')}$path');

  Future<Map<String, String>> _headers(User user, {bool json = false}) async {
    final token = await user.getIdToken();
    final appCheckToken = await mobileAppCheckToken();
    final deviceId = await mobileDeviceId();
    return {
      'Authorization': 'Bearer $token',
      'X-Ecommerce-Device-Id': deviceId,
      if (appCheckToken.isNotEmpty) 'X-Firebase-AppCheck': appCheckToken,
      if (json) 'Content-Type': 'application/json',
    };
  }

  Future<Map<String, dynamic>> get(String path, {required User user}) async {
    final response = await _send(
      _client.get(_uri(path), headers: await _headers(user)),
    );
    return _checkedPayload(response);
  }

  Future<Map<String, dynamic>> publicGet(String path) async {
    final response = await _send(_client.get(_uri(path)));
    return _checkedPayload(response);
  }

  Future<Map<String, dynamic>> post(
    String path, {
    required User user,
    required Map<String, dynamic> body,
  }) async {
    final response = await _send(
      _client.post(
        _uri(path),
        headers: await _headers(user, json: true),
        body: jsonEncode(body),
      ),
    );
    return _checkedPayload(response);
  }

  Future<Map<String, dynamic>> patch(
    String path, {
    required User user,
    required Map<String, dynamic> body,
  }) async {
    final response = await _send(
      _client.patch(
        _uri(path),
        headers: await _headers(user, json: true),
        body: jsonEncode(body),
      ),
    );
    return _checkedPayload(response);
  }

  Future<http.Response> _send(Future<http.Response> request) async {
    try {
      return await request.timeout(AppConfig.apiTimeout);
    } on TimeoutException {
      throw Exception(
        'Request timed out. Check your connection and try again.',
      );
    } on SocketException {
      throw Exception(
        'Network unavailable. Check your connection and try again.',
      );
    } on http.ClientException {
      throw Exception(
        'Network request failed. Check your connection and try again.',
      );
    }
  }

  Map<String, dynamic> _checkedPayload(http.Response response) {
    final payload = decodeJsonMap(
      response.body,
      response.headers['content-type'],
    );
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final error = payload['error'];
      final fallback = response.statusCode == 404
          ? 'Mobile API URL is not pointing at the Ecommerce backend.'
          : 'Request failed (${response.statusCode}).';
      throw Exception(error is String && error.isNotEmpty ? error : fallback);
    }
    return payload;
  }
}

Future<String> mobileAppCheckToken() async {
  try {
    final token = await FirebaseAppCheck.instance.getToken();
    if (token == null || token.isEmpty) {
      debugPrint('Firebase App Check returned an empty mobile token.');
      if (!kDebugMode) {
        await FirebaseCrashlytics.instance.recordError(
          StateError('Firebase App Check returned an empty mobile token.'),
          StackTrace.current,
          fatal: false,
        );
      }
      return '';
    }
    return token;
  } catch (error, stack) {
    debugPrint('Firebase App Check token unavailable: $error');
    if (!kDebugMode) {
      await FirebaseCrashlytics.instance.recordError(
        error,
        stack,
        fatal: false,
      );
    }
    return '';
  }
}

Future<String> mobileDeviceId() async {
  final preferences = await SharedPreferences.getInstance();
  final existing = preferences.getString(AppConfig.mobileDeviceIdPreferenceKey);
  if (existing != null && existing.isNotEmpty) return existing;
  final random = Random.secure();
  final randomPart = List<int>.generate(
    16,
    (_) => random.nextInt(256),
  ).map((byte) => byte.toRadixString(16).padLeft(2, '0')).join();
  final next =
      '${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}-$randomPart';
  await preferences.setString(AppConfig.mobileDeviceIdPreferenceKey, next);
  return next;
}

bool isAllowedImageUpload({
  required int bytes,
  required String contentType,
  required int maxBytes,
}) {
  return bytes > 0 &&
      bytes <= maxBytes &&
      contentType.toLowerCase().startsWith('image/');
}

Map<String, dynamic> decodeJsonMap(String body, [String? contentType]) {
  final trimmed = body.trim();
  if (trimmed.isEmpty) return <String, dynamic>{};
  if (contentType != null && !contentType.contains('application/json')) {
    return <String, dynamic>{};
  }
  try {
    final payload = jsonDecode(trimmed);
    return payload is Map<String, dynamic> ? payload : <String, dynamic>{};
  } on FormatException {
    return <String, dynamic>{};
  }
}

Future<void> openExternalPaymentUrl(String url) async {
  final uri = Uri.tryParse(url);
  if (uri == null) {
    throw Exception('Payment link is invalid.');
  }
  final opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!opened) {
    throw Exception('Payment link could not be opened.');
  }
}

String mapValue(Map<String, dynamic> data, String key) {
  final value = data[key];
  return value is String ? value.trim() : '';
}
