# Stage 7 — Windows Color Auto Presets appearance settings

## Scope

Stage 7 adds the user-facing controls inside the existing Appearance page in Settings Center. It uses the settings provider and Theme Service already introduced in Stage 6; it does not create a second theme catalog or a second persistence system.

## Controls

- A master opt-in switch for Windows synchronization, off by default.
- Independent Windows Accent Color and Taskbar Tint switches.
- Per-theme Accent Color overrides, with a one-click reset to the theme's Accent token.
- Per-theme Taskbar Tint overrides, with a one-click reset to inherit the resolved Accent color.
- A global Taskbar alpha slider with the native 0–255 range.
- A local preview of the active theme's resolved Accent and Taskbar colors. Preview is informational and never calls the Windows Bridge.
- A manual capability check for Windows Bridge, Windows Agent, Accent and Taskbar Tint.
- Independent status and error presentation for the two native subsystems.
- A manual “Disable and restore Windows” action. It turns the master switch off and asks the Stage 6 controller to restore only subsystems whose durable ownership markers are set.

## Safety and behavior

- The master switch remains off by default. Editing colors, changing the slider, or opening Appearance does not discover the descriptor or issue loopback requests.
- Only the explicit “Check” action can query diagnostics while the feature is disabled. It does not apply colors.
- Default (including a configured custom default theme) is a restoration state; its per-theme color inputs are disabled.
- Taskbar inherits the resolved Accent override unless a Taskbar-specific override exists.
- Manual restoration disables automatic synchronization before requesting restoration, preventing an immediate re-apply on the next Theme Service update.
- If the service is absent, unsupported or disconnected, the UI keeps the saved preferences and retains pending restore markers.
- The visual preview is local CSS only; it does not send apply requests.

## Initial real-environment installation feedback

The user installed the native Windows Bridge component in the real foobar2000 environment and reported no perceptible performance degradation or UI stalls after installation. This is an initial installation/runtime observation only. It does not yet confirm Accent application, Taskbar XAML rendering, foreground transitions, restoration or helper-restart recovery.

## Verification

Node tests cover the manual capability-check path, independent unsupported/error results and the unavailable-service path. The full CrayonShell CI remains the acceptance gate for this stage.

## Installation status

Stage 7 adds the Appearance controls but does not complete Stage 8 packaging/update/compatibility work. The native component has been installed experimentally in the user's real environment; continue with controlled validation of Accent, Taskbar Tint and restoration. This is not a daily-release declaration.
