# Visual Backgrounds — Stage B1: architecture and host contract

## Status and scope

This document defines the architecture for the visual-background system before implementation. It is an architecture/audit deliverable only.

Included:
- source and fallback policy;
- ownership boundaries between global preferences, theme resources and track artwork;
- SDK/host APIs available in the pinned `foo-webview-sdk 2.2.0` integration;
- storage layout, formats, validation, cache and failure handling;
- implementation boundaries for B2–B6;
- runtime probes that still require the installed foobar2000 host.

Not included:
- rendering a background layer or changing component CSS (B2);
- manual image import UI or persistence (B3);
- live artwork retrieval/controller implementation (B4);
- portable theme bundle/export/import changes (B5);
- Settings Center integration (B6).

This separation is intentional. No theme JSON schema, CSS token, Settings Registry provider or playback behavior is changed by B1.

## 1. Existing architecture and constraints

### Theme Engine remains the owner of theme resources

The current Theme Engine is already the authoritative source for visual tokens:
- `src/features/theme/themePresets.js` declares the format, version, validation and token schema.
- `src/features/theme/themeService.js` owns the theme catalogue, active/default/manual preference, persistence and application of CSS tokens.
- `src/features/theme/themeSettingsProvider.js` exposes the active/default theme IDs through Settings Registry.
- `src/features/themeAutoPreset/themePresetResolver.js` and `themeAutoPresetController.js` resolve and apply themes from playback context.

The current theme file format is `crayonshell-theme` version 2. The normalizer is strict and rejects unknown fields. Therefore, background metadata must not be inserted into existing v2 files without a format migration. The current theme directory is:

```text
%profile%\\CrayonShell\\themes
```

Custom theme definitions are JSON files named `<theme-id>.json`. The existing service reads them with `file.list` / `file.read`, writes atomically with `file.write`, and deletes custom files through the host file API.

The current backup provider stores active/default theme IDs, not binary theme assets. The user guide tells users to transport custom themes separately. B5 must address the asset and package lifecycle without placing image bytes in localStorage or Settings Registry JSON.

### Playback and Theme Auto-Presets remain independent

`src/features/playbackAutomation/playbackTrackContext.js` publishes immutable `trackChanged` and `stopped` events. Theme Auto-Presets subscribes to that shared context and to Theme Engine updates.

Theme Auto-Presets currently has this priority:
1. exact enabled track rule;
2. deepest enabled containing-folder rule;
3. last manually preferred theme;
4. configured Theme Engine default if the manual theme is unavailable.

It applies automatic themes with `persist: false`, so playback rules do not overwrite the user's manual theme preference. On a normal stop it returns to the manual/default fallback. Background selection must observe the active Theme Engine snapshot; it must not create a second theme resolver or change DSP state.

The playback context is event-driven. A new background controller must also reconcile the currently playing track when it starts; it must not assume that subscribing guarantees an initial `trackChanged` event.

## 2. Component responsibilities

### `backgroundImageService`

A resource service, not a presentation component. It owns:
- manual image import/read/write and image validation;
- artwork API adaptation and normalization into one internal image descriptor;
- resolving theme-relative asset references to host file paths;
- an in-memory, bounded cache of decoded/normalized source representations;
- stale-request rejection and resource cleanup;
- structured errors/diagnostics for unsupported, missing, corrupt, oversized or inaccessible images.

It must not:
- change the active theme or Theme Auto-Preset rules;
- store global appearance preferences;
- control playback, playlists or ReFacets;
- directly position/render the image in the application.

Suggested normalized descriptor:

```js
{
    source: 'theme' | 'artwork',
    key: 'stable-cache-key',
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp',
    dataUrl: 'data:image/...;base64,...',
    size: 123456,
    width: 1920,
    height: 1080
}
```

The descriptor is an in-memory contract. It is not the persistent theme schema.

### `backgroundController`

A policy coordinator. It receives:
- global background preferences;
- active Theme Engine snapshot, including the active theme's optional background asset reference;
- playback track context/current-track snapshot;
- results from `backgroundImageService`.

It chooses the effective background according to Section 3, rejects stale asynchronous artwork responses, and publishes an immutable state for the future rendering layer.

It must not call `themeService.applyTheme`, rewrite Theme Auto-Preset rules, or mutate playback state. Theme Auto-Presets remains the only system that chooses the active theme from track/folder rules.

### Rendering layer (B2)

A future `BackgroundLayer` renders the controller's effective descriptor and presentation settings. It contains no host API calls, file persistence, artwork lookup or fallback policy. Structural component layout remains in component CSS; visual values use existing Theme Engine tokens wherever applicable.

### Global preferences versus theme-owned assets

These are separate ownership domains:

