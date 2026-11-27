import jsQR from "jsqr";
// @ts-expect-error - no typings for qrcode-reader
import QRCode from "qrcode-reader";

export interface QrDecodeOptions {
  validate?: (payload: string) => boolean;
  trim?: boolean;
}

function get2dContext(width: number, height: number) {
  if (width <= 0 || height <= 0) {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return ctx ? { canvas, ctx } : null;
}

function createPaddedImageData(
  source: ImageData,
  pad: number,
  scale = 1
): ImageData | null {
  const targetWidth = source.width * scale + pad * 2;
  const targetHeight = source.height * scale + pad * 2;
  const target = get2dContext(targetWidth, targetHeight);
  if (!target) {
    return null;
  }

  target.ctx.fillStyle = "#ffffff";
  target.ctx.fillRect(0, 0, targetWidth, targetHeight);

  if (scale === 1) {
    target.ctx.putImageData(source, pad, pad);
  } else {
    const temp = get2dContext(source.width, source.height);
    if (!temp) {
      return null;
    }
    temp.ctx.putImageData(source, 0, 0);
    target.ctx.imageSmoothingEnabled = false;
    target.ctx.drawImage(
      temp.canvas,
      0,
      0,
      source.width,
      source.height,
      pad,
      pad,
      source.width * scale,
      source.height * scale
    );
  }

  return target.ctx.getImageData(0, 0, targetWidth, targetHeight);
}

function decodeWithQrReaderSync(imageData: ImageData): string | null {
  let resultText: string | null = null;
  const qrReader = new QRCode();
  qrReader.callback = (
    error: unknown,
    decoded?: { result?: string } | string
  ) => {
    if (error || !decoded) {
      return;
    }
    if (typeof decoded === "string") {
      resultText = decoded;
    } else if (typeof decoded.result === "string") {
      resultText = decoded.result;
    }
  };
  try {
    // Pass ImageData directly so qrcode-reader decodes synchronously in memory
    // without spawning an internal Image + canvas.getContext("2d") readback.
    qrReader.decode(imageData);
  } catch {
    return null;
  }
  return resultText;
}

function acceptCandidate(
  candidate: string | null | undefined,
  options?: QrDecodeOptions
): string | null {
  if (!candidate) {
    return null;
  }
  const value = options?.trim ? candidate.trim() : candidate;
  if (!value.trim()) {
    return null;
  }
  if (options?.validate && !options.validate(value)) {
    return null;
  }
  return value;
}

/**
 * Decode a QR code from ImageData using jsQR (direct, quiet-zone padded, and
 * 2x crisp nearest-neighbor upscaled) with synchronous ImageData fallback to
 * qrcode-reader.
 */
export function decodeQrFromImageData(
  imageData: ImageData,
  options?: QrDecodeOptions
): string | null {
  if (!imageData || imageData.width <= 0 || imageData.height <= 0) {
    return null;
  }

  const candidates: ImageData[] = [imageData];
  const padded = createPaddedImageData(imageData, 24, 1);
  if (padded) {
    candidates.push(padded);
  }
  if (imageData.width < 1000 && imageData.height < 1000) {
    const upscaled = createPaddedImageData(imageData, 24, 2);
    if (upscaled) {
      candidates.push(upscaled);
    }
  }

  for (const candidate of candidates) {
    const jsQrResult = jsQR(candidate.data, candidate.width, candidate.height);
    const accepted = acceptCandidate(jsQrResult?.data, options);
    if (accepted) {
      return accepted;
    }
  }

  for (const candidate of candidates) {
    const fallbackResult = decodeWithQrReaderSync(candidate);
    const accepted = acceptCandidate(fallbackResult, options);
    if (accepted) {
      return accepted;
    }
  }

  return null;
}

/**
 * Decode a QR code from a loaded HTMLImageElement on a white-backed canvas
 * configured with willReadFrequently to avoid Canvas2D readback warnings.
 */
export function decodeQrFromImage(
  image: HTMLImageElement,
  options?: QrDecodeOptions
): string | null {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const surface = get2dContext(width, height);
  if (!surface) {
    return null;
  }

  surface.ctx.fillStyle = "#ffffff";
  surface.ctx.fillRect(0, 0, width, height);
  surface.ctx.drawImage(image, 0, 0, width, height);

  const imageData = surface.ctx.getImageData(0, 0, width, height);
  return decodeQrFromImageData(imageData, options);
}
