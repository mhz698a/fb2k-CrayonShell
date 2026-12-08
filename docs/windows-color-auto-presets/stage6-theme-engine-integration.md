# Stage 6 — Theme Engine and Theme Auto-Presets integration

## Scope

Stage 6 connects the effective CrayonShell theme to the independent Windows Bridge. It adds no settings dialog; the activation and per-theme controls are introduced in Stage 7.

## Frontend bridge client

The client discovers:

<code>%profile%\foo_crayonshell_windows_bridge\service.json</code>

It reads this file through the trusted foo-webview-sdk file API. It validates the service marker, protocol version, positive process ID, loopback-only URL (127.0.0.1), 256-bit Base64URL bearer token, instance ID and expiration. It never accepts a remote hostname or a URL supplied by the theme.

HTTP requests use the descriptor port and Authorization: Bearer, JSON content type, no-store caching, omitted browser credentials and bounded request timeouts. The client verifies system health and agent heartbeat before a color operation. It refreshes the descriptor after authentication or connection failures so a restarted bridge instance can be discovered without restarting CrayonShell.

Allowed API operations are the typed capabilities/apply/restore routes already exposed by Windows Bridge. Accent and Taskbar Tint requests are independent. A failure or unsupported provider in one does not block the other.

## Effective theme flow

The Windows Color Auto Presets controller subscribes to ThemeService rather than maintaining a second theme catalog or duplicating Theme Auto-Preset matching rules.

The Theme Auto-Preset controller already changes the active theme through ThemeService.applyTheme(). Those changes, manual theme selections and the configured default theme therefore reach the same listener and resolve through one path. Theme editor previewTheme values are deliberately ignored: a temporary token preview must not alter the user's Windows session.

The controller reads activeTheme and defaultThemeId from the current Theme Service snapshot. It treats the built-in default theme and the configured default theme as a request to restore the Windows values owned by CrayonShell. It uses theme.tokens.accent as the default Windows Accent Color and Taskbar Tint color, applies per-theme Accent and Taskbar overrides when present, inherits the resolved Accent color for Taskbar Tint when no Taskbar override exists, and passes the configured Taskbar alpha separately.

CSS color tokens are normalized to the bridge's strict #RRGGBB contract. Hex, RGB/RGBA and HSL/HSLA are converted locally without depending on DOM rendering. Unsupported CSS color expressions are reported for that subsystem instead of being guessed or sent to Windows.

## Focus and process lifetime

The frontend does not synthesize or forward window-focus state. Stage 5 already moved this responsibility into the native Windows component, which checks the real foreground HWND/PID and supervises foobar2000/helper lifetime. Accent API requests are therefore safe to make from the theme listener: the native host defers Accent while foobar2000 is in the background, restores on focus loss and reapplies the latest desired color on focus gain. Taskbar Tint remains active independently of foreground focus for the foobar2000 process lifetime.

This keeps focus and process ownership outside React and WebView2. The frontend only sends desired appearance, not untrusted claims about which window is foreground.

## Settings and safe default

The new global settings provider is windows.color-auto-presets and is included in Settings Service backups. Its persisted fields are:

- Master enabled flag.
- Independent accentEnabled and taskbarEnabled flags.
- Per-theme accentColorOverrides and taskbarColorOverrides.
- Taskbar alpha (0–255).

The master flag defaults to false. With the master flag off and no pending restore marker, the controller does not read the descriptor or send any loopback request. Enabling the feature is the explicit opt-in that allows bridge discovery; the built-in or configured Default theme still does not apply colors. Stage 7 will expose these settings in Appearance.

## Failure isolation

If service.json is absent, expired or malformed, the loopback service is unreachable, authentication fails, or the agent is unavailable, the controller publishes an unavailable state and retries discovery/health periodically while the feature is enabled or a restore marker is pending. With the feature disabled and no pending restore, it makes no loopback requests. It does not throw through React rendering, block playback, or prevent Theme Engine and Theme Auto-Presets from changing themes.

A failed or unsupported Accent provider does not stop Taskbar Tint. A failed or unsupported Taskbar provider does not stop Accent Color. Selecting Default or disabling the feature restores only the subsystems that have a pending ownership marker; unowned subsystems do not receive redundant restore requests.

## Verification

Stage 6 adds Node tests for descriptor validation, loopback-only URL, token and expiry; bearer authentication, typed route payloads, missing descriptor and descriptor refresh; settings normalization, backup provider registration, per-theme color overrides and alpha; hexadecimal, RGB/RGBA and HSL/HSLA token conversion; Theme Service changes, preview isolation, Default restoration and independent subsystem failures; and absent bridge behavior without disrupting the rest of CrayonShell.

CI runs the full npm test suite and production build for the CrayonShell PR. No test writes the Windows registry or injects into Explorer.

## Installation gate

Stage 6 is frontend integration only. It does not make the native package ready for daily installation. Stage 7 settings UI, Stage 8 packaging/update/compatibility validation, installed foobar2000/WebView2 lifecycle checks and visual validation on a real supported Windows 11 desktop remain required.

## Pending restore marker

Before sending the first Accent or Taskbar Tint apply request, the controller stores a separate transient marker in local storage identifying the subsystem whose global Windows state it may have changed. The marker is not part of the theme JSON or the global settings backup. It is cleared only after the corresponding restore endpoint succeeds. If WebView2 reloads or loses its connection, the next controller instance retries only the marked restorations; a damaged marker is treated conservatively as both subsystems requiring restore. If local storage cannot persist a marker, the controller refuses to apply that subsystem.
