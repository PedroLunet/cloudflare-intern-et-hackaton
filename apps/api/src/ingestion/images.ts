import type { CropRegion, ScanRotation } from "../env";

const PAGE_LEFT_MARGIN = 0.04;
const PAGE_TOP_MARGIN = 0.08;
const PAGE_BOTTOM_MARGIN = 0.04;
const ITEM_GAP = 0.008;

interface ImagesTransformer {
  transform(options: Record<string, unknown>): ImagesTransformer;
  output(options: Record<string, unknown>): Promise<{ response(): Response }>;
}

interface ImagesPipeline {
  input(stream: ReadableStream<Uint8Array>): ImagesTransformer;
}

function normalized(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${name} must be a number between 0 and 1`);
  }
  return value;
}

function validateRegion(value: unknown): CropRegion {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("each crop region must be an object");
  }
  const region = value as Record<string, unknown>;
  const itemId = typeof region.itemId === "string" ? region.itemId.trim() : "";
  if (!itemId) throw new Error("each crop region requires itemId");

  const left = normalized(region.left, "crop region left");
  const top = normalized(region.top, "crop region top");
  const width = normalized(region.width, "crop region width");
  const height = normalized(region.height, "crop region height");
  if (width === 0 || height === 0 || left + width > 1 || top + height > 1) {
    throw new Error("crop region must have positive dimensions within the source image");
  }
  return { itemId, left, top, width, height };
}

export function parseCropRegions(raw: FormDataEntryValue | null): CropRegion[] | undefined {
  if (raw === null || raw === "") return undefined;
  if (typeof raw !== "string") throw new Error("crop regions must be JSON text");

  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    throw new Error("crop regions must be valid JSON");
  }
  if (!Array.isArray(decoded) || decoded.length === 0) {
    throw new Error("crop regions must be a non-empty array");
  }

  const regions = decoded.map(validateRegion);
  if (new Set(regions.map((region) => region.itemId)).size !== regions.length) {
    throw new Error("crop regions must contain each itemId at most once");
  }
  return regions;
}

export function parseScanRotation(raw: FormDataEntryValue | null): ScanRotation | undefined {
  if (raw === null || raw === "") return undefined;
  if (typeof raw !== "string") throw new Error("rotation must be text");
  const rotation = Number(raw);
  if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) {
    throw new Error("rotation must be 0, 90, 180, or 270 degrees");
  }
  return rotation;
}

export function resolveCropRegion(
  itemId: string,
  itemIndex: number,
  itemCount: number,
  configured: CropRegion[] | undefined,
): CropRegion {
  const explicit = configured?.find((region) => region.itemId === itemId);
  if (explicit) return explicit;
  if (!Number.isInteger(itemIndex) || !Number.isInteger(itemCount) || itemIndex < 0 || itemCount < 1 || itemIndex >= itemCount) {
    throw new Error("invalid item position for automatic crop layout");
  }

  const usableHeight = 1 - PAGE_TOP_MARGIN - PAGE_BOTTOM_MARGIN;
  const bandHeight = usableHeight / itemCount;
  return {
    itemId,
    left: PAGE_LEFT_MARGIN,
    top: PAGE_TOP_MARGIN + itemIndex * bandHeight + ITEM_GAP,
    width: 1 - PAGE_LEFT_MARGIN * 2,
    height: bandHeight - ITEM_GAP * 2,
  };
}

export function cropObjectKey(examId: string, paperId: string, itemId: string): string {
  return `crops/${encodeURIComponent(examId)}/${encodeURIComponent(paperId)}/${encodeURIComponent(itemId)}.webp`;
}

export async function enhanceAndCrop(
  images: ImagesBinding,
  source: ArrayBuffer,
  region: CropRegion,
  rotation: ScanRotation = 0,
): Promise<ArrayBuffer> {
  const stream = new Response(source).body;
  if (!stream) throw new Error("scan body is unavailable");

  let pipeline = (images as unknown as ImagesPipeline).input(stream).transform({
    trim: {
      left: region.left,
      top: region.top,
      width: region.width,
      height: region.height,
    },
  });
  if (rotation !== 0) pipeline = pipeline.transform({ rotate: rotation });
  pipeline = pipeline.transform({ brightness: 1.04, contrast: 1.12, sharpen: 2 });

  const transformed = await pipeline.output({ format: "image/webp", quality: 90, anim: false });
  const response = transformed.response();
  if (!response.ok) throw new Error(`Cloudflare Images transform failed: ${response.status}`);
  return response.arrayBuffer();
}
