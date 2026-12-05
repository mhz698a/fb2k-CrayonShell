# Visual Backgrounds — Stage B1: redesigned architecture

## Status and scope

This document replaces the earlier B1 proposal. It records the revised product decisions before any runtime implementation.

B1 is an architecture and host-capability audit only. It must not change application behavior, CSS, theme files, playback, playlist state or Settings Registry.

The system is based on four principles:

1. All imported background images live in one shared profile folder. Images do not belong to individual theme folders.
2. Themes and background Auto-Presets store only relative references to those shared image files.
3. Theme export/import remains a normal, editable, single JSON file. Images are not embedded as Base64 and themes are not wrapped in ZIP packages.
4. Background selection is automatic and uses this exact priority: **playing song → playing subfolder → active theme → configured default**.

The background system uses images imported and managed by the user. It does not retrieve or use song artwork.

## 1. Existing architecture and constraints

### Theme Engine

The Theme Engine remains the owner of visual theme tokens and the active theme. Its current implementation includes:

- `src/features/theme/themePresets.js`: theme format, validation, normalization and token schema.
- `src/features/theme/themeService.js`: theme catalogue, active/default/manual theme selection, persistence and CSS token application.
- `src/features/theme/themeSettingsProvider.js`: active/default theme identifiers exposed through Settings Registry.
- `src/features/themeAutoPreset/themePresetResolver.js` and `themeAutoPresetController.js`: automatic theme selection based on playback context.

The current theme format is `crayonshell-theme` version 2. The normalizer rejects unknown fields, so adding a background reference requires an explicit schema migration. The current custom theme directory is:

```text
%profile%\\CrayonShell\\themes
```

Custom themes are editable JSON files named `<theme-id>.json`. Existing JSON import/export behavior is a feature to preserve, not replace.

### Playback context and Theme Auto-Presets

`src/features/playbackAutomation/playbackTrackContext.js` publishes track-change and stopped events. Theme Auto-Presets already consumes playback context and remains responsible only for choosing the active theme.

The new background Auto-Preset resolver is a separate subsystem. It may read the current playing track and the active theme, but it must not:
- change the active theme;
- rewrite Theme Auto-Preset rules;
- modify DSP presets;
- control playback or playlists;
- use ReFacets selection as a substitute for the track that is actually playing.

The background controller must reconcile the current playing track when it starts. It must not depend solely on receiving a future track-change event.

## 2. Shared image library

### One central folder

All manually imported background images are stored in one shared directory:

```text
%profile%\\CrayonShell\\backgrounds\\
    bg_<asset-id>.png
    bg_<asset-id>.jpg
    bg_<asset-id>.webp
```

This is a single, flat image folder. There are no per-theme asset directories.

The image library is independent of themes and background preset rules:
- One image can be reused by multiple themes.
- One image can be used by multiple song or subfolder rules.
- Replacing an image in the library must not require editing every reference if its asset filename remains unchanged.
- Importing an image copies it into this folder. The application must not retain a dependency on the original source path.
- The stored filename is generated from a stable asset ID, not from an arbitrary user-supplied filename.
- Original filenames may be retained as display metadata in the future, but must not be used to resolve the asset path.

The image service may enumerate this folder to build the image library shown in the UI. It must validate each file before treating it as a usable background.

### References from themes

Theme JSON files remain under `%profile%\\CrayonShell\\themes\\`. A theme stores only a path relative to its own JSON file:

```json
{
  "backgroundImage": "../backgrounds/bg_7f31a2.webp"
}
```

`backgroundImage` is optional. The referenced file must resolve inside the shared `backgrounds` directory. The theme does not own, copy or embed the image bytes.

This deliberately keeps the theme definition concise and quick to edit. The same image may be referenced by several themes without duplicating the file.

### References from background Auto-Presets

Background Auto-Preset rules are stored separately from theme JSON:

```text
%profile%\\CrayonShell\\background-presets.json
```

The preset file references the same shared image folder using paths relative to the CrayonShell profile root, for example:

```json
{
  "defaultImage": "backgrounds/bg_default.webp",
  "songRules": [],
  "subfolderRules": []
}
```

The background preset configuration is not embedded in a theme file. Theme JSON remains focused on theme tokens and the optional theme fallback image reference.

### Asset deletion and reference integrity

The service must identify references from:
- custom theme JSON files;
- the global default image setting;
- song rules;
- subfolder rules.

