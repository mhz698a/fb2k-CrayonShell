const encoder = new TextEncoder();
const decoder = new TextDecoder();

function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) {
            crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
        }
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function joinBytes(parts) {
    const size = parts.reduce((total, part) => total + part.length, 0);
    const result = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
        result.set(part, offset);
        offset += part.length;
    }
    return result;
}

function write16(view, offset, value) {
    view.setUint16(offset, value, true);
}

function write32(view, offset, value) {
    view.setUint32(offset, value >>> 0, true);
}

export function createThemeArchive(theme) {
    const filename = encoder.encode('theme.json');
    const payload = encoder.encode(JSON.stringify({
        format: 'crayonshell-theme',
        formatVersion: 2,
        ...theme
    }, null, 2));
    const checksum = crc32(payload);

    const local = new Uint8Array(30 + filename.length);
    const localView = new DataView(local.buffer);
    write32(localView, 0, 0x04034b50);
    write16(localView, 4, 20);
    write16(localView, 6, 0);
    write16(localView, 8, 0);
    write16(localView, 10, 0);
    write16(localView, 12, 0);
    write32(localView, 14, checksum);
    write32(localView, 18, payload.length);
    write32(localView, 22, payload.length);
    write16(localView, 26, filename.length);
    write16(localView, 28, 0);
    local.set(filename, 30);

    const central = new Uint8Array(46 + filename.length);
    const centralView = new DataView(central.buffer);
    write32(centralView, 0, 0x02014b50);
    write16(centralView, 4, 20);
    write16(centralView, 6, 20);
    write16(centralView, 8, 0);
    write16(centralView, 10, 0);
    write16(centralView, 12, 0);
    write16(centralView, 14, 0);
    write32(centralView, 16, checksum);
    write32(centralView, 20, payload.length);
    write32(centralView, 24, payload.length);
    write16(centralView, 28, filename.length);
    write16(centralView, 30, 0);
    write16(centralView, 32, 0);
    write16(centralView, 34, 0);
    write16(centralView, 36, 0);
    write32(centralView, 38, 0);
    write32(centralView, 42, 0);
    central.set(filename, 46);

    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    write32(endView, 0, 0x06054b50);
    write16(endView, 4, 0);
    write16(endView, 6, 0);
    write16(endView, 8, 1);
    write16(endView, 10, 1);
    write32(endView, 12, central.length);
    write32(endView, 16, local.length + payload.length);
    write16(endView, 20, 0);

    return joinBytes([local, payload, central, end]);
}

export async function readThemeArchive(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 0;

    while (offset + 30 <= bytes.length) {
        const signature = view.getUint32(offset, true);
        if (signature !== 0x04034b50) break;

        const method = view.getUint16(offset + 8, true);
        const compressedSize = view.getUint32(offset + 18, true);
        const filenameLength = view.getUint16(offset + 26, true);
        const extraLength = view.getUint16(offset + 28, true);
        const filenameStart = offset + 30;
        const filename = decoder.decode(bytes.subarray(filenameStart, filenameStart + filenameLength));
        const dataStart = filenameStart + filenameLength + extraLength;
        const dataEnd = dataStart + compressedSize;

        if (dataEnd > bytes.length) throw new Error('El archivo ZIP está truncado.');
        if (filename.toLocaleLowerCase() === 'theme.json') {
            let payload = bytes.slice(dataStart, dataEnd);
            if (method === 8) {
                if (typeof DecompressionStream !== 'function') {
                    throw new Error('Este entorno no permite descomprimir el archivo ZIP.');
                }
                const stream = new Blob([payload]).stream()
                    .pipeThrough(new DecompressionStream('deflate-raw'));
                payload = new Uint8Array(await new Response(stream).arrayBuffer());
            } else if (method !== 0) {
                throw new Error('El archivo ZIP utiliza un método de compresión no compatible.');
            }
            return JSON.parse(decoder.decode(payload));
        }

        offset = dataEnd;
    }

    throw new Error('El archivo ZIP no contiene theme.json en su raíz.');
}
