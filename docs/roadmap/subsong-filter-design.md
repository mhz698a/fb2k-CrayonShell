# CrayonShell — Filtro de subsongs
## Diseño funcional y técnico

**Estado:** propuesta de diseño para revisión.  
**Tipo de cambio:** documentación únicamente; no modifica la aplicación.  
**Alcance inicial recomendado:** filtrar subsongs al generar la playlist `Library Viewer Selection` desde ReFacets.  
**Repositorio:** `mhz698a/fb2k-CrayonShell`.

---

## 1. Problema

Al seleccionar o volver a cargar una subcarpeta desde ReFacets, foobar2000 vuelve a entregar las entradas de Media Library asociadas a esa carpeta. Entre ellas aparecen subsongs y capítulos. La acción contextual **Tagging → Reload info from file(s)** actualiza la información del archivo, pero no establece una regla persistente de exclusión. Por eso las entradas vuelven a aparecer cuando se reconstruye la selección de la subcarpeta.

CrayonShell ya dispone de un punto central donde convierte los resultados de la Media Library en identificadores para la playlist administrada por ReFacets: `syncLibraryViewerSelection()`, en `src/services/libraryFacets.js`.

La solución propuesta es aplicar una política de filtrado en ese límite, antes de deduplicar, ordenar y agregar entradas a la playlist. La misma regla debe ejecutarse cada vez que ReFacets reconstruya la selección, no solamente después de una acción manual de tagging.

## 2. Semántica del SDK y límites de clasificación

El modelo `Track` del SDK expone:

- `subsong`: identificador de subsong asignado por el decodificador. No representa necesariamente un número de pista secuencial.
- `subsong = 0`: archivo completo o stream remoto.
- `subsong != 0`: entrada de subsong dentro del archivo.
- `handle`: identidad estable del elemento; incluye el sufijo `|subsong:N` cuando el subsong no es cero.
- `path` y `absolutePath`: identifican el archivo físico, sin incluir el sufijo de subsong.

Las respuestas de `library.browseTree()` contienen `files: LibraryTrack[]`, por lo que incluyen el modelo de pista y su `subsong`. El modo de acceso `media-library` usa `library.query()`, que admite `subsong` entre los campos proyectados. CrayonShell ya solicita ese campo mediante `LIBRARY_QUERY_FIELDS`.

**Limitación importante:** el SDK informa el identificador genérico del decodificador, no una clasificación semántica entre «capítulo», «pista CUE» u otro tipo de subsong. Por tanto, no es fiable inferir que un subsong es prescindible por la extensión del archivo o por su nombre.

Esto tiene una consecuencia explícita: una política que excluya todos los valores mayores que cero también excluye las pistas que foobar2000 expone como subsongs de un CUE. El diseño no debe ocultar esa consecuencia ni afirmar que puede distinguir capítulos de pistas CUE sin información adicional.

### Referencias del SDK

