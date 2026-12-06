# Visual Backgrounds — Stage B5: v3 theme JSON and shared background references

## Scope

B5 evolves the Theme Engine file schema from v2 to v3 and moves custom-theme background assignments from the temporary B3 bridge into each theme JSON.

This implementation follows the redesigned B1 architecture documented in PR #24:
- one shared image directory at \`%profile%\\CrayonShell\\backgrounds\\\`;
- theme JSON stores a relative reference only;
- image bytes are not embedded in JSON;
- no mandatory ZIP package and no new ZIP export;
- ZIP files produced by older versions remain importable.

The original B5 proposal in the planning TXT described Base64 embedding. That approach was superseded by the accepted B1 redesign and is not implemented.

## v3 theme schema

The optional \`backgroundImage\` field points from the theme JSON directory into the shared image library:

\`\`\`json
{
  "format": "crayonshell-theme",
  "formatVersion": 3,
  "id": "midnight-blue",
  "name": "Midnight Blue",
  "description": "Custom theme",
  "backgroundImage": "../backgrounds/bg_0123456789abcdef0123456789abcdef.webp",
  "tokens": {}
}
\`\`\`

The normalizer accepts format versions 1, 2 and 3. Missing \`backgroundImage\` is normalized to an empty string. Serialization always emits \`formatVersion: 3\`.

A non-empty reference must match the generated shared-library asset name and the exact relative location \`../backgrounds/\`. Absolute paths, remote URLs, arbitrary nested paths and traversal outside the shared folder are rejected.

The helper conversions are explicit:
- theme JSON reference: \`../backgrounds/bg_<asset-id>.<ext>\`;
- Background Auto-Preset / image-library reference: \`backgrounds/bg_<asset-id>.<ext>\`.

## Migration of the B3 compatibility bridge

B3 temporarily stored custom-theme assignments in \`background-presets.json\` under \`themeImages\`.

On Theme Engine initialization, B5 now:
1. loads saved custom themes;
2. reads the existing background settings through \`backgroundImageService\`;
3. converts each assignment for an existing custom theme into the relative v3 \`backgroundImage\` field;
4. atomically writes the theme JSON;
5. removes the old \`themeImages\` entry only after the theme JSON write succeeds.

If the theme JSON write fails, the previous mapping remains intact for a later retry. Orphan mappings for a theme that no longer exists are preserved rather than silently discarded. If an image file is missing or invalid, the valid relative reference is still migrated and a warning is retained; the B4 priority chain can then fall through to the next available background source.

## Image library integration

The library manager now reads and writes custom-theme assignments through Theme Engine v3 JSON. Clearing an assignment removes the optional field from the custom theme JSON. Built-in themes remain immutable.

The image library's deletion check includes:
- the global default image;
- legacy or unresolved B3 theme mappings;
- song rules;
- subfolder rules;
- every theme JSON \`backgroundImage\` reference.

An image still referenced by a theme cannot be sent to the Recycle Bin until the assignment is removed or changed.

The B3 image list filter was also corrected: a double-escaped extension separator had caused successfully imported assets to be omitted from the visible library. An automated regression assertion now verifies that a newly imported image appears in the service snapshot.

## JSON export and import

Export still creates one editable \`.json\` file. \`backgroundImage\` is serialized as an ordinary relative path string. The JSON contains no Base64 data, image dimensions, binary payload or absolute machine path.

Import:
- accepts v1 and v2 legacy definitions and v3 definitions;
- normalizes and validates the theme tokens and relative background reference before saving;
- preserves the reference when the shared image is not present on the receiving installation;
- reports a warning when the referenced asset cannot be loaded or validated;
- never rejects otherwise valid theme tokens merely because the optional background file is missing;
- preserves the existing duplicate-ID conflict flow and never silently overwrites a theme.

The image asset is copied separately between installations while retaining its generated filename, into \`%profile%\\CrayonShell\\backgrounds\\\`. The importer does not create a per-theme folder or embed the binary in the JSON.

The existing 256 KiB theme-definition limit remains appropriate because the JSON contains metadata and relative paths only. ZIP import remains for older ZIP exports; current export remains JSON-only.

## Tests

Automated coverage includes:
- v1/v2 normalization and v3 serialization;
- v3 relative path acceptance and absolute/traversal rejection;
- conversion between shared-library and theme-relative references;
- migration of the temporary B3 mapping only after a successful JSON write;
- preservation and warning for a missing shared image;
- image deletion protection for references held by theme JSON;
- imported-image visibility in the library snapshot.

## Boundaries

B5 does not add the global presentation settings UI or the Background Auto-Preset management dialog. Those remain in B6. The visual opacity, fit, position and blur controls are not exposed by B5.
