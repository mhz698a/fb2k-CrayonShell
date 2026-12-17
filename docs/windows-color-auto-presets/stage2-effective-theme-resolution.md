# Stage 2 — Effective theme resolution

## Responsibility

Theme Auto-Presets remains the only component that resolves track/folder rules and selects the effective CrayonShell theme. Windows Color Auto Presets does not inspect playback paths, match rules, infer a theme from a token, or maintain a second theme catalog. It consumes the confirmed ThemeService snapshot.

## Startup ordering

The application initializes Theme Engine once, starts Theme Auto-Presets, and only then starts Windows Color Auto Presets. Starting Theme Auto-Presets synchronously resolves the current playback context when one is already available. Windows Color Auto Presets therefore performs its first resolution against the resulting effective theme instead of racing the initial playback/theme selection.

Both controllers continue to observe their own authoritative sources:

- Theme Auto-Presets listens to playback context and ThemeService, then applies the resolved theme through ThemeService.
- Windows Color Auto Presets listens to ThemeService and settings changes. Manual theme selection, automatic track/folder changes, stop/fallback, and the configured default all reach the same theme snapshot.
- previewTheme is not an effective theme and must not trigger a Windows appearance change.

## Lifecycle

The controllers start only after Theme Engine initialization succeeds. Cleanup runs in reverse dependency order: Windows Color Auto Presets stops first, then Theme Auto-Presets. If initialization fails or the React application unmounts before initialization completes, neither controller is left running.

## Scope boundary

This stage establishes deterministic resolution and event ordering only. It does not implement native appearance application, session ownership, or restoration; those belong to the coordinator and Bridge stages. In particular, the new dark-accent and light-taskbar modes must not be treated as equivalent legacy Accent-only requests.

## Verification

The bootstrap ordering is covered by unit tests for successful startup, initialization failure, cancellation before startup, and reverse-order cleanup. Existing Theme Auto-Preset and Windows Color Auto Preset controller tests cover playback/theme resolution and settings-driven updates.
