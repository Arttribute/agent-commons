# Commons Motion

The drawings, expressions, movement, mouth shapes and work scenes here come from the supplied `commons-motion.zip`. Local renderer changes limit work on small or hidden canvases, expose the existing audio Shaper to SDK levels, and adapt imports and types to the app. Small icons use extra pixels for fine outlines. Zoom and display changes redraw the canvas at the current pixel density, including paused views. Slow frames never lower the drawing resolution. The mood module includes only the text cues used by the app.

`follow.ts` connects Commons SDK Presence events, stream tokens and Realtime audio levels to the renderer. The SDK owns the transport. The appearance options come from `resolve` and the accent swatches in the archive demo.

The transparent PNGs in `public/agent-face` are still exports for image-only clients. In a browser, use a 192 by 192 CSS pixel canvas at 1x, construct the supplied `Agent` with `{ view: "face", live: false, look }`, export the canvas as PNG and destroy the agent. Render each key of `FACES` with `{ preset: "plain", face }` and each other key of `LOOKS` with `{ preset }`. For the suit, use a 384 by 384 canvas and the body view so the tie stays visible. The URL fragment holds the editable options for the interactive renderer.

The legacy `/commons-copilot.png` path is also used by clients that only display an image. Export that still at 768 by 768 with `{ view: "face", live: false, look: { preset: "plain" } }`. Inside Commons, that same path selects the animated plain character.
