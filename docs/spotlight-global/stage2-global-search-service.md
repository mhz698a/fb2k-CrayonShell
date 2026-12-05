# Spotlight Global — Etapa A2: servicio de búsqueda global

**Repositorio:** `mhz698a/fb2k-CrayonShell`  
**Etapa:** A2 — Servicio de búsqueda global  
**Base técnica:** A1 — Auditoría y arquitectura de búsqueda global (PR #22)  
**SDK:** `foo-webview-sdk 2.2.0`  
**Alcance:** servicio y contratos de datos; no cambia la interfaz del diálogo ni activa carpetas/playlists.

---

## 1. Resultado implementado

Se añadió un servicio de búsqueda global independiente de la playlist activa:

- `src/features/spotlightGlobal/globalSpotlightSearchService.js`
- `src/features/spotlightGlobal/index.js`

El servicio consulta la Media Library nativa, normaliza cada pista, la clasifica con el catálogo de directorios que recibe como dependencia y devuelve resultados fuzzy ordenados, paginados y con identidad estable.

No se conecta todavía a `SpotlightDialog.jsx`. La integración de interfaz pertenece a A3. Tampoco cambia ReFacets ni activa playlists; la conexión programática pertenece a A4.

## 2. Fuente y contrato de consulta

La consulta utiliza `sdk.library.search(query, limit, options)`, API disponible en el SDK fijado por el proyecto.

Cada llamada solicita:
- `offset` y `limit` para paginación.
- `handle`, `path`, `absolutePath`, `subsong`.
- `title`, `artist`, `artists`, `album`, `albumArtist`, `albumArtists`.
- `date` y `duration`.

No se usa `library.query` como endpoint global porque no ofrece `offset`. No se ejecuta `ALL`, no se materializa la Media Library completa y no se recorre el sistema de archivos.

### Construcción de consultas

`parseGlobalSpotlightQuery()` elimina caracteres de control, neutraliza comillas dobles embebidas y separa el texto en términos. Cada término se coloca dentro de un literal entrecomillado:

```text
Nightwish Nemo
    ↓
* HAS "Nightwish" AND * HAS "Nemo"
```

Las comillas introducidas por el usuario no se concatenan dentro de la gramática; se sustituyen por espacios antes de construir las cláusulas. La entrada se limita a 200 caracteres y 12 términos. Los valores fuera de esos límites se rechazan explícitamente, no se truncan silenciosamente.

La consulta nativa solicita candidatos que contengan todos los términos en los metadatos y/o la ruta, conforme a la sintaxis de búsqueda de foobar2000.

## 3. Modelo normalizado

`normalizeGlobalLibraryTrack()` devuelve:

- `handle`: identidad primaria estable, conservando subsong.
- `path` y `absolutePath`.
- `subsong`.
- `title`, `artist`, `artists`.
- `album`, `albumArtist`, `albumArtists`.
- `date` y `year` como metadato de la pista.
- `duration`.
- `libraryIndex`: índice dentro de la página/conjunto nativo, nunca un índice de playlist.

Una fila sin `handle` se rechaza, porque no puede localizarse de forma inequívoca en etapas posteriores. El normalizador no inventa un handle alternativo.

## 4. Clasificación de ubicación

El servicio recibe el catálogo de directorios y la raíz Yearbook mediante estas dependencias de `createGlobalSpotlightSearchService()`:

- `getDirectories()`
- `getInternalBasePath()`

También permite pasarlas por llamada en las opciones `directories` y `internalBasePath`, para facilitar integración y aislamiento en pruebas.

Para clasificar una pista como `yearbook` deben cumplirse ambas condiciones:

1. El directorio padre de su ruta absoluta coincide exactamente con un descriptor del catálogo.
2. Ese directorio está dentro de la raíz configurada, con comparación de límite de segmento.

Se reutilizan las funciones compartidas de `src/services/libraryFacets.js`:
- `normalizeDirectoryPath()`
- `getTrackDirectoryPath()`
- `isPathWithinRoot()`

Una ruta fuera de la raíz, una carpeta hermana de nombre parecido, una ruta sin descriptor o un origen no local se clasifica como `other`. No se usa el tag DATE como sustituto del año de carpeta.

No se ejecuta otro `enumerateTree()`. A4 deberá proporcionar al servicio el catálogo que ya mantiene ReFacets.

## 5. Ranking fuzzy compartido

Se conserva intacta la función pública existente `rankPlaylistItems()`.

Se añadió `rankGlobalSpotlightItems()` en el mismo módulo `spotlightSearch.js`. Ambas utilizan las mismas funciones internas de normalización y fuzzy scoring; no existe una segunda implementación del algoritmo.

Prioridad de campos globales:
1. Título.
2. Artista.
3. Álbum.
4. Artista del álbum.
5. Fecha y año.
6. Año/subcarpeta de Yearbook.
7. Ruta y ruta absoluta.

Los desempates utilizan `libraryIndex` y después `handle` para mantener un orden determinista.

**Límite de relevancia:** la API nativa devuelve cada página en orden de biblioteca, no por relevancia. El ranking de CrayonShell ordena únicamente los candidatos descargados en esa página. Si la coincidencia nativa procede de un campo que no fue proyectado al modelo ligero, el candidato se conserva con puntuación mínima en vez de descartarse. Mientras `hasMore` sea verdadero, el orden no representa necesariamente el ranking definitivo de todos los resultados de la biblioteca. A3 deberá conservar ese indicador y solicitar páginas posteriores según la interacción, sin cargar toda la biblioteca de golpe.

## 6. Debounce, concurrencia y respuestas obsoletas

Valores iniciales implementados:

| Parámetro | Valor |
|---|---:|
| Debounce | 200 ms |
| Tamaño de página predeterminado | 100 |
| Tamaño máximo de página | 100 |
| Consultas recientes en caché | 12 |
| Páginas conservadas por consulta | 2 |
| TTL del estado de Media Library | 5 s |

Una nueva búsqueda incrementa la generación de solicitud y resuelve como obsoleta cualquier debounce anterior que todavía no se haya enviado.

Si una llamada nativa ya se envió, el SDK 2.2.0 no permite pasarle un `AbortSignal`; por ello no se afirma que pueda cancelarse. Al regresar, una respuesta solo se acepta cuando su generación y la revisión de Media Library siguen vigentes. De lo contrario se devuelve `status: 'stale'` con una lista vacía.

`cancel()` limpia el debounce y marca como obsoletas las respuestas nativas que sigan en vuelo; no puede abortar una llamada que ya llegó al host. `dispose()` cancela el debounce, desuscribe los eventos y limpia la caché.

## 7. Caché e invalidación

La caché es exclusivamente en memoria:
- 12 consultas recientes como máximo.
- Hasta 2 páginas por consulta.
- Guarda filas normalizadas de la biblioteca, no una copia de la biblioteca completa.
- La clasificación de ubicación se vuelve a calcular al construir la respuesta. Así, una página en caché puede aprovechar un catálogo de directorios actualizado que entregue ReFacets.

La clave de consulta conserva acentos, minúsculas y espacios normalizados. No se comparte caché entre consultas distintas que el motor nativo pudiera interpretar de forma diferente.

Se invalida toda la caché y se incrementa `libraryRevision` ante:
- `library:initialized`
- `library:itemsAdded`
- `library:itemsRemoved`
- `library:itemsModified`

También se invalida el estado almacenado de `library.getStatus()`.

## 8. API pública

`createGlobalSpotlightSearchService(options)` devuelve:

- `search(query, options?)`: Promise con `status`, `items`, `total`, `offset`, `limit`, `hasMore`, `fromCache` y `libraryRevision`.
- `cancel()`: invalida el debounce y las respuestas todavía en vuelo.
- `invalidateCache()`: invalida el catálogo de páginas y el estado de Media Library.
- `dispose()`: libera suscripciones y caché.
- `getSnapshot()`: métricas ligeras de caché/revisión.

Estados de respuesta:
- `idle`: consulta vacía.
- `waiting`: Media Library todavía no se ha inicializado.
- `disabled`: Media Library deshabilitada.
- `ready`: hay resultados.
- `empty`: consulta correcta sin coincidencias.
- `stale`: respuesta superada por una búsqueda/cambio posterior.

La clase de error de una respuesta nativa fallida conserva `code` y `details` para que A3 pueda mostrar el fallo sin ocultar su causa.

## 9. Archivos modificados

- `src/features/spotlightGlobal/globalSpotlightSearchService.js` — servicio global.
- `src/features/spotlightGlobal/index.js` — exports públicos.
- `src/features/playlistManager/spotlightSearch.js` — ranking global añadido reutilizando fuzzy scoring existente; API de playlist conservada.
- `src/services/libraryFacets.js` — exporta normalización y comparación de rutas compartidas; añade comparación segura de raíz con límite de segmento.
- `src/features/spotlightGlobal/globalSpotlightSearchService.test.js` — contratos de consulta, identidad, clasificación, paginación, caché, invalidación y concurrencia.
- `src/features/playlistManager/spotlightSearch.test.js` — prioridad del ranking global y preservación del ranking de playlist.
- `tests/library-facets.test.js` — límites de rutas y normalización de rutas file URI.

## 10. Pendiente para A3 y A4

A2 no añade selector de ámbito, diseño ni renderizado de resultados en Spotlight. Tampoco mueve la instancia de `useLibraryFacets()`, ni modifica la selección persistida, ni crea/activa playlists.

A3 conectará el diálogo con este servicio y mantendrá el modo de playlist actual. A4 conectará `getDirectories` y `getInternalBasePath` con ReFacets, implementará setters programáticos y activará/localizará las canciones con el handle real.

## 11. Referencias

- [Auditoría A1 — PR #22](https://github.com/mhz698a/fb2k-CrayonShell/pull/22)
- [SDK 2.2.0 — API Media Library](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/api/library.md)
- [SDK 2.2.0 — namespace library](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/library.ts)
- [foobar2000 — Query syntax](https://wiki.hydrogenaudio.org/index.php?title=Foobar2000%3AQuery_syntax)

---

## Estado de continuidad

**A1:** auditoría y arquitectura documentadas en PR #22.  
**A2:** servicio de búsqueda global implementado en esta rama.  
**A3:** pendiente — ampliación visual de Spotlight y selector de ámbito.  
**A4:** pendiente — selección programática de ReFacets, activación de playlist y localización/reproducción.

La siguiente etapa autorizada por la hoja de ruta es A3, después de integrar los cambios de A2.
