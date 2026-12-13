# CrayonShell — Filtro de subsongs
## Diseño funcional y técnico

**Estado:** D0 y D1 completadas; integración D2 incorporada. La validación completa de la suite y en foobar2000/WebView2 sigue pendiente.  
**Tipo de cambio:** D0 diseño, D1 ajustes/predicado y D2 filtrado en la sincronización de ReFacets.  
**Alcance inicial recomendado:** filtrar subsongs al generar la playlist `Library Viewer Selection` desde ReFacets.  
**Repositorio:** `mhz698a/fb2k-CrayonShell`.

---

## 1. Problema

Al seleccionar o volver a cargar una subcarpeta desde ReFacets, foobar2000 vuelve a entregar las entradas de Media Library asociadas a esa carpeta. Entre ellas aparecen subsongs y capítulos. La acción contextual **Tagging → Reload info from file(s)** actualiza la información del archivo, pero no establece una regla persistente de exclusión. Por eso las entradas vuelven a aparecer cuando se reconstruye la selección de la subcarpeta.

CrayonShell ya dispone de un punto central donde convierte los resultados de la Media Library en identificadores para la playlist administrada por ReFacets: `syncLibraryViewerSelection()`, en `src/services/libraryFacets.js`.

La solución propuesta es aplicar una política de filtrado en ese límite, antes de deduplicar, ordenar y agregar entradas a la playlist. La misma regla debe ejecutarse cada vez que ReFacets reconstruya la selección, no solamente después de una acción manual de tagging.

## 2. Semántica del SDK y límites de clasificación

El modelo `Track` del SDK expone:

- `subsong`: identificador numérico que el decodificador asigna dentro del archivo. No representa necesariamente una secuencia ni el número de pista del tag TRACK.
- `subsong = 0`: archivo completo o stream remoto.
- `subsong > 0`: identificador no cero de un elemento interno que el filtro propuesto tratará como subsong.
- `handle`: identidad estable del elemento; se construye a partir de `absolutePath` y añade `|subsong:N` cuando `subsong` no es cero.
- `path` y `absolutePath`: identifican la fuente física/remota, sin añadir el sufijo de subsong.

Las respuestas de `library.browseTree()` contienen `files: LibraryTrack[]`, por lo que incluyen el modelo de pista y su `subsong`. El modo de acceso `media-library` usa `library.query()`, que admite `subsong` entre los campos proyectados. CrayonShell ya solicita ese campo mediante `LIBRARY_QUERY_FIELDS`.

**Limitación importante:** el SDK informa el identificador genérico del decodificador, no una clasificación semántica entre «capítulo», «pista CUE» u otro tipo de subsong. Por tanto, no es fiable inferir que un subsong es prescindible por la extensión del archivo o por su nombre.

Esto tiene una consecuencia explícita: una política que excluya todos los valores mayores que cero también excluye las pistas que foobar2000 expone como subsongs de un CUE. El diseño no debe ocultar esa consecuencia ni afirmar que puede distinguir capítulos de pistas CUE sin información adicional.

### Referencias del SDK

La versión fijada en el repositorio es `foo-webview-sdk 2.3.0` (`package/foo-webview-sdk-2.3.0.tgz`). Las páginas oficiales consultadas verifican el contrato de los campos y endpoints usados en esta auditoría:

- [Track — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.Track.html)
- [LibraryTrack — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.LibraryTrack.html)
- [LibraryTrackPartial — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.LibraryTrackPartial.html)
- [LibraryBrowseTreeSuccess — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.LibraryBrowseTreeSuccess.html)
- [LibraryQueryParams — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.LibraryQueryParams.html)
- [LibraryQuerySuccess — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.LibraryQuerySuccess.html)
- [PlaylistAddHandlesParams — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.PlaylistAddHandlesParams.html)
- [Library API — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/api/library.html)
- [Playlist API — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/api/playlist.html)

El proyecto fija `foo-webview-sdk` desde `package/foo-webview-sdk-2.3.0.tgz` en `package.json`. La implementación deberá conservar las APIs y los contratos de esa versión fijada; no deberá depender de capacidades experimentales o de versiones posteriores.

## 3. Decisión recomendada para la primera versión

Crear una preferencia de CrayonShell llamada **Filtro de subsongs**.

