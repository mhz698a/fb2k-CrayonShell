# Spotlight Global — Etapa A1: auditoría y arquitectura

**Repositorio:** `mhz698a/fb2k-CrayonShell`  
**Etapa:** A1 — Auditoría y arquitectura de búsqueda global  
**Estado:** Auditoría completada; decisiones de arquitectura documentadas  
**SDK de referencia:** `foo-webview-sdk 2.2.0`  
**Alcance de este cambio:** documentación. No modifica el comportamiento de ejecución de CrayonShell.

---

## 1. Objetivo y límites

Ampliar el Spotlight existente para buscar canciones en toda la Media Library de foobar2000, además de conservar el ámbito de búsqueda de la playlist actual.

Al seleccionar una pista de Yearbook, la etapa A4 deberá establecer programáticamente el año y la subcarpeta correctos en ReFacets, actualizar y activar `Library Viewer Selection`, volver a localizar la pista por su identidad estable y enfocarla/reproducirla. Los resultados fuera de Yearbook deberán disponer de una ruta alternativa de activación.

Esta auditoría fija los contratos y las decisiones para A2, A3 y A4. No implementa el servicio de búsqueda, no cambia el diálogo de Spotlight y no introduce todavía la selección programática de ReFacets.

## 2. Estado existente que debe conservarse

### Spotlight

- `src/components/SpotlightDialog.jsx` presenta el diálogo abierto mediante `Ctrl+P`.
- Actualmente recibe las pistas de la playlist activa desde `usePlaylist()`.
- `src/features/playlistManager/spotlightSearch.js` contiene la normalización de texto y el ranking fuzzy existente.
- Se conservan las teclas Flecha arriba/abajo, Enter y Escape.
- La vista actual limita a 80 los resultados renderizados.

### Playlists y reproducción

- `src/hooks/usePlaylist.js` administra el estado de playlists, sus filas, la selección, el foco y la reproducción.
- La activación existente utiliza el GUID de playlist y `playlist.setActive`, seguida de una carga protegida por identificadores de solicitud.
- La reproducción existente utiliza `playlist.playTrack` con el GUID de playlist y el índice real de la fila.
- La restauración de sesión y la sincronización de foco/selección no deben ser sustituidas por una ruta de reproducción paralela.

### Media Library y ReFacets

- `src/services/libraryFacets.js` construye el árbol de carpetas desde `library.getRoots()` y `library.enumerateTree()`.
- El servicio transforma los nodos en descriptores de directorio con `rootId`, `pathId`, `absolutePath`, `yearValue`, `yearLabel`, `subfolderValue`, `subfolderLabel` y cantidad de pistas.
- `src/hooks/useLibraryFacets.js` mantiene los descriptores y la selección actual de Years/Subfolders.
- `src/components/refacets/ReFacetsPanel.jsx` contiene actualmente la instancia de ese hook.
- La selección de filtros actualiza la playlist `Library Viewer Selection` mediante `syncLibraryViewerSelection()`.
- La sincronización existente ya utiliza una cola, debounce y una generación para impedir que un resultado obsoleto sobrescriba una selección más reciente.

El árbol de directorios no debe duplicarse para Spotlight. A2 deberá hacer que el catálogo de directorios existente pueda compartirse con la búsqueda y con la operación programática de A4. No se debe iniciar un segundo escaneo equivalente de la Media Library solo para clasificar resultados.

## 3. Capacidades verificadas en foo-webview-sdk 2.2.0

Se verificó la versión fijada en `package-lock.json`: `foo-webview-sdk 2.2.0`. Las decisiones siguientes se basan en la documentación y las declaraciones del SDK en el tag `v2.2.0`, no en APIs añadidas en versiones posteriores.

### 3.1 `library.search`: fuente de búsqueda

La operación está disponible y permite consultar la Media Library mediante expresiones de búsqueda de foobar2000.

Parámetros relevantes:

| Parámetro | Uso |
|---|---|
| `query` | Expresión de búsqueda de foobar2000 |
| `offset` | Desplazamiento para paginación |
| `limit` | Cantidad máxima de filas de la página |
| `fields` | Proyección de los campos necesarios |

La respuesta proporciona `tracks`, `total`, `offset`, `limit` y `hasMore`.

Campos relevantes de una pista:

