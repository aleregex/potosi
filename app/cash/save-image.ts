import type { RampScannable } from "@pollar/core";

type Picture = RampScannable["image"];

/** Always as the source of an image, which runs nothing of what is in it. */
export const sourceOf = ({ encoding, mediaType, data }: Picture): string => (encoding === "base64" ? `data:${mediaType};base64,${data}` : `data:${mediaType};charset=utf-8,${encodeURIComponent(data)}`);

const SIDE = 1024;

/** The code on white as a PNG: banking apps read one from the gallery, and take no SVG. */
async function asPng(picture: Picture): Promise<Blob> {
  const image = new Image();
  image.src = sourceOf(picture);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = SIDE;
  canvas.height = Math.round((SIDE * (image.naturalHeight || 1)) / (image.naturalWidth || 1));
  const paper = canvas.getContext("2d")!;
  paper.fillStyle = "#ffffff";
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.imageSmoothingEnabled = false;
  paper.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob === null ? reject(new Error("No picture.")) : resolve(blob)), "image/png"));
}

/** Saves the code. A phone is asked where to: what it downloads does not reach the gallery, where the bank's app looks. */
export async function savePicture(picture: Picture, name: string): Promise<void> {
  const blob = await asPng(picture);
  const file = new File([blob], `${name}.png`, { type: blob.type });
  if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return;
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