| Data | Owner | Persistence |
|---|---|---|
| Mode: disabled / theme / song | Global background settings | Settings Registry/local settings storage (B6) |
| Fit, position, opacity, blur, overlay | Global background settings | Settings Registry/local settings storage (B6) |
| Image chosen for one custom theme | Theme Engine | Theme-owned asset file plus theme metadata |
| Current track artwork | Background image service | In-memory cache only; never copied into a theme automatically |
| Effective displayed image | Background controller | Transient in-memory state |

A theme's image must follow that theme when the user switches themes. A track's artwork must never silently become a permanent asset of the active theme.

## 3. Global modes and source priority

The global mode is one of:

- `disabled`: no image source is requested. The UI shows the neutral surface supplied by the active theme.
- `theme`: use the manually assigned image of the active theme. If it is absent or invalid, use the neutral surface.
- `song`: use artwork from the current track. If no usable artwork is available or the request fails, use the active theme's manual image. If that is also absent/invalid, use the neutral surface.

The effective source order is consequently:

| Mode | Priority |
|---|---|
| disabled | neutral surface only |
| theme | active theme manual image → neutral surface |
| song | current track artwork → active theme manual image → neutral surface |

### Transition behavior

- On a new track in `song` mode, immediately invalidate the previous track's pending request and show the active theme's manual image (or neutral surface) while new artwork is resolved. Do not keep showing the previous track's cover while the next request is pending.
- Accept an artwork response only when its request generation and normalized track identity still match the current playback context.
- On stop, clear the track artwork and fall back to the active theme's manual image, then neutral.
- On an active theme change in `theme` mode, resolve the new theme's image.
- On an active theme change in `song` mode, keep the current track as the preferred source and update only its manual-theme fallback.
- On mode `disabled`, release the effective image reference and do not request artwork.
- Pausing/resuming the same track must not trigger a new artwork lookup. Seeking also must not trigger one.

Global mode is independent of Theme Auto-Presets. Theme Auto-Presets may change the active theme; the background controller reacts to that change but does not modify the rule resolution.

## 4. Theme-owned asset layout and schema evolution

### Proposed persistent layout

Keep theme definitions in the existing directory and place binary assets in a sibling asset root:

```text
%profile%\\CrayonShell\\themes\\<theme-id>.json
%profile%\\CrayonShell\\themes\\assets\\<theme-id>\\background.png
%profile%\\CrayonShell\\themes\\assets\\<theme-id>\\background.jpg
%profile%\\CrayonShell\\themes\\assets\\<theme-id>\\background.webp
```

Only one active manual background asset is required per theme in the first implementation. A future gallery/variants feature can extend this without changing the source priority.

The theme JSON must store a relative asset reference, never an absolute Windows path, Data URL or Base64 payload. The proposed metadata shape for the next theme format is:

```json
{
  "background": {
    "asset": "assets/<theme-id>/background.webp",
    "mimeType": "image/webp",
    "size": 123456,
    "width": 1920,
    "height": 1080
  }
}
```

This is a schema proposal for B5, not an accepted v2 field. The root normalizer is strict today. B5 must introduce an explicit version migration (recommended format version 3), keep v1/v2 readable, validate the optional background object, and reject unknown fields as the current contract does.

Asset path validation must reject:
- absolute drive paths and UNC paths;
- leading slash/backslash;
- `..` path segments, including normalized or encoded traversal;
- empty segments, unexpected separators and paths escaping the asset root;
- asset extensions that do not agree with the detected MIME type.

Built-in themes remain immutable. A user must duplicate/create a custom theme before assigning a manual background, following the existing protection model.

### Portable packages (B5 boundary)

A standalone JSON file cannot contain a binary background asset. The portable image-enabled format should therefore be a ZIP package containing:
- `theme.json` at the package root;
- one validated file under `assets/<theme-id>/`.

The existing JSON-only export/import path remains valid for themes without image assets. B5 must preserve legacy JSON imports and legacy ZIP imports containing `theme.json` at the root. ZIP extraction must validate every entry path before writing anything; absolute paths, traversal, symlinks and unexpected files must not be extracted.

## 5. Host and SDK contract (pinned 2.2.0)

The repository lockfile pins `foo-webview-sdk 2.2.0`. The host's File API and Dialog API documentation pages identify themselves as v2.2.0.

### Native image file selection

The v2.2.0 host exposes `dialog.openFile` with:
- a title;
- `multiple`;
- a `defaultPath`;
- extension filters;
- a response containing `success`, `canceled` and `filePaths`.

The picker can therefore filter to PNG, JPG/JPEG and WebP. Its response is a list of paths, not image bytes. Opening the native picker does not, by itself, prove that the selected path can subsequently be read through the calling WebView's `file.read` permission.

### Binary file I/O