| Decisión | Propuesta |
|---|---|
| Estado predeterminado | Desactivado, para conservar el comportamiento actual tras actualizar. |
| Regla cuando está activado | Excluir las entradas cuyo `subsong` sea un número finito mayor que cero. |
| Archivo completo | Conservar `subsong = 0`. |
| Campo ausente o inválido | Conservar la entrada; el filtro debe fallar de forma abierta y no descartar datos que no puede clasificar. |
| Persistencia | Ajustes locales de CrayonShell, conservados después de recargar WebView2. |
| Alcance funcional inicial | Playlists generadas por ReFacets en `Library Viewer Selection`. |
| Modificación de archivos | Ninguna. No escribir tags, CUE, capítulos ni metadatos. |

La regla es deliberadamente simple y verificable:

```text
Filtro desactivado:
    conservar todas las entradas.

Filtro activado:
    conservar subsong = 0.
    excluir subsong cuando sea un número finito > 0.
    conservar campos ausentes, strings, null, NaN, Infinity y valores negativos.
```

No se utilizará el número de pista (`trackNumber`), el tag TRACK, la duración, el título ni la extensión para decidir si se excluye una entrada.

## 4. Interfaz y persistencia

### 4.1 Ubicación

Añadir un bloque **Filtro de subsongs** a **Ajustes → Playlist**, junto a las opciones existentes de presentación de las dos líneas de la playlist.

Control principal:

- Casilla: **Excluir subsongs de las listas generadas por ReFacets**.
- Ayuda visible: «Excluye las entradas con subsong mayor que cero. También puede ocultar pistas de archivos CUE; foobar2000 no clasifica estos elementos separadamente de otros subsongs».

La opción debe estar desactivada inicialmente.

### 4.2 Persistencia

Usar una clave independiente:

```text
crayonshell.playlist.subsong-filter.v1
```

Contrato inicial:

```js
{
    version: 1,
    enabled: false
}
```

El ajuste tendrá un proveedor independiente `playlist.subsong-filter` y se incluirá en exportación/importación mediante el registro de Settings Providers. No se ampliará el contrato existente `playlist.display`: sus campos `firstLine` y `secondLine` seguirán siendo independientes.

La interfaz se añadirá a la sección **Playlist** ya existente de `SettingsCenterDialog.jsx`. Esa sección cargará y guardará el nuevo proveedor mediante `settingsService.getSettings()` / `settingsService.applySettings()`, igual que hace actualmente con `playlist.display`. En la lista de módulos registrados, la tarjeta del proveedor nuevo debe ofrecer una acción que navegue a esa misma sección existente, no crear otra pestaña.

Para propagar el cambio en vivo, `App.jsx` mantendrá el estado efectivo del proveedor y escuchará el evento `settings-applied` filtrando por `playlist.subsong-filter`. El valor se pasará por `Sidebar` y `ReFacetsPanel` hasta `useLibraryFacets`. No se leerá `localStorage` directamente desde varios componentes ni se duplicará la fuente de verdad.

El cambio de preferencia deberá reflejarse sin reiniciar foobar2000 ni recargar toda la aplicación. La próxima sincronización de ReFacets debe usar el estado nuevo.

## 5. Alcance exacto de la aplicación

### 5.1 Incluido en la primera versión

La política se aplica a todas las operaciones que reconstruyen `Library Viewer Selection` desde ReFacets:

- Seleccionar un año.
- Seleccionar una subcarpeta.
- Combinar selecciones de años y subcarpetas.
- Cambiar una selección mediante navegación programática.
- Volver a cargar o actualizar el catálogo.
- Repetir la carga de la misma subcarpeta.
- Usar el modo de acceso inmediato (`library.browseTree`).
- Usar el modo de acceso Media Library (`library.query`).

La configuración se consulta en cada sincronización. No se debe guardar un resultado filtrado como si fuera la fuente de verdad, porque los cambios en la Media Library y en los ajustes deben producir una lista nueva y coherente.

### 5.2 Fuera del alcance inicial

- Playlists creadas o administradas directamente por el usuario y que no sean `Library Viewer Selection`.
- Playlists generadas por otros componentes de foobar2000.
- La base de datos subyacente de Media Library.
- El decodificador y su enumeración de subsongs.
- Los archivos físicos, sus tags, CUE y capítulos.
- El filtrado global de todas las ventanas y componentes nativos de foobar2000.

Este límite evita que una preferencia de CrayonShell cambie silenciosamente el comportamiento de otros componentes o de playlists que el usuario administra por separado.