An image that is still referenced must not be silently deleted. The UI should identify the references and require them to be reassigned or explicitly removed first. Missing files must be reported as unavailable; their references must not be silently erased from JSON.

## 3. Background Auto-Preset resolution

### Required priority

The active background is resolved in this exact order:

| Priority | Source | Match rule |
|---:|---|---|
| 1 | Playing song | Exact normalized media path and subsong identity |
| 2 | Playing subfolder | Exact normalized directory containing the currently playing track |
| 3 | Active theme | The `backgroundImage` reference in the active Theme Engine snapshot |
| 4 | Default | The image configured as `defaultImage` in `background-presets.json` |
| 5 | Neutral surface | Existing neutral surface from the active theme when no usable image is configured |

A higher-priority match wins. The lower-priority sources are fallbacks, not competing modes.

### Song rules

A song rule identifies a track using persistent media identity:
- normalized absolute media path;
- subsong index when applicable, so CUE tracks sharing one file can have distinct backgrounds.

Do not persist SDK handle objects as the rule identity. Handles may be used while the application is running, but a rule must survive restart. If the same file is moved, its path-based rule will need to be updated; the system must not guess a replacement from title/artist metadata.

The rule model should include a stable rule ID, enabled state, track identity and shared image reference. Duplicate enabled rules for the same track identity must be prevented or resolved explicitly by the editor.

Tracks without a stable local path cannot have a persistent exact-path rule in this initial contract. They continue to the next resolvable priority.

### Subfolder rules

A subfolder rule matches the normalized directory containing the currently playing track. The folder is derived from the current track path, not from:
- the selected ReFacets year or subfolder;
- the currently highlighted playlist row;
- the folder last browsed by the user;
- a manually selected location unrelated to playback.

This makes the rule follow the song that is actually sounding. The same rule model can work with Yearbook folders and with folders outside Yearbook. When the existing directory catalog can identify a Yearbook subfolder, that information may be used for display and validation, but the normalized folder path remains the matching identity.

A subfolder rule should contain a stable rule ID, enabled state, normalized directory identity and shared image reference. Duplicate rules for the same normalized directory must be prevented or resolved explicitly by the editor.

### Resolution and failure behavior

The resolver checks each priority in order. If the matching rule is disabled, has no image reference, or points to an unreadable/invalid image, it continues to the next priority and records a diagnostic. A broken high-priority rule must not leave the UI blank or keep displaying an unrelated image indefinitely.

On track change:
1. Resolve the exact song rule.
2. If no usable song image exists, resolve the playing subfolder rule.
3. If no usable subfolder image exists, resolve the active theme image.
4. If that image is unavailable, resolve the configured default.
5. If none is usable, show the active theme's neutral surface.

On stop, there is no playing song or playing subfolder. Resolution starts at the active theme and then falls back to the configured default and neutral surface.

Pausing or resuming the same track must not change the resolved rule. Seeking must not trigger a new resolution. When the active theme changes, refresh the theme fallback; do not replace a currently valid song or subfolder match with the lower-priority theme image.

### Relation to Theme Auto-Presets

The two automatic systems remain independent:

- Theme Auto-Presets selects the active theme.
- Background Auto-Presets selects the effective image.

The background resolver reads the final active theme as priority 3. Therefore, a song-specific or subfolder-specific background can remain active even while Theme Auto-Presets changes the theme. The active theme's image is only used when neither higher-priority background rule supplies a usable image.

## 4. Component responsibilities

### `backgroundImageService`

Owns the shared image library and image resources:
- native file selection and import;
- copying image files into the one shared `backgrounds` directory;
- file enumeration and metadata;
- signature, format, size and dimension validation;
- resolving the safe relative references used by themes and presets;
- loading and decoding local image files for the rendering layer;
- reference checks before delete/replace;
- a bounded in-memory cache and resource cleanup;
- structured errors for missing, corrupt, unsupported, oversized or inaccessible images.

It does not retrieve artwork, choose the active preset, change themes or render UI.

### `backgroundAutoPresetService`

Owns the persisted automatic-background rules:
- `background-presets.json` validation and migration;
- song and subfolder rule CRUD;
- default image reference;
- duplicate-rule detection;
- resolving the matching rule candidates from a playback identity and folder path.

The service stores references to shared images, never copies image bytes into its rule JSON.

### `backgroundController`