The v2.2.0 host File API documents:
- `file.read(path, { encoding: 'binary' })`: returns a Base64 payload in `content`, without a `base64:` prefix, and reports the file's byte `size`;
- `file.write(path, content, { encoding: 'binary', atomic: true })`: decodes bytes only when `content` starts with `base64:`; atomic mode writes a temporary sibling and replaces the target after a successful write;
- `file.mkdir`: creates a directory tree;
- `file.list` and `file.getInfo`: enumerate/check stored assets.

A future service should use the host's documented binary contract. The SDK TypeDoc also describes byte convenience helpers such as `readBinary` and `writeBinary`; before relying on those wrappers, confirm that the installed 2.2.0 package exposes them. The direct `file.read/write` contract is the versioned host baseline.

File APIs expand `%profile%`, `%component%`, `%music%`, `%APPDATA%` and `%TEMP%`. Each endpoint is checked against its registered security level: read endpoints require Read access, and write endpoints require FileWrite access. File writes create missing parent folders. The host reports structured error codes; these must be preserved in diagnostics rather than treated as an absent image.

### Path length and permission constraints

The v2.2.0 host documents classic Win32 path limits:
- expanded file paths: at most 259 characters;
- a created folder path: at most 247 characters;
- atomic writes also need enough path room for the temporary filename.

Use short stable theme IDs and a short asset layout. Avoid deeply nested folders and long user-supplied filenames; imported images should be renamed to a fixed safe filename based on the asset type. Do not use the original source filename as the stored asset filename.

The existing Theme Engine's successful use of `%profile%\\CrayonShell\\themes` proves its current JSON operations in the application path. It does not prove every subfolder/write permission or the ability to read arbitrary user-selected source paths in every CUI/DUI/Standalone context. Those cases require the host probes in Section 9.

### Artwork lookup

The v2.2.0 changelog already documents artwork lookup methods including `artwork.getCurrent`, `getByPath`, `getForTrack` and related methods, including the behavior that cloud-only files report no artwork without downloading the whole media file.

For deterministic track caching, prefer path-specific lookup using the current local track path and the front-cover type. Use the current-track helper only for startup reconciliation when the path is not yet available. Streams and cloud-only files may legitimately have no image and must fall through to the theme image.

The SDK TypeDoc response for `artwork.getByPath` describes:
- `available`;
- optional `dataUrl`;
- optional `mimeType`;
- optional `size`;
- the requested `path` and `type`.

The TypeDoc schema is a useful adapter contract, but it is not presented as a version-pinned host API page. B4 must confirm those exact fields against the installed 2.2.0 package typings and a live 2.2.0 host response before implementation. Do not code against a field inferred only from newer documentation.

The v2.3.0 changelog records a fix for re-reading replaced local cover files. This is not evidence that v2.2.0 has the same fix. Therefore, replacing an artwork file while retaining the same track path is a known cache-invalidation risk to test on the pinned host.

## 6. Image formats, validation and resource limits

### Accepted formats

The initial contract accepts only:
- PNG (`image/png`);
- JPEG (`image/jpeg`);
- WebP (`image/webp`).

Do not accept SVG, GIF, BMP, animated images, arbitrary HTML, or unknown formats in the first implementation. The file-picker extension filter is only a convenience; the service must inspect the actual file signature and decoded image, not trust the extension or user-supplied MIME string.

### Proposed limits

These are application safety/performance limits, not limits imposed by foo_ui_webview2:

| Check | Proposed limit |
|---|---:|
| Source file size | 20 MiB |
| Width or height | 8192 px |
| Total decoded pixels | 24 megapixels |
| Artwork response size | 20 MiB |
| In-memory artwork cache | 64 MiB decoded source bytes |
| Artwork cache entries | 12 |

At 24 megapixels, an RGBA decode alone can occupy roughly 96 MiB before browser/decoder overhead. Enforcing both the dimension and total-pixel limits reduces the risk of excessive memory use.

Validate in this order:
1. source byte count before base64 expansion/decoding;
2. magic bytes and allowed MIME;
3. successful image decode;
4. positive dimensions and edge/pixel bounds;
5. stored file extension matches detected MIME.

Do not automatically transcode or resize in B1. If B2/B3 later requires resizing, define it as an explicit derived-image operation and preserve the original user asset unless the user chooses replacement.

## 7. Cache, decoding and release

