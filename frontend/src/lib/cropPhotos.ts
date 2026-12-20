const CROP_PHOTO_RULES: Array<[RegExp, string]> = [
  [/tomato/i, "/images/crop-tomato.jpg"],
  [/onion/i, "/images/crop-onion.jpg"],
  [/potato/i, "/images/crop-potato.jpg"],
  [/mango/i, "/images/crop-mango.jpg"],
  [/rice|paddy|wheat|grain|millet/i, "/images/crop-rice.jpg"],
  [/banana|plantain/i, "/images/crop-banana.jpg"],
];

const FALLBACK_PHOTOS = [
  "/images/market-mandi.jpg",
  "/images/farm-field-tractor.jpg",
  "/images/farmer-paddy-walk.jpg",
  "/images/crop-tomato.jpg",
  "/images/crop-onion.jpg",
  "/images/crop-mango.jpg",
];

export function photoForCrop(name: string): string {
  for (const [pattern, src] of CROP_PHOTO_RULES) {
    if (pattern.test(name)) return src;
  }
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return FALLBACK_PHOTOS[hash % FALLBACK_PHOTOS.length];
}
