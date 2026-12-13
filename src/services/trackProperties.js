export const TRACK_PROPERTY_FORMATS = {
    title: "$if2(%title%,%filename%)",
    artist: "%artist%",
    album: "%album%",
    albumArtist: "%album artist%",
    date: "%date%",
    genre: "%genre%",
    trackNumber: "%tracknumber%",
    totalTracks: "%totaltracks%",
    discNumber: "%discnumber%",
    totalDiscs: "%totaldiscs%",
    composer: "%composer%",
    label: "%label%",
    codec: "%codec%",
    videoCodec: "%video_codec%",
    container: "%container%",
    bitrate: "%bitrate%",
    sampleRate: "%samplerate%",
    channels: "%channels%",
    bitDepth: "%__bitspersample%",
    extension: "$ext(%path%)",
    subsong: "%subsong%"
};

export const TRACK_PROPERTY_GROUPS = [
    {
        id: 'tags',
        title: 'Etiquetas',
        fields: [
            ['Título', 'title'],
            ['Artista', 'artist'],
            ['Álbum', 'album'],
            ['Artista del álbum', 'albumArtist'],
            ['Fecha', 'date'],
            ['Género', 'genre'],
            ['Número de pista', 'trackNumber'],
            ['Pistas totales', 'totalTracks'],
            ['Número de disco', 'discNumber'],
            ['Discos totales', 'totalDiscs'],
            ['Compositor', 'composer'],
            ['Sello', 'label']
        ]
    },
    {
        id: 'video',
        title: 'Vídeo',
        fields: [
            ['Códec de vídeo', 'videoCodec'],
            ['Contenedor', 'container']
        ]
    },
    {
        id: 'audio',
        title: 'Audio',
        fields: [
            ['Códec', 'codec'],
            ['Bitrate', 'bitrate'],
            ['Frecuencia de muestreo', 'sampleRate'],
            ['Canales', 'channels'],
            ['Bits por muestra', 'bitDepth'],
            ['Subsong', 'subsong']
        ]
    }
];