La búsqueda global de Spotlight tampoco se modifica en esta primera versión. Su filtrado coordinado puede evaluarse después, si se decide que la preferencia debe aplicarse a todas las vistas de biblioteca de CrayonShell y no solamente a las listas creadas por ReFacets.

## 6. Flujo técnico propuesto

```text
ReFacets selecciona años/subcarpetas
                 |
                 v
syncLibraryViewerSelection()
                 |
                 v
Obtener pistas desde browseTree o library.query
                 |
                 v
Aplicar filtro de subsong a cada pista
                 |
                 v
Deduplicar por handle (ruta + subsong)
                 |
                 v
Conservar el ordenamiento actual
                 |
                 v
Construir handles para playlist.addHandles()
                 |
                 v
Actualizar Library Viewer Selection
```

### 6.1 Punto de integración

Mantener un único predicado puro, probado por separado, en el módulo de la función de playlist. La sincronización de `libraryFacets.js` recibirá la preferencia como opción explícita (por ejemplo, `filterSubsongs: boolean`). `useLibraryFacets` la añadirá a las dependencias del efecto que dispara la sincronización.

Aplicar un predicado puro sobre los registros originales inmediatamente después de obtener `directoryFiles` y antes de construir `uniqueTracks`. La condición debe comprobar que `typeof subsong === 'number'`, que `Number.isFinite(subsong)` y que `subsong > 0`; no debe convertir strings numéricos ni inferir valores ausentes.

No duplicar reglas en las ramas de acceso inmediato y Media Library. Ambas deben enviar los resultados al mismo filtro.

### 6.2 Identidad y deduplicación

Conservar el uso actual de `handle` como identidad de pista. No deduplicar solo por `absolutePath`: varios subsongs de un mismo archivo comparten la ruta física y son elementos diferentes antes del filtrado.

El filtro se ejecutará antes de deduplicar, de modo que ninguna entrada excluida llegue a la lista de handles. Después se mantienen el ordenamiento natural, las comprobaciones de generación y el destino actual de playlist.

### 6.3 Concurrencia, selección y reproducción

- Conservar el mecanismo de generación/cola que impide aplicar una consulta obsoleta.
- Volver a usar el valor vigente del proveedor en cada ciclo de sincronización; un cambio de ajuste debe volver a disparar la sincronización de la selección actual.
- Conservar la cola y la generación actual de `useLibraryFacets`; una respuesta anterior no debe prevalecer sobre la selección más reciente.
- No cambiar el contrato de selección múltiple ni los índices reales de playlist.
- Nunca reutilizar el índice de una entrada que fue filtrada.
- Si la pista enfocada o seleccionada ya no existe en la lista generada, reconciliar la selección por identidad; no asignar el índice antiguo a otra canción.
- `syncLibraryViewerSelection()` actualmente vacía y reconstruye `Library Viewer Selection`. El filtro no debe añadir una segunda operación de reproducción ni llamar a `playTrack`, `stop` o `seek`.
- Si la fila actualmente reproducida pertenece a `Library Viewer Selection` y quedaría excluida, la validación host debe comprobar expresamente si la reconstrucción interrumpe o altera la reproducción. Si lo hace, la implementación deberá aplazar esa reconstrucción hasta que la pista deje de ser la activa, en vez de detenerla/reproducirla de nuevo para aplicar el filtro.

### 6.4 Contadores de ReFacets

Los contadores de Years/Subfolders proceden del índice del árbol de Media Library y pueden incluir subsongs. La primera versión no debe recorrer de nuevo toda la biblioteca solo para recalcular esos agregados.

Mantener los contadores actuales como recuentos de la Media Library; no presentarlos como cantidad de filas visibles tras el filtro. El resultado de `syncLibraryViewerSelection()` deberá distinguir `trackCount` (filas agregadas) y `excludedSubsongCount` (filas excluidas). El estado de ReFacets podrá mostrar ambos valores sin volver a recorrer el árbol para recalcular Years/Subfolders.

## 7. Política de excepciones para CUE y otros archivos

No incluir una heurística que trate CUE como si no fueran subsongs. Eso sería contrario al dato real publicado por el SDK.

Para la primera entrega se recomienda mantener únicamente el interruptor global y documentar que, activado, excluye todos los subsongs positivos, incluidos los de CUE.

