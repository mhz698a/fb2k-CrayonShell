# Visual Backgrounds — Stage B6: settings, backups and auto-preset integration

## Scope

B6 completes the settings and management surface for the visual background system. It keeps the Background Auto-Preset resolver, Theme Engine, Theme Auto-Presets and Settings Registry as separate subsystems.

## Global presentation settings

The `background.presentation` Settings Registry provider owns global presentation preferences:

- visibility enabled/disabled;
- image fit (`cover` / `contain`);
- image opacity from 0 to 1;
- zoom from 1× to 3×, anchored to the configured image position;
- ActivityBar rail and side-panel surface opacity from 0 to 1, without fading panel text or controls;
- blur from 0 to 12 CSS pixels;
- horizontal and vertical position from 0 to 100 percent;
- dark overlay opacity from 0 to 0.65.

Settings are stored separately from image resources and background Auto-Preset rules. The Settings Registry provider participates in global Settings Center backup and restore. Restoring presentation settings does not package or duplicate image files, theme JSON resources or the image cache.

The Appearance section applies updates immediately to the existing BackgroundLayer. The zoom control scales the image around the configured horizontal/vertical position so Contain can be repositioned visibly once zoom creates image overflow. ActivityBar opacity changes only the rail and the backgrounds of its ReFacets, Yearbook Explorer and Playlist Manager surfaces; text and controls retain full opacity. Disabling visual presentation hides the image without deleting the current assignment, image references or Auto-Preset rules. Re-enabling it reuses the current controller result.

## Background Auto-Preset management

The new Background Auto-Preset manager uses the existing B4 service API and the shared image library. It supports:
- adding a rule for the currently playing local track, including its native subsong identity;
- adding a rule for the currently playing track's containing folder;
- changing the image selected by each rule;
- enabling/disabling individual rules;
- removing rules;
- globally bypassing song and folder rules while retaining theme and default fallbacks.

The manager shows the active theme image and configured global default. Those assignments are not copied into song/folder rules:
- a custom theme owns its image reference in the v3 theme JSON;
- the global default owns its reference in `background-presets.json`;
- song and subfolder rules own their references in the same background settings file.

The image library manager remains the single point for importing and assigning assets to a custom theme or the global default. Built-in theme immutability and shared-image reference protection remain in force.

## Resolution and lifecycle

Background resolution remains:

1. Exact playing song path + subsong, when song/folder rules are enabled.
2. Deepest enabled containing subfolder rule.
3. The active Theme Engine theme's v3 `backgroundImage`.
4. The configured global default image.
5. Neutral theme surface.

The playback controller listens to the shared playback-track context, Theme Engine updates and background rule changes. A track change recomputes song/folder candidates against the actual playing path. A Theme Auto-Preset theme change recomputes the fallback using the new active theme without changing the currently playing song identity. Generation guards keep obsolete image reads from replacing the latest result.

A missing image does not clear its saved preference or rule. The controller tries the next candidate in the priority order.

## ActivityBar quick access

The Settings button's contextual menu now provides direct access to:
- Settings → Appearance;
- Theme Auto-Presets manager;
- Background Auto-Presets manager;
- shared background image library;
- existing diagnostics, backup, waveform cache, DSP Auto-Presets and ActivityBar manager actions.

The image-library shortcut opens the Appearance section and launches the existing library manager. It does not create a second image library UI or duplicate asset storage.

## Persistence and backup boundary

| Data | Owner | Global Settings backup |
|---|---|---|
| Background visibility, fit, image opacity, zoom, blur, position, overlay, ActivityBar panel opacity | `background.presentation` provider | Included |
| Song and subfolder rules, global default reference | `background-presets.json` / Background Auto-Preset service | Not duplicated as a Registry provider |
| Custom theme image reference | Theme JSON v3 | Not included; theme export/import owns it |
| Shared image bytes | `%profile%\\CrayonShell\\backgrounds\\` | Not included; assets are transferred separately |
| In-memory image data cache | Background Image Service | Excluded |

No artwork cache is created or exported.

## Files

- `src/features/backgrounds/backgroundPresentation.js`
- `src/features/backgrounds/backgroundPresentationSettings.js` (provider schema v2; migrates v1 backups)
- `src/features/backgrounds/backgroundAutoPresetService.js`
- `src/features/backgrounds/backgroundAutoPresetController.js`
- `src/components/backgrounds/BackgroundAutoPresetDialog.jsx`
- `src/components/settings/SettingsCenterDialog.jsx`
- `src/components/activitybar/ActivityBar.jsx`
- `src/components/BackgroundLayer.jsx`
- `src/styles/background-auto-preset.css`
- `src/styles/background-presentation-settings.css`

## Verification boundary

Automated tests cover background settings normalization and persistence, B4 resolution and rule behavior, and the application build. Manual verification is still required inside the installed foobar2000 host for settings backup/restore, profile file operations, changing track/theme while playback continues, missing-image fallback and the ActivityBar modal-navigation flow.
