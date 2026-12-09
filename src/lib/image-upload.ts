type OptimizeImageOptions = {
  maxWidth: number;
  maxHeight: number;
  quality?: number;
  mimeType?: "image/jpeg" | "image/webp";
  rotationDegrees?: number;
};

export type UploadableImage = {
  file: File;
  extension: string;
  contentType: string;
};

function extensionForContentType(contentType: string, fallbackName: string) {
  if (contentType === "image/webp") {
    return "webp";
  }

  if (contentType === "image/jpeg") {
    return "jpg";
  }

  return fallbackName.split(".").pop()?.toLowerCase() || "jpg";
}

function loadImage(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not load image for resizing."));
    };
    image.src = objectUrl;
  });
}

async function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number) {
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mimeType, quality);
  });
}

export async function optimizeImageForUpload(
  file: File,
  options: OptimizeImageOptions
): Promise<UploadableImage> {
  const originalContentType = file.type || "image/jpeg";
  const rotationDegrees = ((options.rotationDegrees ?? 0) % 360 + 360) % 360;

  if (
    !file.type.startsWith("image/") ||
    file.type === "image/gif" ||
    file.type === "image/svg+xml"
  ) {
    return {
      file,
      extension: extensionForContentType(originalContentType, file.name),
      contentType: originalContentType
    };
  }

  try {
    const image = await loadImage(file);
    const rotatesSideways = rotationDegrees === 90 || rotationDegrees === 270;
    const targetSourceWidth = rotatesSideways ? image.height : image.width;
    const targetSourceHeight = rotatesSideways ? image.width : image.height;
    const scale = Math.min(1, options.maxWidth / targetSourceWidth, options.maxHeight / targetSourceHeight);
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvasWidth = rotatesSideways ? height : width;
    const canvasHeight = rotatesSideways ? width : height;
    const mimeType = options.mimeType || "image/jpeg";
    const quality = options.quality ?? 0.84;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Could not create image resize context.");
    }

    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    if (mimeType === "image/jpeg") {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvasWidth, canvasHeight);
    }

    context.translate(canvasWidth / 2, canvasHeight / 2);
    context.rotate((rotationDegrees * Math.PI) / 180);
    context.drawImage(image, -width / 2, -height / 2, width, height);

    const blob = await canvasToBlob(canvas, mimeType, quality);

    if (!blob || (rotationDegrees === 0 && blob.size >= file.size)) {
      return {
        file,
        extension: extensionForContentType(originalContentType, file.name),
        contentType: originalContentType
      };
    }

    const extension = extensionForContentType(mimeType, file.name);
    const optimizedFile = new File(
      [blob],
      file.name.replace(/\.[^.]+$/, `.${extension}`),
      { type: mimeType }
    );

    return {
      file: optimizedFile,
      extension,
      contentType: mimeType
    };
  } catch {
    return {
      file,
      extension: extensionForContentType(originalContentType, file.name),
      contentType: originalContentType
    };
  }
}