- [Track — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.Track.html)
- [LibraryBrowseTreeSuccess — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.LibraryBrowseTreeSuccess.html)
- [LibraryQueryParams — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.LibraryQueryParams.html)
- [PlaylistAddHandlesParams — foo-webview-sdk](https://nereafantasia.github.io/foo_ui_webview2/sdk-reference/interfaces/index.PlaylistAddHandlesParams.html)

El proyecto fija `foo-webview-sdk` desde `package/foo-webview-sdk-2.3.0.tgz` en `package.json`. La implementación deberá conservar las APIs y los contratos de esa versión fijada; no deberá depender de capacidades experimentales o de versiones posteriores.

## 3. Decisión recomendada para la primera versión

Crear una preferencia de CrayonShell llamada **Filtro de subsongs**.

| Decisión | Propuesta |
|---|---|
| Estado predeterminado | Desactivado, para conservar el comportamiento actual tras actualizar. |
| Regla cuando está activado | Excluir las entradas cuyo `subsong` sea un entero positivo. |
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
    excluir subsong > 0.
    conservar campos ausentes, no numéricos o inválidos.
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

El ajuste se registrará en el sistema existente de Settings Providers y se incluirá en la exportación/importación de ajustes mediante el mecanismo de proveedores. No se combinará con la plantilla de la primera y segunda línea de la playlist; son responsabilidades distintas.

El cambio de la preferencia deberá reflejarse sin reiniciar foobar2000 ni recargar toda la aplicación. La próxima sincronización de ReFacets debe usar el estado nuevo.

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

Mantener un único predicado puro, probado por separado, en el módulo de la función de playlist. La sincronización de `libraryFacets.js` recibirá la preferencia como opción explícita.

Aplicar el predicado sobre los registros originales inmediatamente después de obtener `directoryFiles` y antes de construir `uniqueTracks`.

No duplicar reglas en las ramas de acceso inmediato y Media Library. Ambas deben enviar los resultados al mismo filtro.

### 6.2 Identidad y deduplicación

Conservar el uso actual de `handle` como identidad de pista. No deduplicar solo por `absolutePath`: varios subsongs de un mismo archivo comparten la ruta física y son elementos diferentes antes del filtrado.

El filtro se ejecutará antes de deduplicar, de modo que ninguna entrada excluida llegue a la lista de handles. Después se mantienen el ordenamiento natural, las comprobaciones de generación y el destino actual de playlist.

### 6.3 Concurrencia, selección y reproducción

- Conservar el mecanismo de generación/cola que impide aplicar una consulta obsoleta.
- Volver a leer el ajuste en cada ciclo de sincronización.
- No cambiar el contrato de selección múltiple ni los índices reales de playlist.
- Nunca reutilizar el índice de una entrada que fue filtrada.
- Si la pista enfocada o seleccionada ya no existe en la lista generada, reconciliar la selección por identidad; no asignar el índice antiguo a otra canción.
- No invocar comandos de reproducción como parte del filtro. Debe conservarse el comportamiento actual de la sincronización de ReFacets y no introducir una parada/reanudación de reproducción nueva.

### 6.4 Contadores de ReFacets

Los contadores de Years/Subfolders proceden del índice del árbol de Media Library y pueden incluir subsongs. La primera versión no debe recorrer de nuevo toda la biblioteca solo para recalcular esos agregados.

Mantener los contadores actuales como recuentos del índice y aclarar su significado en la interfaz. El recuento de elementos efectivamente agregados a `Library Viewer Selection` sí debe representar únicamente las entradas que sobrevivieron al filtro. Cuando sea posible, mostrar también cuántos subsongs fueron excluidos durante esa sincronización.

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
- Con el filtro activado, `subsong = 0` permanece y los enteros positivos se excluyen.
- Valores ausentes, no numéricos, fraccionarios o negativos no se excluyen por inferencia.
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
9. Verificar selección, foco y reproducción cuando una entrada previamente seleccionada es excluida.

No declarar la función estable basándose únicamente en pruebas unitarias. La recarga repetida en el host instalado es el criterio principal para el problema original.

## 10. Etapas de trabajo después de aprobar el diseño

| Etapa | Entregable | Estado |
|---|---|---|
| D0 | Auditoría de SDK y flujo actual; este documento de diseño | En esta PR |
| D1 | Ajustes, persistencia y predicado puro con pruebas | Pendiente |
| D2 | Integración única en la sincronización de ReFacets para ambos modos de acceso | Pendiente |
| D3 | Revisión de contadores, selección/foco y diagnósticos de entradas excluidas | Pendiente |
| D4 | Pruebas automatizadas y validación repetida en foobar2000/WebView2 | Pendiente |
| D5 | Evaluación separada de excepciones por archivo o componente nativo, solo si hace falta | Fuera de la primera entrega |

## 11. Fuera de esta PR

Esta PR contiene exclusivamente el diseño. No se deben incluir:

- Cambios en `src/` o `tests/`.
- Cambios en el Bridge.
- Cambios en NumHand.
- Nuevos componentes nativos.
- Alteraciones de CUE, capítulos, tags o archivos de audio.
- Cambios en el comportamiento general de playlists que no administra ReFacets.

La implementación empezará en una PR posterior, una vez revisado y aprobado este contrato.
