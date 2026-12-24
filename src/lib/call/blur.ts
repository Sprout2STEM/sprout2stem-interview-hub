/**
 * Background blur for calls, worked out on this device (no service, no cost): Google's MediaPipe
 * selfie segmentation (Apache-2.0; the WebAssembly runtime and the small model are served from
 * /mediapipe on the Hub itself) finds the person in each camera frame; the page draws the frame
 * blurred, then the person sharp on top, and sends that picture instead of the camera's.
 * Loaded only when someone turns blur on (the runtime is about 14 MB, then cached).
 */
import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";

export interface Blur {
  /** The blurred picture, to send instead of the camera. */
  track: MediaStreamTrack;
  /** A new camera to blur (after switching cameras). */
  setSource: (camera: MediaStreamTrack) => void;
  stop: () => void;
}

async function segmenter(): Promise<ImageSegmenter> {
  const files = await FilesetResolver.forVisionTasks("/mediapipe");
  const options = (delegate: "GPU" | "CPU") => ({
    baseOptions: { modelAssetPath: "/mediapipe/selfie_segmenter.tflite", delegate },
    runningMode: "VIDEO" as const,
    outputCategoryMask: false,
    outputConfidenceMasks: true,
  });
  try {
    return await ImageSegmenter.createFromOptions(files, options("GPU"));
  } catch {
    return ImageSegmenter.createFromOptions(files, options("CPU"));
  }
}

export async function startBlur(camera: MediaStreamTrack): Promise<Blur> {
  const seg = await segmenter();
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  const feed = async (t: MediaStreamTrack) => {
    video.srcObject = new MediaStream([t]);
    await video.play().catch(() => {});
  };
  await feed(camera);
  const settings = camera.getSettings();
  const w = settings.width ?? video.videoWidth ?? 640;
  const h = settings.height ?? video.videoHeight ?? 360;

  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d")!;
  const person = document.createElement("canvas");
  person.width = w;
  person.height = h;
  const pctx = person.getContext("2d")!;
  const mask = document.createElement("canvas");
  const mctx = mask.getContext("2d")!;
  let maskImage: ImageData | null = null;

  let running = true;
  let last = -1;
  const draw = () => {
    if (!running) return;
    if (video.readyState >= 2 && video.videoWidth) {
      const now = performance.now();
      if (now > last) {
        last = now;
        try {
          seg.segmentForVideo(video, now, (result) => {
            const m = result.confidenceMasks?.[0];
            if (!m) return;
            const values = m.getAsFloat32Array();
            if (!maskImage || maskImage.width !== m.width || maskImage.height !== m.height) {
              mask.width = m.width;
              mask.height = m.height;
              maskImage = mctx.createImageData(m.width, m.height);
            }
            const px = maskImage.data;
            for (let i = 0; i < values.length; i++) px[i * 4 + 3] = Math.min(255, Math.max(0, (values[i]! - 0.15) * 340));
            mctx.putImageData(maskImage, 0, 0);
            // The room, blurred…
            ctx.filter = "blur(14px)";
            ctx.drawImage(video, 0, 0, w, h);
            ctx.filter = "none";
            // …and the person, sharp, where the mask says they are.
            pctx.globalCompositeOperation = "source-over";
            pctx.clearRect(0, 0, w, h);
            pctx.drawImage(video, 0, 0, w, h);
            pctx.globalCompositeOperation = "destination-in";
            pctx.drawImage(mask, 0, 0, w, h);
            ctx.drawImage(person, 0, 0);
          });
        } catch {
          // A frame the segmenter couldn't read: draw the next one.
        }
      }
    }
    if ("requestVideoFrameCallback" in video) (video as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(draw);
    else requestAnimationFrame(draw);
  };
  draw();

  const track = out.captureStream(30).getVideoTracks()[0];
  if (!track) {
    running = false;
    seg.close();
    throw new Error("no canvas stream");
  }
  return {
    track,
    setSource: (t) => void feed(t),
    stop: () => {
      running = false;
      track.stop();
      video.srcObject = null;
      seg.close();
    },
  };
}
