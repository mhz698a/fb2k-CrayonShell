export function normalizeWindowsColorHex(value) {
    if (typeof value !== 'string') return null;
    const source = value.trim().toLowerCase();
    if (source === 'transparent') return null;

    const hex = source.match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
    if (hex) {
        const digits = hex[1];
        if (digits.length <= 4) {
            return '#' + digits.slice(0, 3).split('').map((part) => part + part).join('');
        }
        return '#' + digits.slice(0, 6);
    }

    const rgb = source.match(/^rgba?\(\s*([^)]*)\)$/i);
    if (rgb) {
        const parts = rgb[1].split(',').map((part) => part.trim());
        if (parts.length < 3 || parts.length > 4) return null;
        const channels = parts.slice(0, 3).map((part) => {
            const percent = part.endsWith('%');
            const raw = Number.parseFloat(percent ? part.slice(0, -1) : part);
            if (!Number.isFinite(raw)) return null;
            const scaled = percent ? raw * 2.55 : raw;
            if (scaled < 0 || scaled > 255) return null;
            return Math.round(scaled);
        });
        if (channels.some((channel) => channel === null)) return null;
        return '#' + channels.map((channel) => channel.toString(16).padStart(2, '0')).join('');
    }

    const hsl = source.match(/^hsla?\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i);
    if (hsl) {
        const hue = ((Number(hsl[1]) % 360) + 360) % 360;
        const saturation = Number(hsl[2]) / 100;
        const lightness = Number(hsl[3]) / 100;
        if (saturation > 1 || lightness > 1) return null;
        const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
        const section = hue / 60;
        const secondary = chroma * (1 - Math.abs((section % 2) - 1));
        let channels;
        if (section < 1) channels = [chroma, secondary, 0];
        else if (section < 2) channels = [secondary, chroma, 0];
        else if (section < 3) channels = [0, chroma, secondary];
        else if (section < 4) channels = [0, secondary, chroma];
        else if (section < 5) channels = [secondary, 0, chroma];
        else channels = [chroma, 0, secondary];
        const match = lightness - chroma / 2;
        return '#' + channels.map((channel) => Math.round((channel + match) * 255)
            .toString(16).padStart(2, '0')).join('');
    }

    return null;
}