Como ampliación posterior se podrá diseñar una lista de excepciones por archivo físico. La identidad de la excepción será la ruta normalizada de `absolutePath`, no el título ni el índice de playlist. Una excepción conservaría todos los subsongs de ese archivo mientras el filtro global esté activado.

Esa ampliación debe diseñarse y probarse por separado. No se debe añadir una interfaz de excepciones sin definir primero cómo podrá el usuario añadir y retirar archivos de forma segura, incluso cuando sus subsongs ya no estén visibles en ReFacets.

## 8. Componente nativo propio: alternativa futura, no requisito

Un componente `.fb2k-component` tendría sentido si el objetivo cambia de «filtrar las listas creadas por CrayonShell» a «cambiar globalmente las consultas y vistas de Media Library en foobar2000».

Ese alcance es distinto. Requiere investigación nativa en C++, compatibilidad x86/x64, contratos de SDK, manejo de consultas de otros componentes, diagnóstico y pruebas de estabilidad dentro de foobar2000.

La primera versión no debe interceptar consultas, modificar la base de datos ni introducir hooks. Tampoco debe depender de Duration & Subsong Manager ni de ningún otro componente de terceros.

## 9. Pruebas y criterios de aceptación

### 9.1 Pruebas automatizadas

- Con el filtro desactivado, los resultados y handles deben ser idénticos al comportamiento actual.
- Con el filtro activado, `subsong = 0` permanece y los números finitos positivos se excluyen.
- Valores ausentes, strings, `null`, `NaN`, `Infinity` y valores negativos se conservan; cualquier número finito positivo se excluye.
- El filtrado es idéntico en modo inmediato y en modo Media Library.
- La deduplicación por handle y el ordenamiento actual permanecen correctos.
- Una selección con todos sus elementos filtrados produce una `Library Viewer Selection` vacía y coherente; no se recuperan subsongs como fallback.
- Cambiar el ajuste y volver a sincronizar aplica inmediatamente el nuevo estado.
- Repetir la recarga de una subcarpeta no vuelve a añadir subsongs mientras el filtro permanezca activado.
- Una respuesta obsoleta no puede reemplazar una selección más reciente.
- La implementación no escribe archivos, etiquetas ni estructura de capítulos.

### 9.2 Validación en foobar2000/WebView2

1. Desactivar el filtro y comprobar el comportamiento actual como línea base.
2. Activarlo, seleccionar una subcarpeta que contenga archivos con subsongs y verificar que las filas con `subsong > 0` no se añaden.
3. Volver a cargar esa misma subcarpeta varias veces y confirmar que las entradas siguen excluidas.
4. Cambiar de año, de subcarpeta y volver a la anterior.
5. Repetir las pruebas en ambos modos de acceso disponibles en ReFacets.
6. Desactivarlo y comprobar que los subsongs vuelven a aparecer en la siguiente sincronización.
7. Comprobar explícitamente un archivo CUE, dejando constancia de que sus pistas se excluyen con la regla global.
8. Confirmar que una playlist ajena a ReFacets no cambia.
9. Verificar selección y foco cuando una entrada previamente seleccionada es excluida.
10. Repetir la prueba mientras se reproduce una pista que sería excluida desde `Library Viewer Selection`; comprobar continuidad de reproducción. Si el host interrumpe la reproducción al vaciar esa playlist, definir el aplazamiento seguro de la sincronización antes de habilitar la función.

No declarar la función estable basándose únicamente en pruebas unitarias. La recarga repetida en el host instalado es el criterio principal para el problema original.

## 10. Auditoría D0 — hallazgos del código actual

La inspección de `main` confirma estos puntos de integración:

