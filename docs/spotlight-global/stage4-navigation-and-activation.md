# Spotlight Global — Etapa A4: navegación, selección y reproducción

## Alcance implementado

A4 conecta el resultado de Biblioteca completa con los flujos existentes de ReFacets y playlists, respetando la identidad real de cada pista.

### Resultado Yearbook

Al seleccionar un resultado clasificado como `yearbook`:

1. Se abre la vista Playlist y se muestra el panel ReFacets.
2. Se envía una orden explícita a la instancia existente de ReFacets usando el `directoryId` del descriptor del resultado.
3. ReFacets establece exactamente `yearValue` y `subfolderValue`. No utiliza los toggles `selectYear` / `selectSubfolder`.
4. La orden espera a que `syncLibraryViewerSelection()` termine de actualizar `Library Viewer Selection`.
5. Se obtiene su GUID actual y se activa mediante el flujo ya existente de `usePlaylist.changePlaylist()`.
6. Una vez cargada la playlist, se busca la canción por `handle` y `subsong`; si el handle no coincide, se permite fallback por ruta normalizada y subsong.
7. Solo después de localizar la fila real se obtiene su índice de playlist y se aplica selección, foco y reproducción mediante `playlist.setSelection`, `playlist.setFocusedTrack` y `playlist.playTrack`.

No se utiliza `libraryIndex` como índice de playlist.

### Resultado fuera de Yearbook

Una pista `other` no tiene un año/subcarpeta de ReFacets que seleccionar:

- Se limpian programáticamente los filtros de Years/Subfolders para que la interfaz no siga mostrando una ubicación Yearbook ajena.
- La limpieza invalida sincronizaciones de filtros que sigan pendientes; no regenera `Library Viewer Selection` ni sustituye el contenido de playlists.
- Primero se intenta localizar la pista por identidad en la playlist activa. Si se encuentra, se reutiliza esa fila real.
- Si no existe en la playlist activa, se reutiliza o crea la playlist auxiliar `Spotlight Search`, se limpia y se añade únicamente la pista seleccionada. Luego se activa por GUID y se localiza la fila real para reproducirla.
- La playlist auxiliar es visible en Playlist Manager. No se intenta ocultarla mediante APIs no verificadas.

No se utiliza `playback.playPath`: no se añaden pistas a la playlist personal activa como fallback.

## Protección frente a operaciones obsoletas

- App mantiene una generación de navegación. Un nuevo resultado o el cierre del diálogo invalida una operación anterior.
- La orden programática de ReFacets recibe `shouldApply` y lo propaga a `syncLibraryViewerSelection()`.
- La activación de filas globales permanece bloqueada mientras el catálogo compartido de ReFacets esté cargando o haya fallado. Así no se interpreta temporalmente como externa una pista Yearbook que todavía no pudo clasificarse.
- Las actualizaciones de la playlist auxiliar también usan generación y `shouldApply`.
- La carga/activación de playlists se delega a `usePlaylist`, que conserva su protección de solicitudes y su reconciliación existente.
- La selección/reproducción por identidad se ejecuta en una cola y vuelve a verificar que la playlist activa siga siendo la esperada.

## Navegación por teclado

- ArrowLeft/ArrowRight alterna entre Biblioteca completa y Playlist actual. En el campo de búsqueda solo intercepta ArrowLeft al inicio y ArrowRight al final, para no romper la edición normal del texto.

- Mientras Spotlight está abierto, un listener en captura sobre `window` recibe las teclas incluso si el foco anterior estaba en un botón hijo.
- Arriba/Abajo actualiza el índice activo común para ambos ámbitos. El foco DOM vuelve al combobox; `aria-activedescendant` identifica la opción activa y el contenedor `spotlight-results` desplaza directamente su propio `scrollTop` para mostrarla.
- La opción activa tiene un indicador visual de foco. Enter se procesa únicamente desde el combobox o una opción, y no interfiere con Enter de los botones de ámbito, limpiar búsqueda o paginación.
- El índice activo se limita al rango disponible. Al llegar al final de una página global, se conserva la carga de la página siguiente ya implementada.

## Cierre de Spotlight

El diálogo se cierra al hacer clic fuera de su superficie, además de conservar Escape y el cierre después de una activación correcta. El clic dentro del diálogo no cierra Spotlight.

Al cerrar durante una navegación, App invalida la generación para impedir que una operación aún no aplicada continúe modificando playlists.

## Archivos principales

- `src/features/spotlightGlobal/spotlightNavigationService.js` — resolución de filas por identidad y playlist auxiliar administrada.
- `src/hooks/useLibraryFacets.js` — selección programática exacta, sincronización esperada y limpieza de facetas externas sin resync.
- `src/components/refacets/ReFacetsPanel.jsx` — expone el controlador de navegación de la instancia real de ReFacets.
- `src/components/Sidebar.jsx` — reenvía el controlador a App.
- `src/hooks/usePlaylist.js` — encuentra, selecciona, enfoca y reproduce por `handle` / ruta / `subsong`.
- `src/App.jsx` — coordina generación, ReFacets, activación y rutas Yearbook / otras.
- `src/components/SpotlightDialog.jsx` — invoca A4 desde Enter o clic y cierra con clic exterior.
- `src/features/spotlightGlobal/spotlightNavigationService.test.js` — pruebas de identidad y aislamiento de la playlist auxiliar.

## Validación

El workflow de la PR ejecuta `npm test` y `npm run build`. Las pruebas unitarias cubren la resolución por handle/subsong, el fallback por ruta normalizada, la separación de subsongs, la reutilización/creación de `Spotlight Search` y el descarte de una actualización obsoleta.

La prueba en foobar2000 sigue siendo necesaria para validar el recorrido nativo completo: selección de facetas, actualización de Library Viewer Selection, activación, localización y reproducción de un archivo real.

## Decisiones y límites

- No se toca la restauración de sesión ni se implementa una segunda máquina de activación de playlists.
- Las playlists personales no se limpian ni se rellenan con resultados fuera de su contenido.
- `Spotlight Search` queda como playlist auxiliar visible y persistente por GUID.
- Si la canción deja de estar en la playlist destino tras la actualización, A4 muestra un error y no usa un índice global como sustituto.
- Los cambios visuales se limitan al comportamiento de selección y cierre; no se rediseña la geometría del diálogo ni se reescribe `main.css`.

## Estado de continuidad

- A1 — auditoría de arquitectura: documentada en PR #22.
- A2 — servicio de búsqueda global: implementado.
- A3 — ámbito global y presentación de resultados: implementado.
- A4 — navegación y activación: implementado; pendiente de prueba manual con la Media Library real de foobar2000.