- `handle`: identidad estable y compartida entre endpoints. Incluye el sufijo de subsong cuando corresponde.
- `path`: ruta tal como la conserva foobar2000.
- `absolutePath`: ruta local nativa sin el sufijo de subsong; para orígenes remotos puede coincidir con `path`.
- `subsong`: identificador de subsong del decodificador; no debe confundirse con el número de pista.
- `title`, `artist`, `album`, `albumArtist`, `date`, `duration`: metadatos de presentación y búsqueda.
- `index`: posición de la fila dentro del conjunto de resultados de la consulta, no dentro de una playlist.

`library.search` devuelve resultados en orden de biblioteca; no incorpora ranking por relevancia fuzzy.

### 3.2 Por qué no usar `library.query` como endpoint principal

`library.query` acepta una expresión y un patrón `sort`, pero no ofrece `offset` para paginar los resultados. `library.search` sí ofrece `offset`, `limit` y `hasMore`.

Por tanto:

- `library.search` será la fuente principal de resultados globales.
- `library.query` queda disponible para operaciones específicas que necesiten su capacidad de ordenación, pero no será el backend de paginación de Spotlight.

### 3.3 Árbol de carpetas

Las APIs `library.getRoots()` y `library.enumerateTree()` existen en 2.2.0 y son las que ya utiliza CrayonShell para ReFacets.

`getRoots()` incluye únicamente pistas que el índice puede asociar a una ruta local estable. Rutas remotas y esquemas no locales como `file-relative://`, `unpack://` o `archive://` pueden quedar fuera del árbol, aunque una pista pueda estar disponible en resultados de búsqueda de la biblioteca.

Consecuencia: la disponibilidad de un resultado en Spotlight no garantiza que tenga un directorio que pueda seleccionarse en ReFacets.

### 3.4 Eventos de cambios de biblioteca

El SDK 2.2.0 documenta estos eventos:

- `library:itemsAdded`
- `library:itemsRemoved`
- `library:itemsModified`
- `library:initialized`

La búsqueda global deberá invalidar sus resultados en caché al recibir cualquiera de estos eventos. `itemsModified` es relevante porque un cambio de etiquetas puede modificar los resultados de búsqueda aunque la ruta física permanezca igual.

### 3.5 Estado de la Media Library

Una respuesta vacía de búsqueda puede significar que no hay coincidencias o que la Media Library está deshabilitada/no inicializada. El servicio de A2 deberá consultar `library.getStatus()` para distinguir esos estados y mostrar mensajes correctos.

### 3.6 Cancelación y concurrencia

En la versión 2.2.0, `library.search` no declara un `AbortSignal` en su firma.

Por tanto, el cliente puede cancelar el debounce antes de enviar una consulta, pero no debe afirmar que una petición nativa ya enviada fue cancelada. Para proteger la interfaz se utilizará un identificador/generación de solicitud: una respuesta solo podrá actualizar el estado si todavía corresponde a la consulta vigente.

## 4. Contrato de consulta global

La consulta será construida por CrayonShell a partir del texto de búsqueda. No se enviará directamente el texto libre del usuario como una expresión ejecutable de foobar2000.

La sintaxis de consulta de foobar2000 admite `* HAS <string>` como búsqueda general sobre metadatos y ruta, y permite combinar expresiones con `AND`. La compilación deberá:

1. Normalizar el texto con Unicode NFD y retirar marcas diacríticas para el análisis local.
2. Separar el texto en términos no vacíos.
3. Excluir o neutralizar caracteres de control y delimitadores que puedan alterar la sintaxis de consulta.
4. Construir una cláusula `* HAS` por término usando valores entrecomillados de forma segura.
5. Combinar los términos mediante `AND`, para solicitar pistas que contengan todos los términos.
6. Manejar consultas vacías o sin términos válidos sin invocar una búsqueda global accidental.

La validación de caracteres y el tratamiento de comillas deberán formar parte de las pruebas del compilador de A2. No se debe concatenar texto arbitrario sin normalizar a una expresión de consulta.

La consulta nativa reduce el conjunto candidato. El algoritmo fuzzy existente de `spotlightSearch.js` ordenará localmente los resultados devueltos; no reemplazará la consulta nativa ni se duplicará en otro módulo.

## 5. Modelo normalizado de resultado

A2 deberá exponer un resultado independiente de cualquier índice de playlist. Contrato propuesto:

```js
{
    handle: string,
    path: string,
    absolutePath: string,
    subsong: number,
    title: string,
    artist: string,
    album: string,
    albumArtist: string,
    date: string,
    duration: number,
    libraryIndex: number,
    location: {
        kind: 'yearbook' | 'other',
        directoryId: string | null,
        rootId: string | null,
        pathId: string | null,
        directoryPath: string | null,
        yearValue: string | null,
        yearLabel: string | null,
        subfolderValue: string | null,
        subfolderLabel: string | null
    }
}
```

Reglas:

- `handle` es la identidad primaria para comparar la misma pista en resultados de biblioteca y filas de playlist.
- `path` y `absolutePath` sirven para resolver compatibilidad, mostrar ubicación y hacer fallback cuando no exista un handle utilizable.
- `subsong` debe conservarse; dos subsongs del mismo archivo no son necesariamente la misma pista.
- `libraryIndex` solo identifica posición en la respuesta de búsqueda. Nunca se pasará a `playlist.playTrack`.
- `date` representa el tag DATE de la canción. No es el año de la carpeta Yearbook.

## 6. Clasificación exacta de Yearbook

No se debe deducir que una pista pertenece a Yearbook únicamente porque tenga una carpeta cuyo nombre parezca un año.

Un resultado se clasificará como `yearbook` solamente cuando se cumplan ambas condiciones:

1. La ruta local del resultado se normaliza y su directorio padre coincide exactamente con un descriptor del catálogo de directorios que comparte ReFacets.
2. El directorio está dentro de la raíz configurada en `externalTools.internalBasePath`, comprobada con una comparación de ruta con límite de segmento. Una carpeta como `E:\\_InternalBackup` no puede considerarse descendiente de `E:\\_Internal`.

Cuando se cumplan ambas condiciones, se reutilizarán los valores ya calculados por el descriptor del directorio: `yearValue`, `yearLabel`, `subfolderValue`, `subfolderLabel`, `rootId`, `pathId` e identidad del directorio.

En cualquier otro caso el resultado será `other` y sus campos de año/subcarpeta de Yearbook quedarán en `null`. No se inventarán filtros ni se interpretará el tag `date` como ubicación Yearbook.

Las rutas remotas, no locales, sin correspondencia en el catálogo o fuera de `internalBasePath` se clasificarán como `other`.

## 7. Paginación, ranking y rendimiento

Parámetros iniciales propuestos para A2:

| Elemento | Decisión inicial |
|---|---|
| Página nativa | 100 resultados por solicitud |
| Elementos visibles inicialmente | Mantener el límite actual de 80 en Spotlight |
| Paginación | Utilizar `offset`, `limit` y `hasMore`; cargar páginas adicionales cuando la interfaz las solicite |
| Debounce | Aproximadamente 200 ms antes de iniciar la consulta |
| Ranking | Reutilizar el algoritmo fuzzy existente y extender sus campos |
| Caché | En memoria, acotada por número de consultas y resultados |
| Invalidación | Todos los eventos de biblioteca indicados en 3.4 |
| Solicitudes obsoletas | Descartar por generación; no asumir cancelación nativa |

La API entrega resultados en orden de biblioteca, no por relevancia. El ranking fuzzy solo puede garantizar orden relativo sobre los candidatos ya descargados. No se debe presentar el primer bloque paginado como si fuera el ranking definitivo de toda la biblioteca cuando todavía existan páginas sin consultar.

La caché inicial propuesta tendrá una capacidad limitada (referencia: hasta 12 consultas recientes y hasta 200 resultados retenidos por consulta). El tamaño final y la política LRU se concretarán en A2, junto con el tratamiento de páginas ya cargadas y la invalidación.

## 8. Contrato de navegación previsto para A4

### 8.1 Resultado Yearbook

Al seleccionar un resultado `yearbook`:

1. Enviar una orden explícita de selección programática hacia ReFacets.
2. Establecer, no alternar, los valores de año y subcarpeta. La operación programática debe ser diferente de `selectYear` y `selectSubfolder`, que son toggles de interacción del usuario.
3. Reutilizar `syncLibraryViewerSelection()` y el mecanismo actual de actualización de `Library Viewer Selection`.
4. Esperar la confirmación de que la lista de destino terminó de cargarse.
5. Activar la playlist mediante su GUID.
6. Leer sus filas y buscar la canción por `handle`; si fuera necesario, comprobar ruta y subsong.
7. Obtener el índice real en esa playlist y recién entonces seleccionar/enfocar/reproducir mediante la lógica de `usePlaylist()`.
8. Abrir la vista de playlist y mostrar el panel ReFacets con los filtros correspondientes.