| Archivo | Hallazgo verificado |
|---|---|
| `src/services/libraryFacets.js` | `readDirectoryTracks()` llama a `library.browseTree({ includeFiles: true, recursiveFiles: false })`; `readMediaLibraryTracks()` llama a `library.query()` y ya solicita `handle`, `path`, `absolutePath` y `subsong`. |
| `src/services/libraryFacets.js` | `syncLibraryViewerSelection()` reúne ambas fuentes en `directoryFiles`, deduplica por `handle` y agrega los identificadores a `Library Viewer Selection`. Es el único punto común apropiado para aplicar el filtro. |
| `src/hooks/useLibraryFacets.js` | La sincronización está serializada mediante `playlistSyncRef.queue`, protegida por `generation` y `shouldApply()`. El ajuste nuevo debe formar parte de las dependencias del ciclo. |
| `src/features/refacets/refacetsSettings.js` | Las preferencias actuales de ReFacets se normalizan y persisten por un módulo independiente. El filtro no debe alterar `playlistAccessMode` ni la selección de Years/Subfolders. |
| `src/features/settings/providers/coreSettingsProviders.js` | `playlist.display` es el proveedor actual de las dos líneas de playlist. La decisión D0 es registrar `playlist.subsong-filter` por separado, conservando compatibilidad de backups y el esquema de presentación. |
| `src/components/settings/SettingsCenterDialog.jsx` | Ya existe una sección `playlist` donde se pueden alojar ambos controles sin crear una sección de navegación duplicada. |
| `src/features/settings/settingsService.js` y `src/App.jsx` | SettingsService publica `settings-applied` con `providerIds`; App ya consume ese evento para actualizar `playlist.display`. Se reutilizará el mismo patrón para el filtro y se propagará el estado a ReFacets. |

### Contrato D0 cerrado

- La fuente de verdad de los subsongs es el campo numérico `subsong` que entrega el SDK; el valor identifica una entrada del decodificador y no equivale a TRACKNUMBER.
- `library.browseTree().files` devuelve filas `LibraryTrack[]`; `library.query()` devuelve filas parciales y permite solicitar `subsong` en `fields`.
- `playlist.addHandles()` acepta entradas como `{ path, subsong }`; después de filtrar, CrayonShell no debe crear esos handles para los elementos excluidos.
- El filtro inicial afecta únicamente a la playlist que construye ReFacets. No altera el contenido de la Media Library ni otras playlists.
- La semántica no distingue pistas CUE, capítulos Matroska u otros subsongs; no se añadirán heurísticas por extensión.
- La función se activa explícitamente y queda apagada por defecto.
- El componente nativo propio permanece fuera del alcance de D1–D4.

### Checklist de D0

- [x] Revisar los tipos y las respuestas del SDK para `Track`, `LibraryTrack`, `library.browseTree`, `library.query` y `playlist.addHandles`.
- [x] Identificar las dos vías actuales de carga de filas de ReFacets.
- [x] Identificar el punto único anterior a la deduplicación y la escritura de la playlist.
- [x] Revisar cola, generación y protección contra solicitudes obsoletas.
- [x] Definir proveedor, persistencia, pantalla de ajustes y propagación en vivo del estado.
- [x] Documentar la limitación CUE/capítulos y separar el eventual componente nativo.
- [x] Definir pruebas automáticas y validación host, incluida la continuidad de reproducción.
- [x] Mantener esta etapa limitada a documentación; no cambiar `src/`, `tests/` ni el Bridge.

## 11. Etapa D1 — ajustes, persistencia y predicado puro

D1 implementa el contrato de ajustes y deja preparado el predicado aislado que D2 conectará con la sincronización real de ReFacets.

### Cambios incorporados

| Archivo | Responsabilidad |
|---|---|
| `src/features/playlist/playlistSubsongFilterSettings.js` | Clave de almacenamiento, valor predeterminado apagado, normalización, lectura tolerante a datos corruptos y escritura persistente. |
| `src/features/playlist/subsongFilter.js` | Predicado puro `shouldExcludeTrackForSubsongFilter(track, enabled)`. Solo excluye si el filtro está explícitamente habilitado y `subsong` es un número finito mayor que cero. |
| `src/features/settings/providers/coreSettingsProviders.js` | Proveedor independiente `playlist.subsong-filter`, separado de `playlist.display`. |
| `src/components/settings/SettingsCenterDialog.jsx` | Control dentro de la sección existente **Ajustes → Playlist**, con guardar y restaurar valor predeterminado. La interfaz advierte sobre el efecto posible en pistas CUE y señala que el filtrado efectivo llegará en D2. |
| `src/styles/playlist-display-settings.css` | Presentación del bloque nuevo dentro de los ajustes de Playlist. |
| `src/features/playlist/playlistSubsongFilterSettings.test.js` | Pruebas de default, normalización, JSON corrupto y round-trip de persistencia. |
| `src/features/playlist/subsongFilter.test.js` | Pruebas de estado desactivado, subsong cero/positivo, tipos desconocidos y entradas inválidas. |
| `src/features/settings/providers/coreSettingsProviders.playlistSubsongFilter.test.js` | Pruebas del proveedor y su persistencia. |
| `src/features/settings/settingsBackupService.test.js` | Actualiza el inventario de proveedores y prueba que el ajuste aparece en exportaciones de respaldo. |
| `src/features/settings/settingsImportService.test.js` | Comprueba la vista previa y la restauración del valor guardado desde un respaldo. |