Coordinates:
- current playback track context;
- the Background Auto-Preset resolver;
- the active Theme Engine snapshot;
- the default background reference;
- `backgroundImageService` load results.

It publishes an immutable effective-background state for the rendering layer. It protects against stale asynchronous file reads with request generations. It does not change theme, playback, playlist selection, ReFacets or DSP state.

### Rendering layer (B2)

A future `BackgroundLayer` renders the effective image and presentation settings. It contains no file access, preset matching, persistence or host API calls. It must remain behind existing panels and controls and must not intercept their interaction.

## 5. Theme schema and JSON export/import

### Theme format evolution

The current v2 theme normalizer rejects unknown fields. Add the optional `backgroundImage` string through an explicit format version migration; the proposed next format is v3.

Requirements:
- v1 and v2 themes remain importable.
- Themes without `backgroundImage` remain valid.
- v3 stores only the relative path string, never Base64 or image bytes.
- Built-in themes remain immutable; users duplicate/create a custom theme before assigning a background.
- The reference must be validated and constrained to the shared image folder.
- Theme token editing and serialization remain independent from binary image management.

### JSON remains the export format

Theme export/import remains one normal, editable JSON file. Do not replace it with ZIP, do not embed images as Base64, and do not introduce a required package format.

When a theme is exported, its `backgroundImage` relative reference is included as an ordinary JSON string. A user can edit the theme's tokens or change the reference using a text editor without unpacking an archive or editing encoded binary data.

The image itself is managed separately in the shared `backgrounds` folder. To transfer a theme with its image to another installation, copy the referenced image file into that installation's shared folder while preserving its asset filename. The JSON remains independently editable and importable.

If an imported theme references an image that is not present:
- import the theme definition;
- preserve the unresolved relative reference;
- report that the background image is missing;
- fall back through the background priority chain;
- do not silently clear the reference or reject otherwise valid theme tokens.

B5 must test JSON-only export/import, v1/v2 compatibility, v3 normalization, valid relative references and missing-image warnings. A ZIP bundle or embedded-image export is explicitly out of scope.

## 6. Host and SDK contract

The repository pins `foo-webview-sdk 2.2.0`. The v2.2.0 host File API and Dialog API documentation describe the operations relevant to importing and storing user-owned images.

### Native image selection

The host exposes `dialog.openFile` with a title, multiple-selection option, default path and extension filters. The response returns selected file paths, not image bytes.

The picker can filter to PNG, JPEG and WebP. That filter is a usability feature only; the image service must inspect and validate the actual file contents.

Selecting a file does not itself prove that the WebView has permission to read its path. The installed-host probe must confirm that `file.read` can access a user-selected file outside the profile directory.

### Binary file operations

The documented v2.2.0 File API includes:
- `file.read(path, { encoding: 'binary' })`;
- `file.write(path, content, { encoding: 'binary', atomic: true })`;
- `file.mkdir`;
- `file.list`;
- `file.getInfo`.

The documented binary write contract expects a `base64:` prefix when writing encoded bytes. The service must use the v2.2.0 contract actually exposed by the installed SDK and host. Do not assume convenience helpers from a different SDK version.

The application must preserve structured host errors. A permission error is not the same as a missing image and must not be silently converted into a neutral fallback during import.

### Path and permission constraints

The v2.2.0 host documents classic Win32 path limits. The shared folder and generated filenames should remain short. Use generated asset IDs and fixed safe extensions rather than retaining long user-provided filenames.

The existing Theme Engine's use of `%profile%\\CrayonShell\\themes` does not prove that the new shared directory is writable in every host execution mode. B1 records the API contract; the installed host must still be probed before B3 depends on arbitrary source-file access and writes into `%profile%\\CrayonShell\\backgrounds`.

## 7. Formats, validation and resource management

### Accepted image formats

The initial image library accepts:
- PNG (`image/png`);
- JPEG (`image/jpeg`);
- WebP (`image/webp`).

Do not accept SVG, GIF, BMP, animated formats, HTML or unknown formats in the first implementation. File extensions and picker filters are not trusted MIME evidence. Validate magic bytes and successful image decoding.

### Proposed limits

These are application limits, not host API limits:

| Check | Proposed limit |
|---|---:|
| Source file size | 20 MiB |
| Width or height | 8192 px |
| Total decoded pixels | 24 megapixels |
| Decoded-image cache | 64 MiB |
| Cache entries | 24 |

