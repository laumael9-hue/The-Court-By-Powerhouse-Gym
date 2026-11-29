// Shrinks a receipt screenshot in the browser before upload (spec: "compress images in the browser").
// Phone screenshots are often 3-8 MB; this brings them well under the 5 MB limit and uploads faster on mobile data.

const MAX_SIDE = 1600;       // pixels on the longest side: still easy to read a reference number
const KEEP_IF_UNDER = 1_500_000; // small JPG/PNG/WebP files are sent as they are

export async function compressReceipt(file: File): Promise<File> {
  const okType = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (okType && file.size <= KEEP_IF_UNDER) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("We can't read that image. Please upload a JPG or PNG screenshot.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw new Error("We couldn't prepare that image. Please try another screenshot.");
  return new File([blob], "receipt.jpg", { type: "image/jpeg" });
}