La preferencia usa la clave `crayonshell.playlist.subsong-filter.v1` y el esquema `{ version: 1, enabled: false }`. Se incluye automáticamente en los respaldos porque está registrada como proveedor del sistema.

El predicado tiene valor predeterminado `enabled = false`: si D2 no le entrega explícitamente un estado habilitado, no excluye filas. Cuando está habilitado, no convierte strings numéricos ni infiere subsongs a partir de rutas, extensiones o tags. Los valores ausentes, no numéricos, no finitos y negativos se conservan.

**Cierre de D1:** el proveedor, la interfaz y el predicado quedaron listos, pero todavía no se aplicaba el filtro a las filas que leía ReFacets. Esa integración se incorporó en D2.

### Checklist de D1

- [x] Crear el esquema versionado y el default desactivado.
- [x] Implementar lectura/escritura y normalización segura.
- [x] Registrar el proveedor independiente `playlist.subsong-filter`.
- [x] Añadir el control a la sección existente Ajustes → Playlist.
- [x] Mantener independiente el proveedor `playlist.display`.
- [x] Crear el predicado puro con opt-in explícito y exclusión solo de números finitos positivos.
- [x] Añadir pruebas de settings, predicado y proveedor.
- [x] Incluir el nuevo proveedor en exportación e importación de respaldos, con prueba de round-trip.
- [x] Ejecutar las 8 pruebas focalizadas de settings y predicado en Node; 8 aprobadas, 0 fallidas.
- [ ] Ejecutar la suite completa y build de producción en el entorno local que contiene el paquete SDK 2.3.0. La dependencia file:package/foo-webview-sdk-2.3.0.tgz es intencional; no se probará su descarga desde npm ni se tratará como defecto.
- [ ] Validar visualmente el control de ajustes dentro de foobar2000/WebView2.

## 12. Etapa D2 — integración en la sincronización de ReFacets

D2 conecta la preferencia guardada con la reconstrucción de `Library Viewer Selection`, sin modificar la lectura de la Media Library ni otras playlists.

### Cambios incorporados

| Archivo | Responsabilidad |
|---|---|
| `src/App.jsx` | Lee `playlist.subsong-filter` mediante SettingsService y escucha `settings-applied` para actualizar el estado efectivo. |
| `src/components/Sidebar.jsx` | Propaga el booleano de configuración hasta el panel ReFacets. |
| `src/components/refacets/ReFacetsPanel.jsx` | Entrega la preferencia a `useLibraryFacets`. |
| `src/hooks/useLibraryFacets.js` | Incluye el estado del filtro en las dependencias de sincronización y lo pasa como opción explícita; se conserva la cola, la generación y `shouldApply`. |
| `src/services/libraryFacets.js` | Aplica el predicado común sobre las filas originales después de leerlas desde `browseTree` o `library.query` y antes de deduplicar por `handle` o construir los handles de playlist. |
| `src/services/libraryFacets.subsongFilter.test.js` | Prueba ambos modos de acceso, el comportamiento desactivado y la selección vacía cuando se excluyen todas las filas. |

La fuente de verdad sigue siendo el proveedor `playlist.subsong-filter`. El cambio de la preferencia provoca una nueva sincronización de la selección actual sin recargar la aplicación. El filtro solo afecta a las filas que ReFacets va a agregar a `Library Viewer Selection`.

El contador devuelto `excludedSubsongCount` se calcula por identidad de handle y acompaña a `trackCount` en el resultado del servicio. D2 todavía no altera los contadores visuales de Years/Subfolders ni añade un panel de diagnóstico; eso permanece en D3.

Cuando todas las filas quedan excluidas, una playlist existente se limpia y no se añade ningún resultado alternativo. Si todavía no existe la playlist y no hay handles válidos, no se crea una playlist vacía.

### Checklist de D2

