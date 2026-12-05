# Visual Backgrounds — Stage B2: visual layer

## Scope

B2 adds the global rendering layer only. It does not add image import, library management, background preset rules, theme schema changes or Settings Center controls. Those remain B3–B6.

## Implementation

- `BackgroundLayer` is mounted as the first child of `.app-shell`, covering the complete CrayonShell workspace: titlebar, menu, ActivityBar, Sidebar/ReFacets, playlist, Properties, waveform, playback bar and status bar.
- The layer is absolutely positioned inside the existing app shell and placed behind its contents. It does not participate in flex/grid sizing.
- The layer has `pointer-events: none`, is hidden from accessibility APIs and contains only decorative images/overlay. It does not capture clicks, keyboard, selection or drag operations.
- Existing panel backgrounds and Theme Engine surface tokens are not replaced. The image appears only through existing transparent regions; opaque surfaces retain their current colors and readability.
- The component accepts a local image representation from a future image service: validated PNG/JPEG/WebP Data URLs or service-owned Blob URLs. Arbitrary remote URLs are rejected.
- Presentation input supports `cover` / `contain`, X/Y position, image opacity, blur and dark overlay opacity. Numeric values are normalized and clamped. Blur scaling avoids cropping in `contain` mode.
- A new source is decoded before it replaces the currently visible image. Successful loads cross-fade; failed loads leave the previous valid image visible.
- Reduced-motion preference shortens the transition rather than disabling its completion event.

## Files

- `src/components/BackgroundLayer.jsx`
- `src/styles/background-layer.css`
- `src/features/backgrounds/backgroundPresentation.js`
- `src/features/backgrounds/backgroundPresentation.test.js`
- `src/App.jsx`

## Boundaries

- B2 does not supply a persistent image source. The layer remains empty until B3 provides an image from the shared library.
- No artwork APIs are used.
- No theme JSON, image files, global preferences or preset rules are written in B2.
- B3 will connect the shared image library; B4 will connect song/subfolder Auto-Presets.
