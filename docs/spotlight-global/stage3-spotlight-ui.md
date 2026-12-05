# Spotlight Global — Etapa A3: ampliación visual

## Alcance implementado

- Se conserva Ctrl+P y el diálogo existente.
- Se incorpora el selector de ámbito Biblioteca completa / Playlist actual.
- Biblioteca completa es el ámbito predeterminado cada vez que se abre Spotlight.
- La búsqueda de playlist mantiene el ranking y la reproducción actuales.
- La búsqueda global se conecta a createGlobalSpotlightSearchService de A2.
- Se presentan título, artista, álbum, duración y ubicación; en Yearbook se muestran año y subcarpeta.
- Los metadatos secundarios ayudan a distinguir pistas con el mismo título.
- Se representan los estados de carga, biblioteca deshabilitada o pendiente, vacío, error y búsqueda obsoleta.
- Se solicita el catálogo de directorios compartido de ReFacets cuando Spotlight necesita resolver ubicaciones.
- Se limita a 80 el número de filas renderizadas simultáneamente y se permite avanzar por ventanas y páginas de Media Library.
- Mientras Spotlight está abierto, un listener de teclado en captura recibe Arriba/Abajo independientemente del control hijo que tuviera el foco. El campo de búsqueda permanece como foco DOM del combobox, comunica la opción activa con `aria-activedescendant` y la lista desplaza directamente su propio `scrollTop` para mantener esa opción visible. El estado activo también recibe un indicador visual de foco.
- El desplazamiento de la paginación se conserva a partir de las filas nativas consumidas, independientemente de las filas duplicadas que se descarten al combinar páginas.

## Decisiones de integración

- ReFacets conserva su instancia de useLibraryFacets; no se crea una segunda enumeración del árbol.
- La carga del catálogo puede iniciarse al abrir Spotlight, aunque el panel lateral no esté visible.
- La sincronización de Library Viewer Selection permanece desactivada mientras ReFacets nunca haya sido mostrado. Abrir Spotlight no altera la playlist ni aplica filtros guardados.
- El servicio global obtiene siempre el catálogo y la raíz Yearbook más recientes mediante proveedores, y recalcula las etiquetas de ubicación al presentar cada página.
- En el ámbito global, Enter selecciona el resultado pero no reproduce ni activa una playlist. La activación, navegación programática de ReFacets y localización de la pista corresponden a A4. Esto evita tratar libraryIndex como índice de playlist.
- En Playlist actual, Enter conserva su comportamiento previo: reproduce el índice devuelto por la búsqueda de playlist.

## Archivos

- src/components/SpotlightDialog.jsx
- src/App.jsx
- src/components/Sidebar.jsx
- src/components/refacets/ReFacetsPanel.jsx
- src/hooks/useLibraryFacets.js
- src/features/spotlightGlobal/spotlightPresentation.js
- src/features/spotlightGlobal/spotlightPresentation.test.js
- src/styles/spotlight-global.css
- src/main.jsx

## Fuera de alcance

No se implementa todavía la activación de playlists, selección programática de Years/Subfolders, espera de carga de Library Viewer Selection, relocalización por handle/subsong ni reproducción de resultados globales. Esas operaciones permanecen en A4.

No se modifica la geometría base del diálogo ni la hoja de estilos principal; los estilos nuevos están aislados en spotlight-global.css.


## Cambio de ámbito con teclado

- ArrowLeft cambia de Playlist actual a Biblioteca completa.
- ArrowRight cambia de Biblioteca completa a Playlist actual.
- Cuando el campo de búsqueda tiene el foco, Left/Right cambia de ámbito únicamente si el cursor está al inicio/final del texto respectivamente; dentro del texto, las teclas siguen moviendo el cursor normalmente.
- Al cambiar de ámbito se conserva la consulta, se reinicia la selección visual al primer resultado y se devuelve el foco al campo de búsqueda.
