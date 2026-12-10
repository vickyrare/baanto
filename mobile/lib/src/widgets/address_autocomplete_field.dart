import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';

import '../app_config.dart';

class AddressLocation {
  const AddressLocation({
    required this.address,
    required this.latitude,
    required this.longitude,
  });

  final String address;
  final double latitude;
  final double longitude;
}

class AddressAutocompleteField extends StatefulWidget {
  const AddressAutocompleteField({
    required this.controller,
    required this.onSelected,
    super.key,
  });

  final TextEditingController controller;
  final ValueChanged<AddressLocation> onSelected;

  @override
  State<AddressAutocompleteField> createState() =>
      _AddressAutocompleteFieldState();
}

class _AddressAutocompleteFieldState extends State<AddressAutocompleteField> {
  Timer? debounce;
  var results = const <AddressLocation>[];
  var searching = false;

  @override
  void dispose() {
    debounce?.cancel();
    super.dispose();
  }

  void _search(String value) {
    debounce?.cancel();
    if (value.trim().length < 2) {
      setState(() {
        results = const [];
        searching = false;
      });
      return;
    }
    debounce = Timer(const Duration(milliseconds: 300), () async {
      setState(() => searching = true);
      final suggestions = await _fetchSuggestions(value);
      if (!mounted || widget.controller.text != value) return;
      setState(() {
        results = suggestions;
        searching = false;
      });
    });
  }

  Future<List<AddressLocation>> _fetchSuggestions(String query) async {
    if (AppConfig.mapboxAccessToken.trim().isEmpty) return const [];
    final uri = Uri.https(
      'api.mapbox.com',
      '/geocoding/v5/mapbox.places/${Uri.encodeComponent(query.trim())}.json',
      {
        'access_token': AppConfig.mapboxAccessToken,
        'autocomplete': 'true',
        'limit': '5',
        'types': 'place,locality,neighborhood,address',
      },
    );
    final client = HttpClient();
    try {
      final request = await client.getUrl(uri);
      final response = await request.close();
      if (response.statusCode < 200 || response.statusCode >= 300) {
        return const [];
      }
      final data = jsonDecode(await utf8.decodeStream(response));
      final features = data is Map ? data['features'] : null;
      if (features is! List) return const [];
      return features
          .whereType<Map>()
          .map(_locationFromFeature)
          .whereType<AddressLocation>()
          .toList(growable: false);
    } catch (_) {
      return const [];
    } finally {
      client.close(force: true);
    }
  }

  AddressLocation? _locationFromFeature(Map feature) {
    final center = feature['center'];
    final address = feature['place_name'];
    if (center is! List || center.length < 2 || address is! String) return null;
    final longitude = (center[0] as num?)?.toDouble();
    final latitude = (center[1] as num?)?.toDouble();
    if (latitude == null || longitude == null) return null;
    return AddressLocation(
      address: address,
      latitude: latitude,
      longitude: longitude,
    );
  }

  @override
  Widget build(BuildContext context) => Column(
    children: [
      TextField(
        controller: widget.controller,
        onChanged: _search,
        decoration: InputDecoration(
          labelText: 'Collection area',
          hintText: 'Search and select an area',
          border: const OutlineInputBorder(),
          prefixIcon: const Icon(Icons.location_on_outlined),
          suffixIcon: searching
              ? const Padding(
                  padding: EdgeInsets.all(12),
                  child: SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                )
              : null,
        ),
      ),
      if (AppConfig.mapboxAccessToken.trim().isEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text(
            'Address search is not configured in this build.',
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: Theme.of(context).colorScheme.error,
            ),
          ),
        ),
      if (results.isNotEmpty)
        Material(
          elevation: 3,
          borderRadius: BorderRadius.circular(12),
          child: ListView.separated(
            shrinkWrap: true,
            itemCount: results.length,
            separatorBuilder: (_, _) => const Divider(height: 1),
            itemBuilder: (context, index) {
              final result = results[index];
              return ListTile(
                leading: const Icon(Icons.location_on_outlined),
                title: Text(result.address),
                onTap: () {
                  widget.controller.text = result.address;
                  widget.onSelected(result);
                  setState(() => results = const []);
                },
              );
            },
          ),
        ),
    ],
  );
}
