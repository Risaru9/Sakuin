const MAX_DIMENSION_PX = 1024;
const MAX_BASE64_CHARS = 700_000;

export type PreparedReceiptImage = {
  imageBase64: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
};

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Format gambar tidak bisa dibuka."));
    image.src = src;
  });
}

function stripDataUrlPrefix(dataUrl: string) {
  const commaIndex = dataUrl.indexOf(",");
  return commaIndex === -1 ? dataUrl : dataUrl.slice(commaIndex + 1);
}

/** Downscale phone camera photos so upload stays fast and under the 1MB API limit. */
export async function prepareReceiptImage(file: File): Promise<PreparedReceiptImage> {
  const dataUrl = await readAsDataUrl(file);
  const rawBase64 = stripDataUrlPrefix(dataUrl);
  const rawMime: PreparedReceiptImage["mimeType"] =
    file.type === "image/png" || file.type === "image/webp" ? file.type : "image/jpeg";

  if (typeof document === "undefined" || rawBase64.length <= 220_000) {
    return { imageBase64: rawBase64, mimeType: rawMime };
  }

  try {
    const image = await loadImage(dataUrl);
    const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(image.width || 1, image.height || 1));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");

    if (!context) {
      return { imageBase64: rawBase64, mimeType: rawMime };
    }

    context.drawImage(image, 0, 0, width, height);
    let compressed = stripDataUrlPrefix(canvas.toDataURL("image/jpeg", 0.78));

    if (compressed.length > MAX_BASE64_CHARS) {
      compressed = stripDataUrlPrefix(canvas.toDataURL("image/jpeg", 0.58));
    }

    return { imageBase64: compressed, mimeType: "image/jpeg" };
  } catch {
    return { imageBase64: rawBase64, mimeType: rawMime };
  }
}