- [x] Leer el ajuste persistente desde `settingsService` y reaccionar al evento `settings-applied`.
- [x] Propagar la preferencia por `App → Sidebar → ReFacetsPanel → useLibraryFacets`.
- [x] Incluir el booleano en las dependencias de la sincronización para aplicar cambios en vivo.
- [x] Mantener la cola, el control de generación y la protección contra respuestas obsoletas.
- [x] Aplicar el mismo predicado a `browseTree` y `library.query` en el punto común.
- [x] Filtrar antes de deduplicar y antes de `playlist.addHandles()`.
- [x] Devolver `excludedSubsongCount` y mantener intacto `trackCount` como número de filas agregadas.
- [x] Añadir pruebas de ambos modos, filtro desactivado y todos los resultados excluidos.
- [ ] Ejecutar suite completa y build en el entorno local con el tarball SDK 2.3.0 proporcionado por el proyecto; no ejecutar una prueba de instalación/resolución desde npm.
- [ ] Validar en foobar2000/WebView2 la recarga repetida, los dos modos, activación/desactivación, CUE y continuidad de reproducción.

**Límite de validación:** la integración está implementada en código, pero todavía no se declara estable. Las pruebas automatizadas nuevas están añadidas; no se ha ejecutado la suite del repositorio ni la verificación dentro del host.

## 12. Etapa D3 — contadores, selección/foco y diagnósticos

D3 amplía el resultado de D2 para que ReFacets muestre qué filas quedaron en la playlist y qué elementos se excluyeron, y para que reconstruir la playlist no reasigne la selección o el foco a una canción distinta.

### Cambios incorporados

| Archivo | Responsabilidad |
|---|---|
| `src/services/libraryFacets.js` | Captura la selección y el foco actuales de `Library Viewer Selection`, obtiene la identidad estable de las filas y los restaura contra los nuevos índices después de reconstruir la playlist. |
| `src/hooks/useLibraryFacets.js` | Conserva los contadores de filas agregadas y subsongs excluidos, informa cuántas selecciones pudieron conservarse y registra avisos de reconciliación. |
| `src/components/refacets/ReFacetsPanel.jsx` | Muestra los contadores de filas agregadas y excluidas, además del resultado de selección/foco en el diagnóstico de ReFacets. |
| `src/services/libraryFacets.subsongFilter.test.js` | Añade pruebas de selección por handle, exclusión de filas seleccionadas y eliminación segura del foco cuando la identidad enfocada desaparece. |

### Reconciliación de selección y foco

Antes de limpiar la playlist existente, el servicio consulta `playlist.getSelection`, `playlist.getSelectedTracks` y `playlist.getFocused`. Comprueba la versión de contenido cuando las respuestas la proporcionan y guarda identidades por `handle`, con ruta y subsong como respaldo cuando no hay handle.

Después de reconstruir la playlist, las identidades conservadas se convierten a los índices nuevos y se restauran mediante `playlist.setSelection` y `playlist.setFocused`.

Una selección que ya no exista en la nueva lista se descarta y se contabiliza. Si la fila enfocada fue excluida, el servicio elimina el foco; no reutiliza el índice antiguo aunque ahora corresponda a otra canción. Si no puede obtener una instantánea coherente o restaurar selección/foco, la sincronización de la playlist continúa y el aviso queda registrado en el diagnóstico, en lugar de bloquear la reconstrucción.

### Contadores y diagnóstico

El pie de ReFacets informa las pistas incluidas y, cuando es mayor que cero, los subsongs omitidos. El diálogo **Diagnóstico de ReFacets** separa expresamente las pistas coincidentes del índice de Media Library de las filas efectivas de la playlist. También muestra subsongs excluidos, selecciones conservadas/descartadas y el estado del foco.

Los contadores agregados de Years/Subfolders siguen representando el índice de Media Library; no se recalculan recorriendo la biblioteca.

### Checklist de D3

- [x] Consultar la selección nativa y el foco antes de reconstruir una playlist existente.
- [x] Resolver las identidades seleccionadas/enfocadas por `handle`, no por índices previos.
- [x] Validar la versión de contenido al leer la selección cuando está disponible.
- [x] Restaurar las identidades supervivientes con sus nuevos índices.
- [x] Descartar selecciones excluidas y limpiar el foco cuando su identidad ya no exista.
- [x] No reasignar nunca el índice anterior a una pista diferente.
- [x] Devolver contadores de filas agregadas, subsongs excluidos, selecciones conservadas/descartadas y foco.
- [x] Exponer el resultado en el pie y en Diagnóstico de ReFacets.
- [x] Añadir pruebas de reconciliación de selección y foco por identidad.
- [ ] Ejecutar las pruebas nuevas y el build en el entorno local con la dependencia SDK intencional. La verificación de instalación npm queda fuera del alcance.
- [ ] Validar en foobar2000/WebView2 la selección/foco y la continuidad de reproducción cuando la pista activa vaya a quedar excluida.

