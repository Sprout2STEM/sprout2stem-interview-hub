/**
 * A Blender render from public/art (made by art/blender/sprout.py, sized by scripts/build-art.mjs):
 * AVIF for browsers that take it, WebP otherwise, at the width the screen needs. Decorative by
 * default (alt=""): the words beside it carry the meaning.
 */
export const ART_WIDTHS = {
  hero: [828, 1280, 1920, 2560, 3840],
  stage: [480, 800, 1200, 1600],
  /** The flower's opening frames (clover-bloom.tsx), a 609-px patch of the 4K hero. */
  bloom: [305, 609],
} as const;

export function Art({ name, widths, sizes, width, height, priority = false, className, imgClassName }: {
  name: string;
  widths: readonly number[];
  sizes: string;
  /** The image's own proportions, so the page doesn't jump while it loads. */
  width: number;
  height: number;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
}) {
  const set = (ext: string) => widths.map((w) => `/art/${name}-${w}.${ext} ${w}w`).join(", ");
  const fallback = widths.find((w) => w >= 1200) ?? widths[widths.length - 1];
  return (
    <picture className={className}>
      <source type="image/avif" srcSet={set("avif")} sizes={sizes} />
      {/* A plain <img>: the sizes are made ahead of time, so no image service is needed (and the site stays free). */}
      <img src={`/art/${name}-${fallback}.webp`} srcSet={set("webp")} sizes={sizes} alt="" width={width} height={height}
        decoding="async" loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} className={imgClassName} />
    </picture>
  );
}