Validate the byte count before decoding, then file signature/MIME, decode success, positive dimensions, edge/pixel limits and extension agreement. Do not silently resize the user's original image in B1. Any future derived-image optimization must preserve the original imported asset unless the user explicitly replaces it.

### Cache

- Cache only images from the shared user-managed folder.
- Key entries by stable asset path plus file metadata (at least size and modification time) so replacements invalidate the previous decoded image.
- Use bounded LRU eviction.
- Do not evict the currently displayed image while the rendering layer holds it.
- Decode once per cache entry, not on every React render.
- If Blob/object URLs are used, revoke them on eviction/replacement.
- Do not cache playback artwork because artwork is not a source in this design.
- Supersede stale pending reads when the effective asset changes or the controller is disposed.

## 8. Global presentation preferences

B6 will register global presentation preferences independently from theme image references and Auto-Preset rules.

Proposed presentation settings:

```json
{
  "fit": "cover",
  "position": { "x": 50, "y": 50 },
  "opacity": 1,
  "blur": 0,
  "overlayOpacity": 0
}
```

Validation:
- `fit`: `cover | contain`;
- position axes: 0–100;
- opacity: 0–1;
- blur: 0–12 CSS pixels;
- overlay opacity: 0–0.65.

The default image reference belongs to `background-presets.json`, not to presentation preferences. Theme JSON stores only the theme's optional image reference. Preset rules store only their rule identity and shared image reference.

The neutral fallback uses the active theme's existing surface tokens. The background layer must not introduce a second independent color palette.

## 9. Host validation required before implementation

The following checks must run in the user's installed foobar2000 / foo_ui_webview2 2.2.0 environment before B3 relies on the host file operations:

1. Confirm `dialog.openFile` opens in the actual CrayonShell execution mode.
2. Select PNG, JPEG and WebP files outside the profile directory and verify that `file.read(path, { encoding: 'binary' })` can read them.
3. Verify `file.mkdir`, atomic binary `file.write`, read-back, `file.list`, `file.getInfo` and delete in `%profile%\\CrayonShell\\backgrounds`.
4. Confirm the packaged WebView2 origin can decode validated PNG, JPEG and WebP data loaded from the shared folder.
5. Confirm the generated asset paths stay inside the shared folder and within the host's path-length restrictions.
6. Confirm image replacement invalidates the decoded cache when size or modification time changes.
7. Confirm the controller can obtain the current playing track path and derive the containing directory when it starts after playback is already active.

A failed source-file permission probe must leave the prior image library contents and references intact. An image read/decode failure must fall through the priority chain and must not affect playback.

## 10. Stage boundaries and acceptance criteria

### B1 — this document

Accepted when this architecture, source priority, shared image storage, relative references, JSON-only theme export/import, Auto-Preset rules and host limitations are explicit. No runtime changes are expected.

### B2 — visual background layer

Implement only the rendering layer and presentation of the effective image. Preserve the existing layout and ensure the background never intercepts input.

### B3 — shared image library and manual assignment

Implement the single shared image folder, image enumeration/import/validation, selection of an existing library image, assignment to a custom theme, and management of the global default image. No per-theme binary folders and no artwork integration.

### B4 — Background Auto-Presets

Implement song and playing-subfolder rules with the fixed priority:
1. exact playing song;
2. containing folder of the playing song;
3. active theme image;
4. configured default image;
5. neutral surface.

Keep this resolver independent from Theme Auto-Presets. It must follow the track actually playing, not the currently selected playlist row or ReFacets filters.

### B5 — JSON theme export/import

Implement the v3 optional relative `backgroundImage` field while preserving v1/v2 imports and a single editable JSON export. Do not embed binary image data and do not create a required ZIP package. Missing referenced images must produce a clear warning while preserving the theme definition.

### B6 — settings and integration

Expose global presentation preferences and background Auto-Preset management through the appropriate settings UI. Verify that theme changes, track changes, stop and restart update the background without modifying playback, playlists, DSP, Spectrum, waveform or Theme Auto-Preset state.

## References

- File API (v2.2.0): https://nereafantasia.github.io/foo_ui_webview2/api/file.html
- Dialog API (v2.2.0): https://nereafantasia.github.io/foo_ui_webview2/api/dialog.html
- Changelog: https://nereafantasia.github.io/foo_ui_webview2/changelog.html
- SDK File System reference: https://nereafantasia.github.io/foo_ui_webview2/sdk/file.html