Todo el flujo debe compartir un identificador/generación para impedir que una selección anterior complete la activación después de una selección posterior. La carga de una playlist no se considera terminada solo porque se haya iniciado la operación de sincronización.

### 8.2 Pista ya presente en una playlist

Antes de reconstruir una playlist, comprobar si la pista ya está presente por su handle estable. Si el contexto ya corresponde a la playlist adecuada, no debe reconstruirse sin necesidad. En todos los casos, el índice debe obtenerse de la playlist real después de comprobar su contenido.

### 8.3 Resultado fuera de Yearbook

No existe un año/subcarpeta Yearbook que deba seleccionarse para una pista `other`. A4 no debe inventar esos valores ni dejar filtros de ReFacets apuntando a una ubicación que no corresponde.

Ruta alternativa propuesta:

- Si la pista ya está presente en la playlist activa, usar su handle para encontrar la fila real y reutilizar el flujo existente de selección/reproducción.
- Si no está presente, utilizar una playlist auxiliar administrada por Spotlight (nombre de trabajo: `Spotlight Search`), reutilizable por GUID. Se rellenará únicamente con la pista seleccionada mediante `playlist.clear` y `playlist.addHandles`, se activará y se localizará la fila por handle.
- La playlist auxiliar no debe añadir la canción a una playlist personal activa ni modificar su contenido.
- Su presencia en Playlist Manager será visible y explícita; no se asumirá que el SDK ofrece una función para ocultarla.

No se recomienda utilizar `playback.playPath` como fallback predeterminado: esa operación añade la ruta a la playlist activa y puede modificar una playlist personal que el usuario no pretendía alterar. La playlist auxiliar es la alternativa más controlada con las APIs verificadas. El nombre, persistencia y presentación de esa lista quedan sujetos a la implementación de A4, pero la regla de no contaminar playlists del usuario es obligatoria.

## 9. Límites y riesgos registrados

- La consulta nativa no acepta `AbortSignal` en SDK 2.2.0.
- La búsqueda global devuelve un índice de resultados de biblioteca, no índice de playlist.
- Los resultados de `library.search` se entregan en orden de biblioteca; el ranking fuzzy local es parcial hasta cargar las páginas necesarias.
- Las rutas que no aparecen en el árbol de directorios no se pueden mapear a Yearbook usando ReFacets.
- El hook de ReFacets está encapsulado dentro del panel. A4 requiere un mecanismo compartido de órdenes/estado, no simulación de clicks.
- Las selecciones actuales de ReFacets son toggles. A4 debe incorporar setters explícitos para establecer valores exactos.
- El evento `library:itemsModified` debe invalidar la caché de búsqueda aunque el árbol de directorios no tenga que reconstruirse.
- La identidad debe conservar subsong para soportar contenedores con varias pistas.
- No se modifica el código de restauración de sesión ni se reconstruyen paneles para mostrar Spotlight.

## 10. Referencias verificadas

- [CrayonShell — repositorio](https://github.com/mhz698a/fb2k-CrayonShell)
- [SDK 2.2.0 — changelog](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/CHANGELOG.md)
- [SDK 2.2.0 — API de Media Library](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/api/library.md)
- [SDK 2.2.0 — namespace library](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/library.ts)
- [SDK 2.2.0 — API de playlists](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/api/playlist.md)
- [SDK 2.2.0 — API de playback](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/api/playback.md)
- [foobar2000 — Query syntax](https://wiki.hydrogenaudio.org/index.php?title=Foobar2000%3AQuery_syntax)

---

## 11. Estado de continuidad

**A1:** auditoría y arquitectura documentadas.  
**A2:** pendiente — servicio de búsqueda global.  
**A3:** pendiente — ampliación visual del Spotlight.  
**A4:** pendiente — selección programática de ReFacets, actualización/activación de playlist, localización por handle y reproducción.

No se han modificado componentes de ejecución ni estilos en A1. La siguiente etapa autorizada por la hoja de ruta es A2.
