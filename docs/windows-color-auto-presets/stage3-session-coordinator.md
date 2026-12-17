# Stage 3 — Windows Appearance session coordinator

## Single session owner

Windows Color Auto Presets resolves exactly one intent from the effective ThemeService snapshot: mode plus manual Accent color. It does not resolve track/folder rules; Theme Auto-Presets remains the only playback-rule authority.

The controller sends the intent through Windows Appearance endpoints only. New dark-accent and light-taskbar rules no longer call the legacy Accent-apply endpoint or Taskbar Tint apply endpoint.

## Serialized transitions

The coordinator serializes requests and ignores stale queued intents. It skips an identical intent already confirmed as applied. Mode/color changes call apply again inside the same Bridge session; they do not call restore between rules. The Bridge therefore keeps the original baseline while updating the session's expected values.

The controller persists an appearance restore marker before its first native request. The marker remains set through every mode/color transition and is cleared only after Bridge confirms full restoration. A separate taskbar marker is retained only for recovery of a legacy Taskbar Tint session, which is restored before the new unified appearance session takes ownership.

## Marker migration

The old pending-restore v1 shape used accent to indicate the legacy Accent session. It is read as appearance and written as version 2 on the next marker update. This preserves existing pending restorations while giving the unified session an accurate ownership name.

If the Bridge is unavailable or the response is lost, the marker remains pending. A subsequent connection retries the desired intent or the full restore rather than assuming the native state was unchanged.

## Confirmation semantics

The controller records the Bridge response, mode, color, baseline/session state, registry readback and notification flags. It does not infer a completed visual repaint from an HTTP response. The Bridge currently reports visual confirmation as not verified; taskbar suppression means the configured Windows preference was read back as disabled, not that a screenshot or pixel-level shell observation was made.

## Stage boundary

This stage establishes one durable native session and serialized frontend coordination. Real-desktop visual verification, full shutdown/recovery behavior and administrator diagnostics remain in later stages.
