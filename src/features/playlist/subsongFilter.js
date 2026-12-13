/**
 * Returns true only for a positively identified numeric subsong when filtering
 * is explicitly enabled. Unknown or malformed metadata is kept rather than
 * excluded based on an inference.
 */
export function shouldExcludeTrackForSubsongFilter(track, enabled = false) {
    if (enabled !== true || !track || typeof track !== 'object') return false;

    const subsong = track.subsong;
    return typeof subsong === 'number'
        && Number.isFinite(subsong)
        && subsong > 0;
}
