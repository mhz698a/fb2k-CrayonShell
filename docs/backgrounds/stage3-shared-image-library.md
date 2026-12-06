# Visual Backgrounds — Stage B3: shared image library

## Scope

B3 implements the shared, user-managed image library and its assignment UI. The architecture follows the redesigned B1 document:
- one flat folder at `%profile%\\CrayonShell\\backgrounds\\`;
- reusable image assets shared by themes and future Background Auto-Preset rules;
- relative references only;
- no artwork;
- theme JSON remains unchanged during B3.

## Implementation

- `backgroundImageService` creates and enumerates the shared directory.
- The native file picker selects one or several source images. The service reads each selected file through `file.read(..., { encoding: 'binary' })`, validates its actual signature and decoded dimensions, then writes the Base64 bytes into the shared profile directory using atomic binary `file.write`.
- Accepted formats: PNG, JPEG and WebP. SVG, GIF, BMP and unknown formats are rejected.
- Limits: 20 MiB per source, 8192 pixels per edge and 24 megapixels total.
- Imported files receive generated stable names; their original source paths and names are not used as permanent asset references.
- The image library displays name, size, modification time and a selected-image preview. The same asset can be reused by more than one destination.
- Images can be assigned to a custom theme or as the global default. Built-in themes are protected and must be duplicated first.
- Images referenced by the default, a theme or a future preset rule cannot be deleted silently. Unreferenced assets are sent to the Windows Recycle Bin.
- Data URLs are generated only for the in-memory preview/rendering path and are kept in a bounded cache. JSON settings contain only relative asset paths.

## Compatibility bridge and B5 migration

During B3, the theme file schema remained v2 and custom-theme assignments were stored temporarily in `background-presets.json` under `themeImages`, alongside the global `defaultImage` and reserved Auto-Preset rule arrays. B5 now migrates each existing custom-theme assignment into the optional relative `backgroundImage` field in the v3 theme JSON. The legacy mapping is removed only after the corresponding theme JSON has been saved successfully. No image bytes are stored in either JSON file.

## Host boundary

The API calls follow the v2.2.0 File and Dialog contracts. The application reports permission or I/O errors and does not silently treat them as a missing image. The repository cannot execute the installed foobar2000 host from CI, so source-file read permission and binary read/write must still be exercised in the user's installed host before declaring host compatibility verified.

## Files

- `src/features/backgrounds/backgroundImageSettings.js`
- `src/features/backgrounds/backgroundImageService.js`
- `src/features/backgrounds/backgroundImageSettings.test.js`
- `src/features/backgrounds/backgroundImageService.test.js`
- `src/components/BackgroundLibraryDialog.jsx`
- `src/styles/background-library.css`
- `src/App.jsx`
- `src/components/settings/SettingsCenterDialog.jsx`

## Boundaries

B3 does not implement song/subfolder matching or alter theme JSON schema. B4 owns Background Auto-Presets; B5 owns the v3 theme JSON migration and final per-theme reference field.
