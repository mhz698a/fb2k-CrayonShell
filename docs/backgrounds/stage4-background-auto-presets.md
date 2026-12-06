# Visual Backgrounds — Stage B4: Background Auto-Presets

## Scope

B4 adds the independent rule resolver, persistence API and playback controller for user-managed background images. It uses the playing track context. It does not use song artwork, selected playlist rows, ReFacets filters, DSP state or Theme Auto-Preset rules.

The Background Auto-Preset management dialog and presentation preferences were added in B6. B4 continues to own the resolver, rule storage API and playback controller.

## Resolution priority

1. Exact playing song identity: normalized absolute path plus subsong index.
2. Deepest enabled subfolder rule containing the playing track.
3. Active theme image.
4. Configured global default image.
5. Neutral surface of the active theme.

The resolver returns the ordered candidates. The controller attempts each image in order and falls through when a file is missing, unreadable or invalid. A stale asynchronous read from a previous track cannot replace the latest result.

Subfolder matching uses normalized Windows paths with a directory boundary check. Only the deepest matching containing directory is selected, following the same playing-folder pattern as the DSP and Theme Auto-Preset systems. A failed folder image falls through to the active theme rather than trying a parent-folder rule. The path is derived from the track that is actually playing, never from selection or browsing state.

## Rule model

The configuration remains in %profile%\CrayonShell\background-presets.json. It stores relative references into the shared backgrounds folder and never stores image bytes.

Song rule fields:
- stable ID;
- absolute media path;
- integer subsong identity (zero for a whole-file track);
- relative shared-image reference;
- enabled state.

Subfolder rule fields:
- stable ID;
- absolute directory path;
- relative shared-image reference;
- enabled state.

Enabled duplicates for the same song identity (path plus subsong) or folder path are rejected. Disabled duplicates may be retained. Rule IDs are unique across both collections. The autoPresetsEnabled flag bypasses song and folder rules while preserving active-theme and global-default fallbacks.

The service exposes set/remove operations for song and subfolder rules, a global enable flag and a pure resolver. Before a rule is stored, its image reference is checked against the shared image library. Image deletion is blocked while any rule references it.

## Playback integration

The controller subscribes to playbackTrackContextService and reconciles the current track when it starts. The shared context retains the SDK subsong value as well as the playing path, so CUE entries sharing the same file can select separate backgrounds. A change of subsong on the same path is published as a new playing-track identity.

On track change, the controller resolves the current song, containing folders, active theme and default. On stop it resolves from active theme onward. Theme changes re-evaluate the fallback chain; pause, resume and seeking do not create new rule matches. The controller never modifies active theme, DSP presets, playback, playlists or ReFacets.

## Ctrl+P shortcut correction

The local keydown capture listener remains as a fallback when the WebView itself has focus. While the main CrayonShell window is active, the controller registers the native Ctrl+P hotkey and listens for the host keyboard event. Main-window activation and state-change events register the hotkey after activation or restore; deactivation unregisters it. The key is also reserved for the page while the WebView has focus. The native hotkey is not intentionally kept registered while CrayonShell is inactive.

If native registration is rejected, the focused-WebView listener remains available. Host-side verification is still required for startup, restore, switching to another application and hotkey conflicts.

## Files

- src/features/backgrounds/backgroundImageSettings.js
- src/features/backgrounds/backgroundAutoPresetResolver.js
- src/features/backgrounds/backgroundAutoPresetService.js
- src/features/backgrounds/backgroundAutoPresetController.js
- src/features/playbackAutomation/playbackTrackContext.js
- src/features/shortcuts/spotlightShortcutController.js
- unit tests for the resolver, service, controller and shortcut lifecycle
- src/App.jsx

## Verification boundary

Unit tests validate rule identities, nested folder priority, fallback behavior, unreadable images, stale reads, CUE subsongs and native shortcut lifecycle. GitHub Actions validates the automated tests and production build. Native hotkey behavior and shared image file I/O still require verification in the installed foobar2000 host.
