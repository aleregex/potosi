/** The pictures of README.md: which there are and how heavy each may be. `pnpm readme:shots` takes them. */
export const IMAGES = "docs/img";
export const MAX_PICTURE_BYTES = 200 * 1024;
export const MAX_ANIMATION_BYTES = 3 * 1024 * 1024;

/** The whole walk through the simulated app, step by step. */
export const ANIMATION = "walk.gif";

/** File in docs/img, and the step of scripts/readme-shots.ts it comes from. */
export const PICTURES: Record<string, string> = {
  "phone-enter.png": "phone-1-enter",
  "phone-account.png": "phone-6-account",
  "phone-receipt.png": "phone-5-receipt",
  "phone-refused.png": "phone-9-refused",
  "desktop-february.png": "desktop-february",
  "desktop-proof.png": "desktop-proof",
};
