import { cache } from "react";

/**
 * One consistent "now" per server request. Server components render once per request, so reading
 * the clock here is deterministic for that render (and every comparison on the page agrees).
 */
export const requestNow = cache((): number => Date.now());
