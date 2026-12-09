import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

class MobileImageVariant {
  const MobileImageVariant({
    required this.bytes,
    required this.contentType,
    required this.extension,
  });

  final Uint8List bytes;
  final String contentType;
  final String extension;
}

String imageExtensionForContentType(String contentType) =>
    contentType.contains('png') ? 'png' : 'jpg';

Future<MobileImageVariant> resizedMobileImageVariant(
  Uint8List bytes,
  String contentType, {
  required int maxDimension,
}) async {
  final originalCodec = await ui.instantiateImageCodec(bytes);
  final originalFrame = await originalCodec.getNextFrame();
  final originalImage = originalFrame.image;
  final width = originalImage.width;
  final height = originalImage.height;
  final scale = math.min(maxDimension / width, maxDimension / height);
  originalImage.dispose();

  if (scale >= 1) {
    return MobileImageVariant(
      bytes: bytes,
      contentType: contentType,
      extension: imageExtensionForContentType(contentType),
    );
  }

  final resizedCodec = await ui.instantiateImageCodec(
    bytes,
    targetWidth: math.max(1, (width * scale).round()),
    targetHeight: math.max(1, (height * scale).round()),
  );
  final resizedFrame = await resizedCodec.getNextFrame();
  final resizedImage = resizedFrame.image;
  final byteData = await resizedImage.toByteData(
    format: ui.ImageByteFormat.png,
  );
  resizedImage.dispose();

  if (byteData == null) {
    return MobileImageVariant(
      bytes: bytes,
      contentType: contentType,
      extension: imageExtensionForContentType(contentType),
    );
  }

  return MobileImageVariant(
    bytes: byteData.buffer.asUint8List(),
    contentType: 'image/png',
    extension: 'png',
  );
}