- Manual theme assets are persistent files, loaded only when the active theme or fallback needs them. Do not persist their Data URLs.
- Artwork is transient and must not be copied into the theme asset folder.
- Cache artwork in memory using a normalized local path plus artwork type as its key. File-level artwork is shared across cue subsongs; the lookup adapter must normalize a trailing `|subsong:N` for cache identity without confusing it with a different file.
- Use LRU eviction with both the 64 MiB and 12-entry ceilings. Do not evict the currently displayed resource while it is in use.
- Keep the image representation as a canonical Data URL or a Blob/object URL owned by the service. If object URLs are used, revoke them when an entry is evicted or replaced. Never treat an `fb2k://` host URL as a portable or persistent asset.
- Decode/validate once per cache entry, not on every React render. B2 consumes a stable descriptor and presentation state.
- Invalidate or supersede pending artwork requests on track change, mode change, controller disposal and active-theme fallback change. SDK requests that cannot be aborted must have their results discarded by a monotonically increasing request generation.
- On a missing/failed artwork result, cache a short-lived negative result only if the host's semantics are understood; otherwise rely on the host's own missing-art cache and avoid unbounded negative entries.

## 8. Presentation settings contract

The global provider planned for B6 is `background.global`. It stores presentation preferences only; it does not store binary image data or theme asset paths.

Proposed initial settings:

```json
{
  "mode": "disabled",
  "fit": "cover",
  "position": { "x": 50, "y": 50 },
  "opacity": 1,
  "blur": 0,
  "overlayOpacity": 0
}
```

Validation:
- `mode`: `disabled | theme | song`;
- `fit`: `cover | contain`;
- position: each axis from 0 to 100;
- opacity: 0 to 1;
- blur: 0 to 12 CSS pixels;
- overlay opacity: 0 to 0.65.

Neutral fallback is always drawn by the active theme's existing surface tokens. The background layer must not hard-code a second palette. The exact visual stack, blend/overlay behavior, responsive sizing and per-component exclusions belong to B2.

## 9. Host validation still required

The APIs below are documented, but this repository audit has not run inside the user's installed foobar2000 instance. These checks are explicit gates before implementation relies on them:

1. Call `dialog.openFile` from the actual CrayonShell host and confirm it opens in the installed execution mode (CUI, DUI or Standalone).
2. Select an image outside the theme directory and verify that `file.read(path, { encoding: 'binary' })` succeeds. A selected path is not assumed to grant read access.
3. Verify atomic binary write, read-back and delete inside `%profile%\\CrayonShell\\themes\\assets\\<theme-id>`.
4. Confirm that `artwork.getByPath` from the installed 2.2.0 package returns the expected availability, data, MIME and size fields for: a local file with embedded art, a file with external folder art, a file without art, a cloud-only file, a stream and a CUE/subsong.
5. Confirm WebView2 decodes a validated `data:image/png`, `data:image/jpeg` and `data:image/webp` as the chosen rendering source in the packaged origin and in development mode.
6. Confirm the initial current-track path is supplied to a newly started background controller when playback was already active before the UI loaded.
7. Replace the cover file of a track without changing its path and verify whether the v2.2.0 host returns the new image or retains cached data.

A failed permission probe must fail the import/apply operation clearly and leave the previous theme metadata and asset intact. An artwork lookup failure must never block playback or prevent the theme-image/neutral fallback.

## 10. Stage boundaries and acceptance criteria

### B1 — this document

Accepted when architecture, sources, priorities, ownership, limits and host gaps are explicit. No application runtime changes are expected.

### B2 — visual background layer

Will implement only rendering and presentation of the controller's effective source. It must preserve existing panel layout and use Theme Engine tokens for neutral/overlay surfaces.

### B3 — manual image assignment

Will implement native image selection, validation, safe asset persistence, theme metadata integration and user feedback. This requires the installed-host file permission probes above.

### B4 — current-song artwork

Will implement live track reconciliation, artwork lookup, stale-request handling, cache and fallback to the theme image. It must not write artwork into theme assets automatically.

### B5 — portable theme assets

Will extend the theme package/export/import contract for binary assets, safely validate ZIP entry paths, preserve v1/v2 JSON and legacy ZIP imports, and add v3 migration tests.

### B6 — global settings and integration

Will register `background.global` through Settings Registry, expose the mode and presentation controls in Settings Center, and verify interaction with Theme Auto-Presets without merging their settings or responsibilities.

## References

The host API pages below explicitly identify themselves as v2.2.0 where noted:

- File API (v2.2.0): https://nereafantasia.github.io/foo_ui_webview2/api/file.html
- Dialog API (v2.2.0): https://nereafantasia.github.io/foo_ui_webview2/api/dialog.html
- Changelog, including v2.2.0 artwork-method behavior and the later v2.3.0 cover-cache fix: https://nereafantasia.github.io/foo_ui_webview2/changelog.html
- SDK TypeDoc response for `artwork.getByPath` (confirm exact payload against installed 2.2.0 typings): https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.ArtworkGetByPathSuccess.html
- SDK File System reference (byte helpers are convenience APIs; verify package version before relying on them): https://nereafantasia.github.io/foo_ui_webview2/sdk/file.html
