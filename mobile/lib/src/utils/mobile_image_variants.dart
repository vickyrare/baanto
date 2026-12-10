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

Future<MobileImageVariant> resizedAndRotatedMobileImageVariant(
  Uint8List bytes,
  String contentType, {
  required int maxDimension,
  required int quarterTurns,
}) async {
  final codec = await ui.instantiateImageCodec(bytes);
  final frame = await codec.getNextFrame();
  final image = frame.image;
  final scale = math.min(1, maxDimension / math.max(image.width, image.height));
  final sourceWidth = math.max(1, (image.width * scale).round());
  final sourceHeight = math.max(1, (image.height * scale).round());
  final turns = quarterTurns % 4;
  final outputWidth = turns.isOdd ? sourceHeight : sourceWidth;
  final outputHeight = turns.isOdd ? sourceWidth : sourceHeight;
  final recorder = ui.PictureRecorder();
  final canvas = ui.Canvas(recorder);
  canvas.translate(outputWidth / 2, outputHeight / 2);
  canvas.rotate(turns * math.pi / 2);
  canvas.drawImageRect(
    image,
    ui.Rect.fromLTWH(0, 0, image.width.toDouble(), image.height.toDouble()),
    ui.Rect.fromLTWH(
      -sourceWidth / 2,
      -sourceHeight / 2,
      sourceWidth.toDouble(),
      sourceHeight.toDouble(),
    ),
    ui.Paint()..filterQuality = ui.FilterQuality.high,
  );
  image.dispose();
  final output = await recorder.endRecording().toImage(
    outputWidth,
    outputHeight,
  );
  final byteData = await output.toByteData(format: ui.ImageByteFormat.png);
  output.dispose();
  if (byteData == null) {
    return resizedMobileImageVariant(
      bytes,
      contentType,
      maxDimension: maxDimension,
    );
  }
  return MobileImageVariant(
    bytes: byteData.buffer.asUint8List(),
    contentType: 'image/png',
    extension: 'png',
  );
}
