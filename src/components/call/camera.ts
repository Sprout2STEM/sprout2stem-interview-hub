/** The camera picture calls ask for: sharp enough for two people; the browser sends less when more join. */
export const CAMERA: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
