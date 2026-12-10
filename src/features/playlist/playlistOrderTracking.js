import { getTrackIdentity } from '../../utils/playlistReconciliation.js';

/**
 * Identity used only for comparing playlist order over time.
 *
 * A file rename changes its path but does not change the track's playlist
 * identity when foobar2000 exposes a handle. Use the handle first so
 * enumeration operations cannot be mistaken for a manual drag-and-drop.
 * Paths remain the fallback for rows without a handle.
 */
export function getPlaylistOrderIdentity(item) {
    const trackIdentity = getTrackIdentity(item);
    const subsong = Number.isInteger(Number(item?.subsong)) ? Number(item.subsong) : 0;
    return JSON.stringify([trackIdentity, subsong]);
}