**Límite de D3:** no se detiene, reanuda ni busca la reproducción. La continuidad de la pista activa debe verificarse en el host durante D4. D3 no cambia la Media Library, CUE, tags, archivos físicos ni playlists distintas de `Library Viewer Selection`.

## 13. Etapa D4 — protección de reproducción y validación

D4 incorpora una protección antes de modificar Library Viewer Selection: consulta player.getPlayingPlaylist() (campos playlistGuid/playlist) y player.getState() y solo reconstruye la playlist si puede confirmar que no es la playlist que está reproduciendo o pausada.

Si la playlist objetivo es la activa, o el SDK no permite comprobar con seguridad el estado/identidad, la sincronización se aplaza sin ejecutar playlist.clear() ni playlist.addHandles(). La pausa también se protege, porque la pista continúa asociada a la playlist. Al recibir playback:stateChanged con estado stopped, ReFacets vuelve a intentar automáticamente la sincronización pendiente.

La protección se aplica a cualquier reconstrucción de la playlist administrada por ReFacets, no solo cuando el filtro de subsongs está activado. No detiene, cambia ni reinicia la reproducción.

### Cambios incorporados

| Archivo | Responsabilidad |
|---|---|
| src/services/libraryFacets.js | Decide si la playlist objetivo puede reconstruirse según el estado e identidad de la playlist de reproducción. Devuelve una sincronización aplazada sin limpiar la lista si no es seguro. |
| src/hooks/useLibraryFacets.js | Conserva el estado aplazado y reintenta cuando foobar2000 emite playback:stateChanged con stopped. |
| src/services/libraryFacets.subsongFilter.test.js | Añade escenarios de playing/paused, otra playlist en reproducción, estado stopped y comportamiento seguro con estado desconocido. |

### Checklist de D4

- [x] Consultar el estado de reproducción antes de reconstruir una playlist existente.
- [x] Comparar la identidad por GUID y usar el índice solo como respaldo.
- [x] Aplazar la reconstrucción si Library Viewer Selection está reproduciendo o pausada.
- [x] Aplazar también cuando no se pueda verificar de forma segura el estado o la identidad.
- [x] No limpiar ni añadir handles mientras la playlist objetivo está protegida.
- [x] Reintentar automáticamente al recibir el evento de reproducción detenida.
- [x] Añadir pruebas de regresión para los estados de reproducción.
- [ ] Ejecutar las pruebas y el build en el entorno local que contiene el SDK 2.3.0.
- [ ] Validar en foobar2000/WebView2 que la pista activa continúa reproduciéndose y que la lista se reconstruye después de detenerla.
- [ ] Repetir en ambos modos de acceso de ReFacets y con la opción de filtro encendida y apagada.

**Estado de D4:** protección y pruebas de regresión incorporadas; ejecución y validación en el host pendientes.

## 14. Etapas siguientes

| Etapa | Entregable | Estado |
|---|---|---|
| D0 | Auditoría de SDK y flujo actual; contrato técnico | Completada |
| D1 | Ajustes, persistencia, UI y predicado puro | Implementada; validación completa pendiente |
| D2 | Integración en ambos modos de sincronización de ReFacets | Implementada; validación pendiente |
| D3 | Contadores, selección/foco por identidad y diagnósticos | Implementada; validación pendiente |
| D4 | Protección de reproducción y reintento al detener; validación automatizada/host | Implementada; validación pendiente |
| D5 | Excepciones por archivo o componente nativo, solo si hace falta | Fuera de la primera entrega |

## 15. Límites del trabajo en esta PR

Esta PR incorpora D0, D1, D2 y D3. No incluye:

- Cambios en el Bridge o en NumHand.
- Un componente nativo nuevo.
- Alteraciones de CUE, capítulos, tags o archivos de audio.
- Filtrado de playlists distintas a `Library Viewer Selection` administrada por ReFacets.
- Cambios en la base de datos o en los contadores agregados de Media Library.

D2 y D3 no introducen heurísticas por extensión: los subsongs positivos de CUE también se excluyen cuando el filtro está activado. D4 protege la playlist durante la reproducción; la validación completa del comportamiento en el host sigue pendiente.
