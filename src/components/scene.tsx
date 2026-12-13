import { Dust } from "./fx/dust";

/**
 * The lit backdrop every page sits in (the cinema skill: "it must read as a filmed scene, not a
 * 3D demo on a black background"): a warm lamp from the upper left, two soft beams, faint greenhouse
 * glass, teal haze low in the frame, dust in the light, very little grain and a gentle vignette.
 * Styled in globals.css (.scene); decoration only.
 */
export function Scene() {
  return (
    <div className="scene" aria-hidden="true">
      <div className="scene-base" />
      <div className="scene-glass" />
      <div className="scene-beam" />
      <div className="scene-beam thin" />
      <div className="scene-haze" />
      <Dust />
      <div className="scene-grain" />
      <div className="scene-vignette" />
    </div>
  );
}
