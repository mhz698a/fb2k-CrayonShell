# Etapa 4 — Diseño funcional y técnico de la Etapa 5

**Proyecto:** fb2k-CrayonShell  
**Fecha:** 10 de diciembre de 2026  
**Estado:** implementación parcial y temporalmente suspendida por decisión del usuario (12 de diciembre de 2026). La 5.5 está terminada y probada; la 5.6 está cerrada y aceptada; el trabajo de inspección/edición de capítulos de 5.7 y 5.8 permanece integrado en código, pero no debe seguir desarrollándose ni exponerse en la interfaz hasta que el usuario autorice reanudarlo. Los pendientes y las condiciones de reanudación están documentados en la sección [Pausa temporal y plan de reanudación](#pausa-temporal-y-plan-de-reanudación).  
**Rama de trabajo:** `docs/numhand-migration-stage0-roadmap`  
**PR de trabajo:** [#27](https://github.com/mhz698a/fb2k-CrayonShell/pull/27)

## 1. Propósito

La Etapa 4 define qué se implementará en la Etapa 5 y con qué arquitectura. La Etapa 4 es documental: cierra los contratos de selección múltiple, edición masiva, movimiento masivo y edición de capítulos/subsongs. No debe introducir todavía cambios funcionales en la playlist, los archivos ni los metadatos.

La Etapa 5 será la fase de implementación. Reutilizará los motores individuales y transaccionales ya incorporados a CrayonShell siempre que su contrato sea aplicable. No se duplicará la lógica de validación de nombres, tags, fechas, rutas, volumen, reproducción o recuperación.

## 2. Base funcional que ya existe en la rama

La rama de la PR #27 contiene la integración de las etapas anteriores. Esta es la base de la que debe partir la Etapa 5:

| Área | Capacidad disponible en CrayonShell | Reutilización prevista |
|---|---|---|
| Herramientas contextuales | Acciones por canción, subcarpeta y año; Properties; Background Library; acciones de tema, fondo y DSP. | Reutilizar el menú contextual y sus proveedores de acciones. |
| Renombrado individual | Validación de nombres, conservación de extensión, detección de colisiones, sincronización de referencias y restauración de selección/foco. | Reutilizar validadores y reconciliación de playlist. |
| Cut/Paste individual | Marca visual persistente, destino desde Library Viewer Selection y verificación de GUID de volumen antes de mover. | Generalizar el estado de corte y la validación por archivo. |
| Reproducción | Captura de estado y posición, espera de liberación del archivo, reanudación y espera de `canSeek` antes de restaurar la posición. | Ejecutar una sola coordinación de reproducción por lote. |
| Properties | Lectura y edición individual de Title, Artist, Album, Album Artist, Date, Track, Disc, Genre, Composer y Comment. | Reutilizar el modelo de borrador, utilidades de texto y escritor SDK. |
| Artwork | Lectura, importación, exportación, copia y escritura/eliminación de artwork con distinción entre imagen incrustada y externa. | No ampliar inicialmente a edición masiva de artwork. |
| Etiquetas y Newgrounds | Escritura asíncrona confirmada mediante `metadata:writeComplete`; utilidades de texto y consultas Newgrounds. | Reutilizar la escritura de tags; Newgrounds queda fuera del lote inicial. |
| Fechas de Windows | Lectura y restauración verificada de CreationTime, LastAccessTime y LastWriteTime mediante `foo_crayonshell_bridge`. ChangeTime es de solo lectura. | Capturar y restaurar las fechas una vez por archivo físico modificado. |
| Enumeración | Drag and Drop, análisis por carpeta, vista previa, dos fases de renombrado, manifiesto, rollback, recuperación y reconciliación de playlist. | Mantenerlo como motor independiente; no convertir la enumeración en movimiento masivo. |
| Portapapeles | Copia de rutas, nombres y artwork con los formatos correspondientes. | Extender la copia a la selección múltiple manteniendo las convenciones existentes. |

### 2.1 Límites conocidos de la base

- La edición individual de tags no equivale a modificar la estructura de un CUE, CUESHEET o capítulo de vídeo.
- Un subsong es una entrada lógica de reproducción; no necesariamente representa un archivo físico independiente.
- La enumeración de archivos trabaja con archivos físicos de una carpeta. Las entradas CUE/subsong se excluyen de las operaciones de numeración que no puedan preservar sus referencias.
- Las funciones de lectura y escritura de metadata del SDK dependen del formato y del componente de entrada de foobar2000. Poder reproducir un archivo no demuestra que todos sus tags o capítulos sean editables.
- Las operaciones de estructura podrán cambiar la cantidad, el orden o la identidad de los subsongs que foobar2000 devuelve. No se reutilizarán índices de playlist anteriores sin reconciliarlos.

La implementación actual y el estado de validación permanecen documentados en [numhand-migration-stage0.md](./numhand-migration-stage0.md). Las pruebas de CI deberán ejecutarse sobre el commit que implemente cada parte de la Etapa 5. La validación automatizada no reemplaza la prueba dentro del foobar2000/WebView2 instalado.

## 3. Objetivo y alcance de la Etapa 5

La Etapa 5 tendrá siete resultados funcionales:

1. Selección múltiple nativa y contextual en la playlist.
2. Renombrado rápido de la canción enfocada mediante **F2**, reutilizando el flujo individual existente.
3. Renombrado de subcarpetas desde el menú contextual de ReFacets, con renombrado tradicional y opción **Verbose** semántica, basada en el diálogo real de NumHand.
4. Edición masiva de metadatos.
5. Copia y movimiento masivo de archivos seleccionados.
6. Editor de capítulos y estructuras CUE/subsong.
7. Coordinación de operaciones, progreso, resultados por archivo, recuperación y continuidad de reproducción.

La selección múltiple se implementará primero porque es la dependencia de las acciones masivas. F2 se incluirá en esa subetapa como operación de una sola pista; el renombrado de subcarpeta será una operación de directorio independiente.

## 4. Selección múltiple y menú contextual

### 4.1 Comportamiento de selección

La selección de la playlist de foobar2000 será la fuente de verdad. CrayonShell no mantendrá una selección visual paralela que pueda divergir de la selección nativa.

| Interacción | Resultado |
|---|---|
| Clic | Selecciona una sola fila y reemplaza la selección anterior. |
| Ctrl + clic | Alterna la fila bajo el puntero sin borrar las otras seleccionadas. |
| Shift + clic | Selecciona el intervalo entre el ancla de selección y la fila actual. |
| Clic derecho sobre una fila seleccionada | Abre el menú múltiple y conserva toda la selección. |
| Clic derecho sobre una fila no seleccionada | Selecciona esa fila y abre su menú contextual. |

El ancla de Shift se identificará mediante handle/subsong estable, con índice como dato auxiliar. Si la playlist cambia de versión, se resolverá nuevamente la posición del ancla. No se aplicará un intervalo sobre índices obsoletos.

La selección se sincronizará mediante `playlist.getSelection`, `playlist.getSelectedTracks`, `playlist.setSelection` y el evento `playlist:selectionChanged`. Las modificaciones usarán `contentVersion` cuando la API admita control de concurrencia.

### 4.2 Acciones del menú múltiple

- **Copy Paths:** copia la ruta de cada fila seleccionada, en orden de playlist. Conserva las filas repetidas.
- **Copy Filenames:** usa la convención existente de CrayonShell: nombre base sin extensión, una línea por fila, en orden de playlist y conservando repeticiones.
- **Copy Filenames with Enumeration:** genera una secuencia textual desde 1 en el orden actual de la selección. El prefijo se calcula con uno, dos o tres dígitos según la cantidad; elimina del texto de salida un prefijo de enumeración reconocido para no duplicarlo. No renombra ningún archivo ni altera la enumeración real de su carpeta. Se mantiene el límite de 999 elementos de la convención inicial.
- **Cut Selection:** guarda la selección como un lote de operaciones pendientes, identifica físicamente cada archivo y aplica la misma marca visual de Cut que ya existe en la operación individual.

Las acciones de copia no cambian la playlist. El texto se genera a partir de una instantánea de selección para evitar mezclar filas si la playlist cambia durante la operación.

### 4.3 Atajo F2 para renombrar la canción enfocada

F2 abrirá el diálogo de renombrado del elemento enfocado en la playlist. No será una operación masiva: aunque existan varias filas seleccionadas, F2 actuará únicamente sobre la fila enfocada y no renombrará automáticamente toda la selección. Si no hay una fila local válida enfocada, el atajo no hará nada y no abrirá un diálogo ambiguo.

**Reutilización:** se conservarán `RenameFileDialog`, `buildRenameTarget`, `getNativeFileNameParts` y `handleRenameFileSubmit`. No se creará un segundo motor de renombrado. El flujo actual ya valida el nombre destino, conserva la extensión, comprueba colisiones, usa `sdk.file.rename`, sincroniza la playlist y restaura selección, foco y reproducción.

**Reglas del atajo:**

- Capturar F2 solo cuando la ventana de CrayonShell esté activa y la playlist sea el contexto operativo.
- Integrarlo con el controlador de atajos existente. La lista reservada deberá mantener conjuntamente `Ctrl+P` y `F2`; no se llamará a `keyboard.setReservedKeys` desde controladores independientes que puedan borrar las reservas de los demás.
- No registrar F2 como hotkey global del sistema. Debe funcionar solo cuando CrayonShell tenga el foco.
- Ignorar el evento si ya fue cancelado, si se mantiene Alt/Ctrl/Shift/Meta, si es una repetición de tecla, si hay un diálogo modal abierto o si el foco está en un `input`, `textarea`, `select` o elemento editable.
- No ejecutar F2 durante una operación de renombrado, movimiento o recuperación.

**Identidad física y subsongs:** F2 renombra el archivo físico al que pertenece la fila. Si varias filas de playlist representan subsongs del mismo archivo, se renombra el contenedor una sola vez y se actualizan/reconcilian todas las referencias de playlist que apuntan a esa ruta física. No se intentará renombrar un subsong como si fuera un archivo independiente. Para CUE externos con referencias múltiples o ambiguas se aplican las restricciones del apartado de movimiento: el flujo debe preservar las referencias CUE o bloquear el renombrado.

**Resultado:** después del renombrado se vuelve a resolver la pista por identidad estable y ruta nueva, se restaura la selección/foco de la fila correcta y, si estaba reproduciéndose, se recuperan estado y posición después de confirmar que el destino está cargado y permite seek.

### 4.4 Renombrar Subcarpeta desde ReFacets

El menú contextual de la columna **Subfolders** añadirá **Renombrar Subcarpeta**. La acción no aparecerá en la columna Years y no debe confundirse con renombrar una canción ni con mover una carpeta a otra ubicación.

**Resolución de la carpeta física:** ReFacets agrega subcarpetas por su nombre visible, por lo que una misma etiqueta puede existir bajo varios años. El valor textual de la faceta no es una identidad de directorio. Antes de habilitar la escritura se deben resolver candidatos concretos usando `absolutePath`, `rootId` y `pathId`. Si existen varios directorios con el mismo nombre, el diálogo debe permitir escoger una única ruta física, mostrando año y ruta completa; nunca se renombrarán todas las carpetas coincidentes por inferencia.

**API y límites del renombrado:** el SDK 2.2.0 expone `file.rename(path, newName)` para renombrar un archivo o directorio dentro de su directorio padre. `newName` es solo el nombre, no una ruta, y no admite separadores `/` ni `\\`. El diseño usará `file.getInfo` para comprobar el origen y el destino, y `file.list(path, { recursive: true })` para inventariar los descendientes que se verán afectados. No se usará `file.move` para cambiar el nombre de esta subcarpeta ni se moverá a otro padre.

**Diálogo Tradicional y opción Verbose:**

- **Tradicional (predeterminado):** mantiene el renombrado de texto libre. Presenta el nombre actual, permite editar el nombre de la carpeta y muestra la ruta destino. No necesita un catálogo de nombres descriptivos.
- **Verbose (opcional):** reproduce el comportamiento semántico del diálogo de NumHand. No es una vista de diagnóstico ni un nivel de logging: ayuda a elegir un identificador corto de carpeta mediante su nombre descriptivo y permite completar el nombre con un sufijo libre. El usuario puede seguir usando el método Tradicional; Verbose no lo reemplaza.

**Referencia verificada en NumHand:** el diálogo está implementado en `pyutils/verbose_folders.py` como `VerboseRenameDialog`, y se invoca desde `SubFolderController.rename_selected_subfolder` en `sub_controller.py`. Su funcionamiento real es:

1. `verbose_architecture.json` y `verbose_business.json` contienen pares entre identificadores físicos abreviados y etiquetas descriptivas. Por ejemplo, en el mapa de arquitectura, el identificador `s.r` se presenta como `superdomainbase.registry`; en el mapa business, el mismo identificador se presenta como `library.registry`.
2. El selector muestra la etiqueta descriptiva, pero guarda como dato interno el identificador abreviado. **La etiqueta descriptiva nunca se escribe en el nombre físico de la carpeta.**
3. Un campo de texto separado recibe el sufijo/nombre final opcional. La combinación produce `<prefijo-numérico><identificador-real>[.<sufijo>]`.
4. Al abrirse para renombrar, el diálogo analiza el nombre existente, selecciona el identificador correspondiente y precarga el sufijo. Al confirmar, conserva exactamente el prefijo numérico que ya tenía la carpeta.
5. `split_prefixed_name` reconoce primero los identificadores más largos para evitar que un token corto capture parte de uno más largo; también contempla nombres que no coinciden con el mapa. CrayonShell deberá conservar nombres no reconocidos sin sustituirlos automáticamente por la primera opción del selector.

**Ejemplo de comportamiento:** para `23. s.r.ballerina_night`, si está activo el mapa de arquitectura, el selector muestra `superdomainbase.registry`, el campo de sufijo contiene `ballerina_night` y el nombre guardado sigue siendo `23. s.r.ballerina_night` si no se modifica ningún campo. El texto largo es solo una ayuda para reconocer el código.

**Ubicación de los mapas en CrayonShell:** ambos archivos se guardarán en el mismo directorio que `infrastructure.json`, actualmente `%profile%\\CrayonShell\\data`:
- `%profile%\\CrayonShell\\data\\verbose_architecture.json`
- `%profile%\\CrayonShell\\data\\verbose_business.json`

El servicio calculará estas rutas a partir del directorio de la ruta fuente de infraestructura (`dirname(infrastructure.json)`); no utilizará una carpeta de assets del bundle, una ruta fija ajena al perfil ni una copia descargada en otro lugar. Los archivos deberán seguir el formato de pares `identificador abreviado → etiqueta descriptiva` de NumHand.

**Selección del mapa:** NumHand tiene actualmente `enviroment = "architecture"` como selección fija y también incluye el mapa `business`. La configuración de infraestructura de CrayonShell no declara un campo que identifique cuál de los dos esquemas corresponde a cada raíz. Por esa razón, el diálogo Verbose ofrecerá un selector explícito **Architecture / Business** y no adivinará el mapa por el nombre de la carpeta ni por el texto de la faceta. Solo se habilitarán las opciones cuyos JSON se hayan podido leer y validar; si ambos faltan o son inválidos, Verbose quedará deshabilitado y Tradicional seguirá disponible. Los JSON se leerán desde el directorio de infraestructura mediante el SDK. Si posteriormente se añade una propiedad de esquema a la infraestructura, esa configuración podrá preseleccionar el mapa sin retirar la selección manual.

**Composición del diálogo:** el diálogo de subcarpeta tendrá un selector explícito Tradicional/Verbose, con Tradicional seleccionado por defecto. Tradicional seguirá permitiendo introducir el nombre manualmente. Verbose mostrará el selector descriptivo y el campo de sufijo; ambos modos terminarán entregando un único nombre físico al mismo validador y al mismo flujo transaccional. El prefijo numérico existente se conserva en ambos modos para que esta acción no se convierta en una operación de renumeración. Los detalles de progreso, colisiones y errores pertenecen al flujo común de operación y no definen el significado de Verbose.

**Separación de responsabilidades:** CrayonShell reutilizará la semántica del selector y el formato de los mapas de NumHand, pero no copiará sin revisión su operación de disco basada en `Path.rename` ni su coordinación directa con Foobar2000. La mutación física, reconciliación de Media Library/playlist, reproducción y rollback seguirán usando las APIs y los coordinadores propios de CrayonShell.

**Flujo transaccional:**

1. Resolver un único directorio concreto y capturar su `rootId`, `pathId`, ruta canónica, nombre, ruta padre y selección actual de ReFacets.
2. Enumerar los archivos y subdirectorios descendientes antes de modificar nada. Capturar todas las filas de playlist situadas bajo la ruta, con handle, subsong e índice actual, además del estado de reproducción si la pista activa pertenece al árbol.
3. Validar que el nombre nuevo sea un solo componente, que no exista el destino y que la operación siga apuntando al mismo directorio desde la vista previa. No se aceptan colisiones ni sobrescrituras.
4. Si la reproducción activa usa un archivo descendiente, guardar estado, posición y subsong, detener y esperar la liberación del archivo. Si la pista activa no pertenece a la subcarpeta, no detener la reproducción.
5. Ejecutar una sola operación `sdk.file.rename(oldPath, newName)`. El sistema de archivos renombra el directorio completo y conserva sus archivos y subdirectorios; CrayonShell no renombra individualmente cada archivo.
6. Actualizar Media Library/cachés mediante las APIs soportadas y volver a leer el árbol y la playlist. Recalcular las rutas descendientes con el prefijo nuevo y reconciliar únicamente las referencias de playlist que el host no haya actualizado automáticamente.
7. Mantener la navegación de ReFacets sobre el directorio renombrado: actualizar el valor de subcarpeta y volver a resolver el nuevo `pathId`/ruta. No conservar un filtro que apunte al nombre anterior.
8. Antes de mutar el sistema de archivos, persistir un manifiesto JSON atómico en `%profile%\\CrayonShell\\FolderRenameTransactions` con ruta original/destino, rootId/pathId, inventario descendiente, filas de playlist/subsongs, selección, foco y estado de reproducción. Registrar las transiciones de estado sin marcar la transacción como completada antes de verificar el host.
9. Si `file.rename` devuelve un resultado ambiguo, consultar `file.getInfo` en origen y destino para inferir si la operación ocurrió. Si el resultado sigue siendo incierto, guardar `recovery-required` y no reanudar la pista.
10. Si falla una etapa posterior al cambio físico, intentar renombrar el directorio de vuelta al nombre original, actualizar nuevamente Media Library y verificar las rutas. Si no puede completarse el rollback, conservar el manifiesto con rutas antiguas/nuevas, árbol de archivos/directorios y errores original/rollback.
11. Reanudar la pista que estaba dentro de la subcarpeta solo después de resolver su nueva ruta y subsong. Restaurar seek únicamente después de confirmar la pista correcta y `canSeek: true`.

**Lo que no hará esta acción:** no renumerará archivos, no cambiará tags, no moverá el directorio a otro padre, no consolidará subcarpetas de distintos años y no editará las referencias de paquetes CUE multi-archivo de forma implícita.

## 5. Edición masiva de metadatos

### 5.1 Campos

Se reutilizarán los campos ya disponibles en Properties:

- Title
- Artist
- Album
- Album Artist
- Date / Year
- Track Number
- Disc Number
- Genre
- Composer
- Comment

Artwork, Newgrounds y la escritura de fechas del sistema de archivos no formarán parte del primer editor masivo. Sus operaciones individuales seguirán disponibles.

### 5.2 Valores mixtos y borradores

El editor cargará los tags de todas las filas seleccionadas y presentará tres estados distintos:

- **Valor común:** todas las pistas tienen el mismo valor; se presenta ese valor.
- **Valores mixtos:** las pistas tienen valores distintos; se presenta un marcador de estado mixto, nunca una cadena vacía que pueda confundirse con un campo vacío.
- **Vacío:** ninguna de las pistas seleccionadas tiene valor en ese campo.

Reglas de escritura:

1. Un campo no modificado no se incluye en el payload de escritura.
2. Si el usuario reemplaza un campo mixto, el nuevo valor se aplica a todas las pistas seleccionadas.
3. Las transformaciones de texto se pueden aplicar individualmente al valor original de cada pista para conservar sus diferencias; no se convierten implícitamente en un reemplazo común.
4. Limpiar un campo elimina el tag de todas las pistas seleccionadas, pero solo después de una acción explícita.
5. Restaurar descarta el borrador no aplicado y vuelve a cargar los valores actuales. No se presenta como deshacer una escritura ya confirmada.
6. Los valores multivalor siguen representándose en líneas separadas. Comas y punto y coma son texto literal. Comment conserva saltos de línea como un único valor.

### 5.3 Escritura y confirmación

- Lectura inicial: `metadata.readBatch` o `metadata.probeBatchAsync`, según volumen y necesidad de no bloquear la interfaz.
- Escritura: `metadata.writeBatch` para pistas independientes y `metadata.write` serializado cuando varias pistas del lote pertenezcan al mismo archivo físico y puedan competir por la escritura.
- Confirmación: esperar un `metadata:writeComplete` por ruta y subsong. La aceptación del despacho no significa que la escritura haya terminado.
- Identidad: usar handle/ruta y subsong; no identificar entradas CUE distintas únicamente por la ruta física.
- Compatibilidad: clasificar errores por pista y campo. No escribir mediante un fallback de texto o shell cuando el escritor de foobar2000 rechace el formato.

El payload de cada pista podrá incluir `cueIndex`; los índices CUE son de base 1. El SDK acepta también el sufijo `|subsong:N`. Esa capacidad edita tags de la pista lógica, no el tiempo de inicio ni la estructura del CUE.

### 5.4 Preservación de fechas

Las tres fechas de Windows que ya se preservan se capturarán una sola vez por archivo físico, antes de escribir cualquier subsong de ese archivo. Se restaurarán y verificarán después de finalizar todas sus escrituras. No se ejecutará una restauración independiente por cada subsong del mismo archivo.

ChangeTime seguirá siendo de solo lectura. Si la lectura inicial de una fecha obligatoria falla, el lote no debe declarar preservación garantizada.

### 5.5 Resultados y cancelación

Cada pista se clasificará como:

- Completada: el evento final del SDK confirmó la escritura.
- Omitida: no tenía cambios o el formato/campo no se admite.
- Fallida: la escritura terminó con error o no pudo verificarse.

Cancelar detendrá el despacho de entradas todavía no enviadas. Las escrituras ya despachadas se dejarán terminar y se esperarán sus eventos finales. No se mostrará el lote como cancelado mientras queden escrituras activas sin resolver.

La vista de resultados mostrará archivo, subsong, campos aplicados, estado y error. Un fallo parcial nunca se presentará como éxito total.

## 6. Cut/Paste múltiple

El objetivo de 5.5 es extender el Cut/Paste individual existente para admitir varios archivos. No se crea un segundo motor de movimiento ni un sistema paralelo de transacciones.

### 6.1 Cut Selection

- El menú contextual utiliza la instantánea de selección múltiple que ya entrega la playlist.
- Solo se aceptan rutas nativas de Windows obtenidas mediante los datos/API del host. Una URI o ruta no resuelta se rechaza; nunca se convierte a una ruta nativa.
- Las filas que apuntan al mismo archivo físico se agrupan en una sola entrada de Cut. Se conservan sus handles, índices y subsongs para reconciliar sus referencias.
- La marca visual se mantiene durante la navegación entre playlists/facetas y vive únicamente en el estado de sesión. No se escribe en la configuración, temas, fondos ni datos persistentes del perfil.
- Se valida el índice seleccionado contra la ruta nativa que devuelve la playlist antes de confiar en el GUID de volumen consultado al Bridge.
- Una selección inválida se rechaza completa; no se marca parcialmente.

### 6.2 Paste Selection

- Se conserva el destino actual de Library Viewer Selection de la Media Library y el mismo criterio de carpeta destino del Paste individual.
- Antes del primer movimiento se validan todos los orígenes, sus referencias de playlist, el destino, las colisiones y los GUID de volumen.
- Solo se permite mover dentro del mismo volumen. Un GUID ausente o diferente bloquea el lote completo.
- No se sobrescriben archivos y no se utiliza `file.moveAsync` ni su fallback de copia/eliminación entre volúmenes.
- Se reutiliza `sdk.file.move` y el flujo de sincronización ya usado por Paste individual.
- Los archivos se procesan secuencialmente. Si uno falla, se detiene el lote: los ya completados permanecen completados y los restantes no se intentan. Se informa el resultado por archivo; no se ejecuta un rollback masivo automático.
- Las referencias lógicas del mismo archivo físico deben actualizarse de forma coherente. Si no se puede reconciliar un subsong o una fila duplicada sin ambigüedad, ese archivo se bloquea antes de moverlo.
- La decisión existente de conservar o quitar prefijos numéricos se mantiene. No se renumeran los demás archivos de las carpetas de origen o destino.

### 6.3 Reproducción

- Si la pista activa no pertenece a los archivos que se van a mover, no se detiene la reproducción.
- Si pertenece al lote, se captura una sola instantánea de reproducción antes de comenzar y se detiene únicamente cuando sea necesario liberar el archivo.
- Después del movimiento se vuelve a resolver la pista por ruta nativa, subsong e identidad de fila. El seek solo se restaura después de confirmar la pista correcta y `canSeek: true`.
- La implementación reutiliza la coordinación de reproducción existente. No añade un coordinador paralelo ni modifica el almacenamiento del perfil.

### 6.4 Alcance y entrega

5.5 se divide únicamente en dos entregas:

1. **5.5.1 — Cut Selection múltiple:** selección, deduplicación por archivo físico, estado visual y consulta/verificación de volumen.
2. **5.5.2 — Paste Selection múltiple:** prevalidación del lote, movimiento secuencial, sincronización de referencias y resultados por archivo.

La primera entrega no habilita Paste múltiple. Hasta completar 5.5.2, el Paste individual continúa disponible únicamente cuando la selección representa un único archivo físico y una sola referencia de playlist sin ambigüedad.


## 7. Editor de capítulos, CUE y subsongs

### 7.1 Dos operaciones diferentes

La interfaz debe separar claramente:

**Editar tags del subsong:** cambiar Title, Artist, Album, Track Number, Comment u otros tags compatibles de una pista lógica. Se utiliza el escritor de metadata del SDK cuando el componente y el formato confirmen esa capacidad.

**Editar estructura de capítulos:** crear, eliminar, reordenar capítulos o cambiar índices y puntos de inicio/fin. Requiere modificar el CUE, CUESHEET o estructura de capítulos real. No se realiza con `metadata.write`.

No se creará una operación genérica de escritura de subsongs. Primero se identifica el origen estructural que genera las filas.

### 7.2 Matriz de formatos y herramientas

| Estructura | Lectura | Escritura propuesta | Consideraciones |
|---|---|---|---|
| CUE externo (`.cue`) | Archivo de texto original, resuelto y validado contra la pista. | Parser/serializador CUE de CrayonShell y `file.write` con `atomic: true`. | Preservar codificación, BOM, saltos de línea, comentarios y directivas no editadas. |
| CUESHEET embebido en FLAC | `metaflac --export-cuesheet-to`. | `metaflac --import-cuesheet-from` sobre un respaldo temporal/controlado. | Una operación por archivo; validar restricciones de CUESHEET y actualización de SEEKTABLE. |
| Capítulos Matroska/MKV | `mkvextract chapters` en XML; `media.getContainerInfo` como lectura resumida. | `mkvpropedit --chapters` con XML completo. | MKVToolNix reemplaza la estructura completa de capítulos; hay que conservar ediciones, capítulos anidados, UIDs, idiomas y flags. |
| Capítulos MP4/MOV | `MP4Box -dump-chap` y `media.getContainerInfo`. | GPAC/MP4Box: `-chap` o `-chapqt`, según señalización original. | Crear archivo de salida temporal y validar todos los streams antes de sustituir el original. Confirmar primero los formatos y tipos de capítulo del archivo. |
| WebM u otros subsongs | `media.getContainerInfo` cuando el contenedor esté reconocido y el host exponga capítulos. | No habilitar escritura hasta probar un camino que preserve la estructura original. | Lectura disponible no demuestra edición segura. |
| Formatos/decodificadores sin escritor conocido | Metadata y subsongs que foobar2000 permita consultar. | Solo tags que soporte el escritor del host; estructura en solo lectura. | Nunca inferir escritura por el hecho de que el archivo se pueda reproducir. |

### 7.3 CUE externo

El parser trabaja con una representación estructurada que conserva también el texto original no interpretado. No se hará una reconstrucción completa que descarte directivas desconocidas.

Elementos que se deben reconocer y preservar:

- FILE, TRACK, tipos de pista y nombres de archivo.
- TITLE, PERFORMER, SONGWRITER, ISRC, FLAGS, CATALOG y REM.
- INDEX 00, INDEX 01 y subíndices adicionales.
- PREGAP, POSTGAP, comentarios y directivas no modificadas.
- Archivos de audio referenciados, incluidos los CUE con más de un FILE.

Los tiempos CUE son enteros de frames CD expresados como MM:SS:FF, con 75 frames por segundo. No son milisegundos. La representación interna será un entero de frames; se prohíbe calcular los puntos mediante coma flotante o redondeo a milisegundos.

Cada línea conserva su texto crudo, terminador y posición. Solo se regeneran las directivas editadas; las directivas desconocidas permanecen intactas. Se reconocen BOM UTF-8/UTF-16LE/UTF-16BE. Sin BOM se prueba UTF-8 estricto y, si falla, se interpreta como Windows-1252, pero se exige confirmación explícita antes de escribir. No se hace autodetección destructiva ni conversión silenciosa.

La lectura y escritura usan los adaptadores binarios del foo-webview-sdk 2.3.0: file.readBinary y file.writeBinary. La escritura solicita atomic: true y se verifica mediante una nueva lectura de bytes. Se conserva la codificación y el BOM originales. Si una codificación no puede preservarse sin pérdida, se bloquea la escritura o se requiere una conversión explícita; nunca se reemplazan silenciosamente caracteres.

### 7.4 CUESHEET embebido en FLAC

Se propone usar `metaflac`, herramienta oficial del proyecto FLAC:

- Exportar el bloque CUESHEET a un archivo temporal.
- Parsear y presentar la estructura.
- Escribir el CUESHEET propuesto a otro archivo temporal.
- Importarlo con `--import-cuesheet-from`.
- Volver a exportar y comparar la estructura resultante.
- Preservar la fecha de modificación con `--preserve-modtime` y además aplicar la restauración verificada de las tres fechas de Windows ya implementada.

El comando documenta que importa una hoja por invocación y que puede añadir seekpoints para cada índice. La etapa de pruebas verificará que no se pierdan tags, imágenes, padding, seek table u otros bloques de metadata. Si el escritor no conserva un bloque, la operación deberá detenerse y no sustituir el archivo.

### 7.5 Matroska/MKV

La lectura se realizará con `mkvextract` en XML. El modelo resumido del SDK no es suficiente para reconstruir todos los detalles del árbol de capítulos.

La interfaz trabajará con el XML completo para preservar:

- `EditionEntry`, UIDs y flags de edición.
- Capítulos anidados y su orden.
- `ChapterUID`, flags y tiempos de inicio/fin.
- Títulos e idiomas múltiples.
- Elementos desconocidos o no editados que MKVToolNix reconozca.

La escritura mediante `mkvpropedit --chapters` reemplaza todos los capítulos. Por eso no se construirá un XML mínimo desde la lista visual; se modificará una copia del XML original y se conservarán todos los elementos no editados.

### 7.6 MP4/MOV

GPAC/MP4Box documenta exportación de capítulos y su importación mediante `-chap` y `-chapqt`. La herramienta soporta señalización de capítulos de texto y QuickTime, pero CrayonShell deberá identificar el tipo existente y no convertirlo sin consentimiento.

El primer diseño usará salida temporal, no modificación directa del original. Antes de sustituir el archivo se compararán, como mínimo, cantidad y tipo de streams, codecs, duración, resolución, pistas de audio/subtítulos, metadata y presencia de adjuntos relevantes. Si no puede demostrarse que se conserva el contenido multimedia, la edición permanecerá deshabilitada para ese archivo.

### 7.7 Modelo visual

El diálogo **Editor de capítulos** tendrá:

- Selector de edición cuando el formato permita más de una.
- Lista de capítulos con número, título, idioma, inicio, fin y duración.
- Edición de título, idioma y tiempos.
- Agregar, eliminar, duplicar y reordenar capítulos cuando el formato admita cada acción.
- Indicadores de capítulo anidado, oculto o predeterminado cuando existan.
- Vista previa de diferencias entre la estructura original y la propuesta.
- Validación de tiempos y relaciones entre capítulos antes de aplicar.

La vista CUE mostrará además índices y gaps. No ocultará `INDEX 00` ni convertirá automáticamente `PREGAP` en un índice.

### 7.8 Unidades de tiempo e identidad

No se almacenarán todos los tiempos como un número decimal genérico:

- CUE: frames enteros a 75 Hz.
- FLAC CUESHEET: offsets de muestras y reglas propias del bloque.
- Matroska: unidades de tiempo expresadas en el XML y normalizadas por MKVToolNix.
- MP4/MOV: timescale del contenedor o formato de capítulo que corresponda.

El modelo de UI podrá mostrar un formato común legible, pero deberá conservar la unidad nativa exacta de cada fuente.

Para identificar capítulos se usarán los identificadores del formato cuando existan: EditionUID/ChapterUID en Matroska; track e índices en CUE; posición y datos originales del capítulo para MP4 cuando no exista UID estable. Un índice de subsong de foobar2000 será un vínculo de reproducción que se vuelve a resolver después de escribir, no el identificador persistente del capítulo.

### 7.9 Reasignación de la reproducción después de editar capítulos

Editar capítulos puede cambiar el número y la identidad de los subsongs. Antes de aplicar se conservará la posición absoluta del medio: inicio del capítulo original más posición local de reproducción.

Después de escribir se buscará el nuevo capítulo cuyo intervalo contenga esa posición absoluta. Si existe una correspondencia válida, se reproducirá el nuevo subsong y se restaurará la posición local después de que `canSeek: true`. Si se eliminó ese intervalo o la nueva estructura no permite una correspondencia inequívoca, CrayonShell no iniciará otro capítulo por aproximación: informará que la estructura se guardó pero que no pudo restaurarse la reproducción original.

## 8. Ejecución de herramientas nativas y Bridge

El SDK ofrece `shell.spawn(executable, { args, waitForExitMs })`. Los argumentos se pasan como elementos separados, pero la espera documentada solo confirma si el proceso terminó dentro de una ventana temprana; no es un contrato suficiente para gestionar trabajos largos, progreso, resultado final y recuperación.

Se propone extender el **`foo_crayonshell_bridge` existente**, no crear un repositorio nuevo, con un administrador de trabajos de operaciones multimedia. Reutilizará el patrón ya presente de trabajos asíncronos, IDs opacos, estado consultable y cola acotada.

El nuevo contrato del Bridge deberá:

- Exponer operaciones enumeradas, no un endpoint que ejecute comandos o argumentos de shell arbitrarios.
- Resolver la pista/archivo desde una fila de playlist validada por foobar2000.
- Usar ejecutables configurados y verificados: `metaflac.exe`, `mkvextract.exe`, `mkvpropedit.exe` y `MP4Box.exe`.
- Construir la lista de argumentos dentro del adaptador nativo, sin concatenar un comando de shell.
- Ejecutar I/O y procesos en workers; nunca bloquear el hilo de UI de foobar2000.
- Devolver job ID, estado, fase, porcentaje cuando sea medible, código de salida y diagnóstico filtrado.
- Permitir cancelar trabajos que aún están en cola. Una escritura que ya empezó no se interrumpirá de forma que pueda dejar un contenedor corrupto.
- Mantener manifiestos de respaldo y recuperación hasta verificar la lectura posterior.
- Limitar memoria, tamaño de salida, número de workers y retención de historial.

La configuración de ejecutables se añadirá a la sección existente de herramientas externas. CrayonShell validará existencia, versión y arquitectura antes de habilitar las acciones correspondientes. No se distribuirán binarios de terceros hasta revisar licencias, tamaño, arquitectura y mantenimiento; la primera implementación podrá utilizar rutas configuradas por el usuario.

### Estado de la implementación 5.0

El Bridge existente ya incorpora la primera versión del administrador de trabajos para herramientas externas en la PR #3 de foo_crayonshell_bridge, apilada sobre la PR #2 de identidad de volumen. No se crea un repositorio ni un Bridge adicional.

- Allowlist cerrada: metaflac, mkvextract, mkvpropedit y MP4Box.
- CrayonShell guarda las rutas configuradas y la última ruta verificada por herramienta dentro de la configuración local. El diálogo ofrece **Guardar y verificar**, consulta el registro vivo del Bridge y permite cancelar trabajos que siguen en cola. La UI solo muestra el estado verificado cuando la ruta actual coincide con la ruta que se verificó localmente.
- El Bridge valida una ruta Windows absoluta, comprueba que el archivo sea un PE compatible con el sistema y lanza una consulta de versión de solo lectura usando argumentos fijos que selecciona el Bridge.
- No hay endpoint de shell genérico ni el cliente puede enviar argumentos. Las rutas verificadas se conservan solo en memoria del Bridge y no salen en respuestas HTTP; después de reiniciar el Bridge hay que verificar de nuevo.
- Los trabajos usan IDs CNG, dos workers, cola limitada a 16, historial terminal de 128, estados consultables, cancelación solo mientras el trabajo está en cola, timeout de 8 segundos y captura diagnóstica limitada a 64 KiB.
- El proceso se ejecuta sin ventana de consola y pertenece a un Windows Job Object para que el Bridge pueda terminar el árbol de procesos al alcanzar el timeout o detectar un error.
- El registro nativo puede devolver la ruta del ejecutable verificado únicamente a los adaptadores internos del Bridge. No la expone por HTTP.
- La operación conectada en esta subetapa es la verificación de versión. Las operaciones de lectura/escritura por formato se incorporarán como adaptadores tipados dentro de 5.8, 5.9 y 5.10.

**Validación automatizada del Bridge:** completada en [GitHub Actions run #49026297089](https://github.com/mhz698a/foo_crayonshell_bridge/actions/runs/49026297089), sobre el commit de código 54829e66ddc1bb8c295208c19a91d062017b1f24: compilación Win32/x64, compilación y ejecución de ambas suites nativas, empaquetado multi-arquitectura y subida del artefacto, todo correcto. La cabeza posterior dc92a879105465071ed87d49eeb8da3a829ffa6e solo añade documentación README. **Pendiente en CrayonShell:** ejecutar las pruebas JavaScript añadidas y obtener CI verde para la cabeza vigente de la PR #27. **Pendiente en el host:** comprobar descriptor, autenticación loopback, verificación, seguimiento/cancelación de trabajos desde WebView2 y las operaciones multimedia reales. 5.0 no se considera cerrada funcionalmente hasta completar esa validación.

## 9. Transacción y recuperación del editor de estructura

Cada edición de estructura se tratará como una operación transaccional independiente:

1. Resolver el archivo estructural real desde la playlist y detectar su formato.
2. Leer la estructura original y validar que no esté malformada.
3. Capturar las fechas de Windows y el snapshot de reproducción/playlist cuando corresponda.
4. Crear un respaldo íntegro y un manifiesto con ruta lógica, formato, identidad, hash/longitud, herramienta y versión.
5. Construir la nueva estructura en un archivo temporal.
6. Validar sintaxis y reglas específicas del formato.
7. Aplicar la modificación y leer nuevamente la estructura desde el archivo resultante.
8. Comparar la salida con la propuesta y comprobar que no se han perdido elementos protegidos.
9. Refrescar metadata/playlist por las APIs soportadas y volver a resolver handles y subsongs.
10. Restaurar fechas, selección, foco y reproducción.
11. Eliminar el respaldo solo después de confirmar la integridad y la sincronización; conservarlo si se necesita recuperación.

Para MP4/MOV se usará una salida completa temporal antes de sustituir el original. Para MKV se conservará el XML completo porque la edición reemplaza todos los capítulos. Para FLAC se verificará el conjunto de bloques de metadata. Para CUE externo se usará escritura atómica y un respaldo de bytes original.

No se editarán bases de datos internas de foobar2000 ni se considerará válida una escritura basándose únicamente en que la herramienta terminó con código cero.

## Estado de implementación de la Etapa 5

**Trabajo iniciado en la PR #27, rama `docs/numhand-migration-stage0-roadmap`.** Este avance no equivale todavía a una subetapa cerrada:

- **5.1 Selección múltiple y F2:** integración de clic, Ctrl/Shift, selección conservada en menú contextual, ancla estable y F2 conectada al renombrado individual. Se añadió reconciliación de todas las filas/subsongs que comparten el archivo físico y resolución exacta de la fila activa para no confundir duplicados. Pendiente: CI completa y validación en foobar2000/WebView2.
- **5.2 Renombrado de subcarpetas:** diálogo Tradicional/Verbose, lectura de los mapas junto a `infrastructure.json`, parser de identificadores, acción contextual de ReFacets, reselección por la nueva ruta y flujo transaccional con inventario, playlist, reproducción, rollback y manifiesto persistente. Se comprueba el resultado real cuando `file.rename` devuelve un error ambiguo. Integrado; pendiente CI y prueba en foobar2000/WebView2.
- **5.3 Acciones de copia múltiple:** el menú contextual conserva una instantánea de las filas seleccionadas y ofrece Copy Paths, Copy Filenames y Copy Filenames with Enumeration. Las filas se copian en el orden actual de playlist y se conservan repeticiones; la enumeración textual elimina prefijos reconocidos y genera una secuencia de uno, dos o tres dígitos, con límite de 999. No renombra archivos ni altera la playlist. El clic derecho sobre una fila ya incluida en la multiselección conserva las filas sin volver a enviar una selección redundante al host, de modo que el menú no dependa del resultado de esa segunda petición. Integrado; pendiente CI y prueba en el host.
- **Mejora adicional de Background Library:** botón para importar una imagen directamente desde el portapapeles mediante Clipboard API. Solo admite PNG, JPEG y WebP y reutiliza la validación de firma, tamaño máximo de 20 MiB y dimensiones del servicio de imágenes. Se guarda en la misma biblioteca compartida; el permiso de lectura del portapapeles depende del WebView2.
- **5.4 Edición masiva de metadatos:** editor integrado en el panel de Propiedades y activado automáticamente cuando hay más de una canción seleccionada. Una selección simple conserva el editor individual. El componente reutiliza el motor de `BulkTagEditorDialog` y la lógica de lectura/escritura existentes, pero se presenta como panel no modal. Lee pistas locales únicas por ruta física/subsong con `metadata.readBatch` para lotes pequeños y `metadata.probeBatchAsync` para selecciones grandes. Presenta valores Común/Mixto/Vacío; un campo mixto se conserva si no se modifica. El clic derecho sobre cada campo abre un menú contextual propio con las operaciones de formato de texto; estas se aplican exclusivamente al fragmento seleccionado en el textarea, no al contenido completo por defecto. Si no hay texto seleccionado, las operaciones de formato quedan deshabilitadas. La opción `Vaciar campo en todas las canciones` del mismo menú crea un borrador vacío explícito para eliminar esa etiqueta en todos los destinos legibles. Al aplicar un formato al fragmento, el texto resultante se convierte en el borrador del campo y reemplaza ese campo para todas las canciones seleccionadas. Solo se envían campos modificados. Las pistas repetidas de una misma ruta/subsong se deduplican; subsongs distintos del mismo contenedor se escriben en serie. Las pistas independientes se envían con `metadata.writeBatch` y todas las escrituras esperan `metadata:writeComplete`. Se prevalidan las tres fechas de Windows para todos los archivos antes de escribir y se restauran una vez por archivo físico; si una escritura queda sin confirmar, se omite la restauración y se marca como resultado incierto. Se actualizan las filas de playlist relacionadas con archivos modificados. El panel conserva una instantánea de selección durante la escritura y bloquea interacciones de playlist que podrían cambiar el destino del lote. Integrado; pendiente CI y prueba real en foobar2000/WebView2.

- **5.5 Cut/Paste múltiple:** completada e integrada. Cut agrupa las filas seleccionadas por archivo físico, conserva las referencias de subsongs/duplicados y mantiene su marca solo durante la sesión. Paste revalida el destino, rutas nativas, referencias y GUID de volumen; rechaza colisiones y destinos inválidos antes de comenzar; solicita una decisión sobre prefijos cuando corresponde; mueve secuencialmente y reconcilia las referencias lógicas conservando índices y subsongs. Ante un fallo detiene el lote, conserva los archivos ya completados e informa los resultados por archivo; no intenta un rollback masivo automático. El usuario confirmó que la etapa 5.5 quedó probada funcionalmente en foobar2000/WebView2.
- **Diagnóstico Cut/Paste:** los fallos de Cut Selection, consulta de volumen, validación, movimiento, sincronización y rollback se presentan en `FileOperationErrorDialog`, con traceback, stack/cause/contexto y botón **Copiar traceback**. El portapapeles usa primero `sdk.clipboard.write`, después Clipboard API y finalmente `execCommand('copy')`; los campos sensibles reconocidos como credenciales se redactan.

La selección explícita del mapa Architecture/Business se usa porque el esquema actual de `infrastructure.json` no define ese dato. El usuario confirmó el cierre funcional y las pruebas de 5.5. La ausencia de CI en commits posteriores se registra por separado y no invalida esa confirmación del host.

### 5.6 — Detección y lectura de capítulos (11 de diciembre de 2026)

**Estado: cerrada y aceptada como estable por el usuario.** No se exige una muestra FLAC local para mantener este cierre. El comportamiento FLAC incluido en el alcance actual queda aceptado; cualquier fallo futuro se tratará como una incidencia puntual y se revisará con el archivo que lo reproduzca.

- [x] Resolver la fila contextual a ruta física local, handle, índice y subsong; no inspeccionar implícitamente la pista que está sonando.
- [x] Buscar CUE externos en la carpeta y asociarlos mediante sus directivas FILE. Si varios CUE coinciden, marcarlos como ambiguos sin elegir uno automáticamente.
- [x] Añadir una vista preliminar de CUE externo para inspeccionar TRACK, TITLE, PERFORMER, INDEX, PREGAP y POSTGAP.
- [x] Leer capítulos MP4/MOV, Matroska y WebM mediante media.getContainerInfo, conservando el orden recibido y distinguiendo una lista vacía de una estructura omitida.
- [x] Leer capítulos MP3 ID3v2.3/2.4 mediante CHAP y CTOC a través de foo_crayonshell_bridge 0.1.4. La consulta usa la identidad real de playlist/fila, lee solo el tag ID3v2 inicial con límite de 16 MiB y devuelve tiempos, offsets, títulos y jerarquía; no lee el audio MPEG ni acepta rutas arbitrarias desde JavaScript.
- [x] Añadir Inspeccionar capítulos al menú contextual y un visor común de solo lectura.
- [x] Añadir pruebas unitarias para identidad de fila, referencias/ambigüedad CUE, frames CD a 75 Hz, capítulos de contenedor, lectura MP3 y errores del Bridge.

**Alcance aceptado:** la inspección de FLAC se mantiene con el comportamiento actualmente integrado. No se afirma que el bloque CUESHEET embebido haya sido exportado o validado con metaflac; esa integración pertenece a 5.8. La falta de un archivo de muestra no bloquea esta etapa. MKV y MP4/MOV usan la lectura resumida actualmente disponible en el SDK. La inspección permanece de solo lectura: la escritura de estructuras se implementa por formato en las etapas siguientes.

### 5.7.1 — Núcleo CUE sin pérdida

- [x] Crear un modelo estructural que conserva el texto de cada línea, su terminador, orden, BOM y codificación.
- [x] Reconocer FILE, TRACK, TITLE, PERFORMER, SONGWRITER, ISRC, CATALOG, FLAGS, REM, INDEX, PREGAP y POSTGAP; conservar las directivas y líneas desconocidas sin interpretarlas ni eliminarlas.
- [x] Representar todos los tiempos CUE como enteros de frames CD a 75 Hz, sin redondear a milisegundos.
- [x] Decodificar UTF-8, UTF-16LE/BE con BOM y Windows-1252 sin BOM; exigir confirmación explícita antes de escribir en Windows-1252 y rechazar caracteres que no se puedan representar.
- [x] Añadir una transformación de borrador para editar directivas existentes o insertar/eliminar campos de título e índices sin reconstruir el resto del archivo.
- [x] Conectar la inspección CUE con el modelo estructural nuevo y usar file.readBinary del SDK 2.3.0, con compatibilidad de lectura heredada.

### 5.7.2 — Editor visual de borradores

- [x] Añadir **Editar CUE** en las fuentes CUE externas que tengan una asociación única y un documento estructural disponible. Las fuentes ambiguas permanecen bloqueadas para edición.
- [x] Editar TITLE, PERFORMER y CATALOG de la hoja; TITLE, PERFORMER, SONGWRITER, ISRC y FLAGS de cada pista. FLAGS conserva su sintaxis de tokens sin comillas globales.
- [x] Editar número/tipo TRACK, incluidos tipos estándar con barra como MODE1/2352; agregar o quitar índices 00–99 y cambiar sus tiempos exactos MM:SS:FF.
- [x] Editar PREGAP y POSTGAP como frames CD. Los índices nuevos se insertan en orden numérico; PREGAP queda antes del primer índice y POSTGAP después del último, incluso cuando se agregan en el mismo borrador.
- [x] Crear un capítulo nuevo mediante **Añadir capítulo**: asigna el siguiente número TRACK consecutivo, lo añade al último bloque FILE y exige un INDEX 01 con tiempo válido. La propuesta completa se valida antes de guardar.
- [x] Mostrar validación de tiempos, numeración TRACK, índices duplicados y orden temporal; no presentar una propuesta válida cuando el modelo detecta errores.
- [x] Comparar el texto original completo con el texto propuesto sin tocar el archivo original.
- [x] Exigir confirmación explícita para la interpretación Windows-1252 sin BOM, aun cuando solo se genere una propuesta.
- [x] Extraer el modelo de borrador a cueEditorModel.js para separar la lógica de preparación/validación de la interfaz y cubrir campos, índices, gaps, tipos TRACK y FLAGS mediante pruebas unitarias.
- [x] Mostrar los gaps ausentes como no disponibles, nunca como un tiempo ficticio 00:00:00.
- [x] Integrar escritura binaria atómica, control de cambios externos, respaldo verificado y lectura posterior al guardado (5.7.3; ejecución de pruebas y validación en el host pendientes).
- [ ] Integrar edición de tags de subsongs mediante metadata.write solo para campos y formatos confirmados por el componente (5.7.4).
- [ ] Ejecutar pruebas unitarias y validar el comportamiento en foobar2000/WebView2.

**Límite de 5.7.2:** durante esa subetapa todos los cambios eran estado local del editor y el botón de guardado permanecía deshabilitado. Desde 5.7.3 el editor puede guardar mediante el contrato transaccional descrito abajo. En esta entrega se permite añadir un nuevo TRACK al final del último bloque FILE. La eliminación/reordenación de pistas TRACK y la edición de referencias FILE permanecen fuera de alcance.

### 5.7.3 — Guardado transaccional y verificado

**Estado: lógica integrada en la rama; pruebas automatizadas añadidas, todavía no ejecutadas; validación en foobar2000/WebView2 pendiente.**

- [x] Capturar los bytes originales exactos del CUE al inspeccionarlo, además del texto, codificación y BOM. La instantánea se conserva en memoria y se usa como base de comparación al guardar.
- [x] Codificar la propuesta con la codificación y BOM originales. UTF-8, UTF-16LE/BE y Windows-1252 conservan la ruta de codificación ya definida por 5.7.1; Windows-1252 sigue exigiendo confirmación explícita y los caracteres no representables bloquean la operación.
- [x] Antes de crear archivos auxiliares, releer el CUE y comparar sus bytes con la instantánea de apertura. Si difieren, cancelar por modificación externa.
- [x] Crear un respaldo independiente junto al CUE, con nombre único y comprobación previa de colisión. Escribirlo con **file.writeBinary(..., { atomic: true })**, releerlo y exigir igualdad byte por byte con el original.
- [x] Volver a leer y comparar el CUE después de preparar el respaldo, inmediatamente antes de reemplazarlo.
- [x] Reemplazar el original mediante **file.writeBinary(path, bytes, { atomic: true })** del SDK 2.3.0. El host escribe un temporal junto al destino, lo vacía a disco y sustituye el destino mediante un único renombrado; no se usa una operación manual de borrar/mover.
- [x] Releer el destino y verificar igualdad binaria exacta con la propuesta. El éxito de la llamada de escritura por sí solo no se muestra como confirmación.
- [x] Conservar el respaldo tras el éxito y mostrar su ruta en la interfaz. No se elimina automáticamente ni se sobrescribe uno preexistente.
- [x] Si la escritura falla y el original permanece intacto, informar el fallo y conservar el respaldo. Si la lectura posterior revela contenido distinto tanto del original como de la propuesta, no intentar sobrescribirlo: informar recuperación necesaria y conservar la copia de seguridad.
- [x] Tras un guardado verificado, volver a inspeccionar el archivo y actualizar la tabla de capítulos y la instantánea de bytes que servirá de base a la siguiente edición.
- [x] Añadir pruebas para el camino exitoso, detección de cambios antes/durante la preparación, fallo de escritura atómica con original intacto y propuesta sin cambios.
- [ ] Ejecutar las pruebas y comprobar el flujo real en foobar2000/WebView2, incluida la existencia del archivo de respaldo en la carpeta del CUE.
- [x] Integrar edición de tags de subsongs mediante **metadata.write** sobre el subsong exacto; usar solo los diez campos estándar del editor de etiquetas de CrayonShell y bloquear destinos que no coincidan con el archivo físico seleccionado (5.7.4).

**Contrato de error y recuperación:** el guardado requiere **file.readBinary**, **file.writeBinary** y **file.exists** del SDK 2.3.0. Si falta una de estas capacidades, la operación falla cerrada. Se bloquean rutas que no dejen espacio para el temporal atómico y el respaldo dentro del límite de 259 caracteres. Un error de escritura se contrasta con una nueva lectura: si el destino sigue siendo exactamente el original, se informa que no hubo reemplazo; si contiene la propuesta exacta, se acepta solo después de verificarla; si contiene bytes de un tercer estado o no puede leerse, se indica recuperación necesaria y se conserva el respaldo sin sobrescribir el contenido desconocido.

**Límite de concurrencia:** el SDK ofrece reemplazo atómico, pero no una operación compare-and-swap que condicione el reemplazo a un hash/versión del archivo. Por eso se compara dos veces el original, incluida una comprobación inmediatamente anterior al reemplazo; aun así, no es posible excluir una escritura externa que ocurra en el intervalo mínimo entre esa última lectura y la operación atómica. La verificación posterior detecta el contenido final y evita presentar éxito falso, pero no elimina esa ventana de carrera.

**Límite de alcance:** esta subetapa guarda únicamente el archivo CUE externo. No escribe tags de subsongs, no altera los archivos referenciados por FILE y no crea, elimina ni reordena directivas TRACK. Esas capacidades permanecen fuera de 5.7.3.

### 5.7.4 — Tags de subsongs y preservación de fechas

**Estado: código integrado; pruebas añadidas, no ejecutadas todavía; validación real en foobar2000/WebView2 pendiente.**

- [x] Añadir una acción **Editar tags** por TRACK dentro de la tabla CUE. El panel reutiliza los campos estándar de CrayonShell: TITLE, ARTIST, ALBUM, ALBUM ARTIST, DATE, TRACKNUMBER, DISCNUMBER, GENRE, COMPOSER y COMMENT.
- [x] Leer los valores del subsong mediante **metadata.read** con el índice de TRACK como subsong 1-based. Esta API consulta primero la metadata resuelta por foobar2000; **metadata.readRaw** omite la caché del host e intenta abrir directamente el archivo multimedia, por lo que no debe usarse para leer tags procedentes de un CUE externo.
- [x] Conservar valores multivalor y su orden con una línea por valor. Comas y punto y coma son texto literal; un campo vacío elimina únicamente esa etiqueta.
- [x] Escribir mediante **metadata.write** usando la ruta física seguida de **|subsong:N**. La escritura se restringe a los diez campos de etiqueta admitidos por el editor de CrayonShell.
- [x] Esperar el evento final **metadata:writeComplete**. La aceptación del despacho no se considera confirmación de persistencia.
- [x] Antes de escribir, consultar al Bridge las fechas **CreationTime**, **LastAccessTime** y **LastWriteTime** de la fila de playlist que representa el archivo físico seleccionado. Si una fecha no se puede leer o no se dispone de coordenadas de playlist, bloquear la escritura antes de llamar a metadata.write.
- [x] Tras una confirmación exitosa de foobar2000, restaurar las tres fechas con **writeWindowsFileTimestamps** y esperar al estado terminal verificado del trabajo del Bridge. El editor solo informa que la operación quedó completa después de esa verificación.
- [x] Si foobar2000 rechaza el formato/tag, presentar el error sin restaurar fechas de una escritura que no se aplicó. Si se guardan tags pero falla la restauración, informar ambos hechos por separado y no presentar la operación como completada.
- [x] Habilitar la edición solamente cuando la directiva FILE del TRACK resuelva exactamente al archivo físico de la fila seleccionada. En CUE con varios FILE, las pistas pertenecientes a otros archivos quedan deshabilitadas desde esta vista; así no se usarían las fechas de un archivo para restaurar otro. La selección directa del archivo .cue tampoco habilita tags de subsong porque no identifica por sí sola el archivo multimedia que debe fecharse.
- [x] Añadir pruebas para el índice subsong 1-based, resolución de destino físico, lectura de tags, lista de campos permitidos, cambios multivalor, espera del evento y restauración de las tres fechas; comprobar que la escritura no se despacha si falta una fecha.
- [ ] Ejecutar pruebas/build y validar en foobar2000/WebView2 un CUE real, incluida la escritura de un subsong y la comprobación de sus tres fechas Windows antes/después.

**Contrato de identidad y fechas:** el número TRACK se pasa como índice subsong 1-based según el contrato del SDK. El path usado por metadata.write es el archivo de audio al que apunta FILE, no la ruta del archivo .cue. Las tres fechas se capturan en la fila de playlist que identifica ese mismo archivo físico; solo se habilita el botón si la referencia resuelta coincide exactamente con esa ruta y el par playlistIndex/itemIndex es válido. No se intenta editar desde una fuente CUE ambigua ni desde un TRACK que apunta a otro archivo.

**Campos y formatos:** el editor presenta los diez campos de etiquetas ya establecidos en Track Properties; no añade tags arbitrarios. El SDK delega la escritura al tag writer que foobar2000 tenga para el formato. Si el escritor rechaza el formato o un valor (por ejemplo, las restricciones de texto de WAV), se muestra el fallo y no se afirma que la etiqueta haya quedado guardada. No se modifica la estructura del CUE al editar esos tags.

**Contrato de fallo de preservación:** la captura de fechas es una precondición, no una acción posterior opcional. Tras el evento de escritura exitoso, el Bridge restaura y verifica CreationTime, LastAccessTime y LastWriteTime. Si el Bridge falla, el editor distingue “tags aplicados, fechas no restauradas/verificadas” de “escritura no aplicada”; en ambos casos evita una notificación de éxito completo. ChangeTime continúa siendo de solo lectura y no forma parte de las tres fechas restaurables.


### 5.8 — CUESHEET FLAC embebido

**Estado: código de lectura, edición CD-DA y transacción integrado.** El Bridge superó CI Win32/x64 y ambas suites nativas en el run [#49026297089](https://github.com/mhz698a/foo_crayonshell_bridge/actions/runs/49026297089), sobre el commit 54829e66; la cabeza actual posterior del Bridge solo contiene un cambio README. En CrayonShell las pruebas JavaScript están añadidas, pero no se han ejecutado ni hay CI confirmado para la cabeza vigente de la PR #27. La validación dentro de foobar2000/WebView2 sigue pendiente. **La subetapa queda suspendida y no debe considerarse validada para uso real.** La escritura de esta primera entrega se limita a CUESHEET CD-DA. Los bloques no CD-DA se inspeccionan y se muestran en unidades nativas de muestras, pero permanecen en solo lectura para evitar una conversión con pérdida a frames CUE de 75 Hz.

- [x] Añadir al Bridge un lector nativo del bloque FLAC CUESHEET y de STREAMINFO. Distingue CUESHEET ausente, bloque inválido, CD-DA y no CD-DA; conserva catálogo, lead-in, ISRC, banderas, números y offsets de pista/índice como enteros de muestras.
- [x] Resolver la ruta exclusivamente desde la fila real de playlist de foobar2000; el cliente no suministra una ruta física ni argumentos de proceso.
- [x] Para CD-DA, exportar la representación CUE mediante el ejecutable metaflac verificado, con salida y tiempo limitados. Comparar la estructura exportada con el bloque nativo antes de mostrar capítulos editables.
- [x] Mantener los offsets no CD-DA como cadenas decimales de muestras para no perder precisión en JavaScript. Rechazar la edición no CD-DA en esta entrega.
- [x] Añadir al Bridge un adaptador tipado de importación, sin shell genérico, que usa --preserve-modtime y --no-cued-seekpoints. La importación se realiza sobre una copia temporal del mismo directorio/volumen.
- [x] Añadir una transacción de escritura CD-DA: captura de las tres fechas Windows restaurables; snapshot/hash de STREAMINFO, audio y bloques de metadata protegidos; importación; exportación posterior; comparación estructural; verificación de las fechas; reemplazo atómico; rollback cuando falla la verificación posterior.
- [x] Ejecutar la edición como trabajo asíncrono del administrador de procesos existente. Solo se acepta si metaflac está verificado. POST acepta únicamente cuesheetText y devuelve un jobId; GET del trabajo informa éxito, fallo, rollback y ruta de recuperación cuando se conserva un archivo auxiliar.
- [x] Conectar el inspector de CrayonShell. El editor CD-DA reutiliza el núcleo de CUE sin exponer campos TITLE/PERFORMER/SONGWRITER que el bloque FLAC no almacena. Lead-out 170 se conserva en la propuesta, pero no se ofrece como pista editable.
- [x] Añadir pruebas para el parser nativo, CUESHEET no CD-DA, rutas, salida de metaflac, JSON de actualización, cola de trabajos y cliente WebView2.
- [ ] Completar la transacción con pruebas de integración que confirmen preservación de metadata/SEEKTABLE, audio, fechas y rollback en archivos FLAC sintéticos y reales.
- [ ] Obtener CI verde en x86/x64 para la cabeza final de la PR del Bridge y ejecutar las pruebas JS de CrayonShell.
- [ ] Probar en el foobar2000/WebView2 instalado con FLAC CD-DA con CUESHEET, FLAC CD-DA sin CUESHEET, y al menos un CUESHEET no CD-DA. Comprobar tags, artwork, SEEKTABLE, reproducción/seek, fechas y recuperación ante fallo.
- [ ] Cerrar la subetapa solo después de verificar el estado de la playlist y del archivo en el host.

### 5.8.1 — Embeber pistas seleccionadas desde un CUE externo

**Estado: constructor, selección por TRACK, confirmación de creación/reemplazo y conexión con el Bridge integrados.** El código nativo del Bridge está cubierto por CI Win32/x64 en el run [#49026297089](https://github.com/mhz698a/foo_crayonshell_bridge/actions/runs/49026297089). Quedan pendientes la ejecución de las pruebas JavaScript/CI de CrayonShell y la validación de creación, reemplazo, preservación y recuperación en foobar2000/WebView2. Subetapa suspendida.

- [x] Añadir una casilla **Embeber** por TRACK del CUE externo cuando su directiva FILE resuelva exactamente al FLAC físico seleccionado.
- [x] Permitir seleccionar una o varias pistas, pero exigir que todas pertenezcan al mismo bloque FILE y correspondan al mismo FLAC. Las fuentes ambiguas, rutas que solo coinciden por nombre y referencias a otros archivos se bloquean.
- [x] Generar un CUESHEET nativo con únicamente las pistas seleccionadas, renumeradas consecutivamente desde TRACK 01. Se conserva el orden de origen y se mantienen los tiempos absolutos de los índices.
- [x] Preparar tanto la creación del primer bloque CUESHEET como el reemplazo de un CUESHEET CD-DA existente. La confirmación identifica claramente cuál de las dos operaciones se ejecutará.
- [x] Derivar lead-out y duración del STREAMINFO real del FLAC; usar el lead-in predeterminado de CD-DA cuando no existía CUESHEET y conservar el lead-in existente al reemplazarlo.
- [x] Preservar únicamente los campos que el CUESHEET nativo puede representar: catálogo válido, ISRC, PRE e índices. No trasladar TITLE, PERFORMER, SONGWRITER, DCP, PREGAP, POSTGAP ni comentarios a campos que no existen en el bloque nativo.
- [x] Bloquear streams que no sean CD-DA: se exige 44,1 kHz, 16 bits, uno o dos canales y una duración alineada a frames de 588 muestras. También se validan la estructura CUE y los límites de tiempo antes de enviar la transacción.
- [x] Explicar que embeber no corta, separa ni reescribe el audio. Si se omiten pistas intermedias, sus muestras permanecen en el archivo y forman parte del intervalo de la pista seleccionada anterior. Si la primera pista seleccionada empieza después del inicio del archivo, el tramo anterior queda representado como pregap desde 00:00:00.
- [x] Ampliar el Bridge para leer STREAMINFO aun cuando no exista CUESHEET y para crear el primer bloque. Cuando ya existe uno CD-DA, lo elimina únicamente de la copia temporal antes de importar el reemplazo.
- [x] Desactivar el uso de padding durante la eliminación/importación para que los bloques PADDING existentes no se consuman; la transacción sigue verificando audio, STREAMINFO, metadata protegida, SEEKTABLE, padding, fechas y rollback.
- [ ] Obtener CI verde x86/x64 para la cabeza final del Bridge y ejecutar las pruebas JS de CrayonShell.
- [ ] Validar creación desde un FLAC sin CUESHEET y reemplazo desde otro con CUESHEET, comprobando la selección parcial, reproducción/subsongs, metadata, artwork, SEEKTABLE, padding y las tres fechas de Windows.

**Regla de preservación:** un código de salida cero de metaflac no confirma la operación. La transacción exige relectura y comparación de la hoja, hash del audio y STREAMINFO, igualdad de los bloques ajenos al CUESHEET (incluida SEEKTABLE, tags, imágenes y demás metadata), padding y lectura posterior de CreationTime, LastAccessTime y LastWriteTime. Si la verificación posterior falla, se intenta restaurar el original; si el rollback no puede confirmarse, se conserva y se muestra la ruta del archivo de recuperación. ChangeTime continúa siendo de solo lectura.

## Pausa temporal y plan de reanudación

**Decisión del usuario — 12 de diciembre de 2026.** Por prioridades de tiempo, se detiene el desarrollo de inspección y edición de capítulos. El diálogo **Inspeccionar capítulos** debe permanecer oculto y deshabilitado. No se continuará con nuevas funciones, correcciones o ampliaciones de este subsistema hasta recibir una nueva indicación explícita.

### 1. Cambio de interfaz pendiente para dejar la función suspendida

Este ajuste todavía debe implementarse en código; la documentación no equivale a que el diálogo ya esté oculto:

- [ ] Retirar del menú contextual de la playlist el comando **Inspeccionar capítulos** (identificador interno: playlist.inspect-chapters).
- [ ] Bloquear también su despacho en el manejador de comandos de App.jsx, de modo que una petición antigua o un menú ya abierto no pueda abrir el diálogo.
- [ ] Impedir que ChapterInspectorDialog reciba un estado open verdadero o se abra mediante otra ruta de interfaz. El estado suspendido debe ser efectivo, no solo un ocultamiento visual por CSS.
- [ ] Conservar ChapterInspectorDialog.jsx, sus componentes auxiliares, servicios, parsers, modelos, pruebas y código del Bridge. No eliminar ni revertir la implementación existente.
- [ ] No introducir un interruptor visible para el usuario ni iniciar trabajos de inspección/edición desde otros componentes mientras la función esté suspendida.

### 2. Estado que debe conservarse

| Área | Estado al pausar | Tratamiento al reanudar |
|---|---|---|
| 5.6 — Detección y lectura | Cerrada y aceptada como estable por el usuario. La lectura de CUE, capítulos de contenedores y MP3 ID3v2 ya está integrada. | No rehacerla. Rehabilitar su acceso solo después de completar el cambio de interfaz suspendida y revisar incidencias reproducibles. |
| 5.7.1 — Parser CUE | Modelo sin pérdida integrado: líneas, terminadores, orden, BOM, codificación, directivas y frames CD. | Conservar. Ejecutar pruebas y revisar casos de archivos reales antes de modificar el parser. |
| 5.7.2 — Editor CUE | Editor visual integrado; edición de hoja/pistas/índices/gaps y botón **Añadir capítulo** implementados. | Conservar. Verificar creación de TRACK, validación temporal y que añadir un capítulo no altere directivas no editadas. |
| 5.7.3 — Guardado CUE | Escritura binaria atómica, detección de cambios externos, respaldo y lectura posterior integrados. | Ejecutar pruebas automatizadas y validación real de respaldo, escritura, lectura posterior y recuperación. |
| 5.7.4 — Tags de subsongs | Edición de los diez campos estándar mediante metadata.write, con destino físico/subsong exacto y preservación de tres fechas Windows, integrada. | Ejecutar pruebas y validar un CUE real en el host. Comprobar que una escritura rechazada no se reporte como exitosa y que las fechas se restauren/verifiquen. |
| 5.8 — CUESHEET FLAC CD-DA | Lectura y edición nativa, creación del primer CUESHEET y reemplazo de uno existente integrados. No-CD-DA permanece en solo lectura. | Ejecutar pruebas de CrayonShell y validación real de creación/reemplazo, metadatos, audio, seekpoints, padding, fechas y rollback. |
| 5.8.1 — Embeber pistas de CUE externo | Selección de TRACK, construcción del CUESHEET parcial, confirmación y conexión con Bridge integradas. | Validar selección parcial, renumeración, tiempos, pregap y preservación en archivos de prueba. No implica cortar ni reescribir el audio. |
| 5.9 — Matroska/MKV | Pendiente de implementación de escritura. La lectura disponible no equivale a edición. | Implementar mediante MKVToolNix, preservando el XML completo y los nodos/atributos no modificados. |
| 5.10 — MP4/MOV | Pendiente de implementación de escritura. La lectura disponible no equivale a edición. | Implementar mediante GPAC/MP4Box solo para variantes donde se pruebe la preservación de streams, señalización y contenido. |
| 5.11 — Integración | Pendiente. | Integrar flujos, estados, progreso, recuperación, reproducción, selección/foco y pruebas por formato y arquitectura. |

### 3. Trabajo pendiente al reanudar

**Bloque A — Reactivar de forma controlada el acceso**

1. Retirar la suspensión de la interfaz solo por indicación del usuario.
2. Rehabilitar el comando de menú y su manejador sin cambiar el contrato de selección de fila, ruta, handle, índice y subsong.
3. Comprobar que el diálogo se abre únicamente para la fila contextual válida y nunca inspecciona implícitamente la pista en reproducción.
4. Verificar que las fuentes CUE ambiguas continúan bloqueadas para escritura.

**Bloque B — Cerrar 5.7 CUE externo**

1. Ejecutar las pruebas de cueDocument, cueEditorModel, cuePersistence y cueSubsongMetadata.
2. Validar un CUE real con UTF-8 y otro con codificación heredada Windows-1252; comprobar BOM, líneas no editadas, directivas desconocidas, INDEX 00/01 y tiempos MM:SS:FF.
3. Probar **Añadir capítulo** con y sin índices previos, números TRACK consecutivos, INDEX 01 válido, orden temporal y validación del documento completo antes de guardar.
4. Verificar que el respaldo conserva los bytes originales y que la escritura atómica se relee y compara byte por byte.
5. Editar tags de un subsong real y comprobar el índice 1-based, la ruta FILE correcta y CreationTime, LastAccessTime y LastWriteTime antes/después. ChangeTime no se considera restaurable.
6. Probar errores: cambio externo durante el borrador, fallo de escritura, lectura posterior distinta, metadata no soportada y fallo de restauración de fechas.

**Bloque C — Cerrar 5.8 CUESHEET FLAC y embeber selección**

1. Ejecutar las pruebas JavaScript añadidas a CrayonShell, incluidas cueEmbedding y windowsFileMetadata.
2. Obtener CI verde para la cabeza vigente de la PR #27.
3. Probar con archivos de laboratorio CD-DA de 44,1 kHz, 16 bits, mono o estéreo y duración válida:
   - FLAC sin CUESHEET: crear el primer bloque.
   - FLAC con CUESHEET CD-DA: reemplazar el bloque existente.
   - CUE externo con varias pistas en un mismo FILE: embeber una pista y después un subconjunto no contiguo.
   - CUESHEET no CD-DA: confirmar que permanece en solo lectura.
4. Comprobar que la selección de pistas se limita al FILE que coincide exactamente con el FLAC físico; CUE ambiguos, múltiples FILE o índices fuera de duración deben bloquearse.
5. Comparar antes/después el hash del audio, STREAMINFO, tags, artwork, SEEKTABLE, bloques PADDING y las tres fechas Windows. Inyectar o provocar un fallo controlado para comprobar rollback y conservación del archivo de recuperación.
6. Verificar reproducción, cambio de subsongs, selección y seek tras una creación/reemplazo.
7. Mantener la regla funcional: embeber únicamente escribe marcadores de capítulos; no recorta, divide ni reescribe el audio. El audio de pistas omitidas permanece en el intervalo correspondiente de la pista seleccionada anterior.

**Bloque D — Implementar 5.9 y 5.10**

- Matroska: diseñar la transformación sobre el XML completo de capítulos; conservar UIDs, ediciones, flags, idiomas, jerarquías y elementos no modificados; editar una copia temporal, validar y comparar antes de sustituir el archivo.
- MP4/MOV: definir una matriz de compatibilidad de variantes; usar MP4Box en una salida temporal; comparar streams, duración, metadatos y contenido. Si no se demuestra preservación para una variante, mantener escritura deshabilitada para ella.
- Ambos formatos: usar operaciones tipadas del Bridge, no comandos ni argumentos de shell enviados desde JavaScript; respaldar, releer, verificar y conservar recuperación ante estado incierto.

**Bloque E — Integración 5.11**

- Unificar estados de lectura, borrador, validación, guardado, verificación, error y recuperación.
- Actualizar la vista y resolver de nuevo handles/subsongs después de toda modificación estructural.
- Conservar selección y foco; restaurar reproducción por identidad y tiempo absoluto, y esperar canSeek: true antes de restaurar posición.
- Probar cancelación solo antes de iniciar una escritura; una modificación de contenedor ya iniciada no debe interrumpirse de manera que lo corrompa.
- Ejecutar la matriz final de pruebas x86/x64 y formatos admitidos.

### 4. Estado conocido de CI y ramas al suspender

- **CrayonShell PR #27:** cabeza conocida e9b1f67119036005ac4ed96921e961a6aae1cd21. Las pruebas correspondientes están añadidas, pero no se habían ejecutado y no había un resultado CI confirmado para esa cabeza. Este SHA es una referencia histórica; se debe consultar el HEAD real antes de reanudar.
- **Bridge PR #3:** cabeza conocida dc92a879105465071ed87d49eeb8da3a829ffa6e. El código de creación/reemplazo de CUESHEET y protección de padding quedó cubierto por GitHub Actions [run #49026297089](https://github.com/mhz698a/foo_crayonshell_bridge/actions/runs/49026297089), ejecutado sobre 54829e66ddc1bb8c295208c19a91d062017b1f24. La cabeza posterior dc92a87 fue un cambio de README. La CI del Bridge no sustituye la prueba de integración en foobar2000/WebView2.
- Las PR #27 y #3 siguen siendo las ramas de referencia del trabajo existente. Al reanudar, revisar sus cabezas, estado de CI y dependencias antes de hacer commits. No crear PR nuevas, no cambiar a main, no resetear ni rebasar ramas como parte de la reanudación.

### 5. Requisitos previos para continuar

1. Indicación explícita del usuario para levantar la pausa y definir cuál bloque se retoma primero.
2. Revisión de las cabezas actuales de CrayonShell PR #27 y Bridge PR #3, y del estado de sus dependencias.
3. Bridge instalado en el host y versión/API compatibles con la implementación de CUESHEET; verificar conexión local, autenticación, descriptor y disponibilidad de las operaciones. Después de reiniciar el Bridge, volver a verificar las herramientas externas.
4. metaflac instalado, ruta configurada y versión/arquitectura verificadas antes de habilitar las operaciones FLAC. MKVToolNix y GPAC/MP4Box se verificarán únicamente al iniciar sus respectivas subetapas.
5. Archivos de laboratorio y respaldos controlados: CUE externo, FLAC CD-DA con y sin CUESHEET, CUE multi-TRACK, y muestras MKV/MP4 para las etapas futuras. No usar la biblioteca principal como primer banco de pruebas.
6. Ejecutar pruebas unitarias, CI de cada arquitectura y validación en el foobar2000/WebView2 realmente instalado. Registrar por separado qué está cubierto por pruebas automatizadas y qué se comprobó en el host.

**Criterio para declarar reanudado:** el diálogo vuelve a estar disponible solo después de que el usuario lo autorice. **Criterio para declarar estable el editor:** pruebas automatizadas y CI aprobadas, operaciones reales verificadas en el host, preservación comprobada, reproducción/playlist reconciliadas y rollback probado. Hasta entonces el subsistema se considera código integrado pero no validado para uso real.

---

## 10. Secuencia de implementación de la Etapa 5

| Orden | Subetapa | Entregable |
|---|---|---|
| 5.1–5.4 | Selección, renombrados y acciones múltiples | Integración descrita en las secciones anteriores; continúan sus criterios de validación correspondientes. |
| 5.5 | Cut/Paste múltiple | Completada e integrada; el usuario confirmó la prueba funcional en foobar2000/WebView2. |
| 5.6 | Detección y lectura de capítulos | Cerrada y aceptada como estable por el usuario; las incidencias FLAC futuras se revisarán cuando se reproduzcan con un archivo real. |
| 5.7 | CUE externo y tags CUE | 5.7.1 parser, 5.7.2 editor visual, 5.7.3 guardado transaccional y 5.7.4 tags de subsongs con preservación de fechas integrados; ejecución de pruebas y validación en el host pendientes. |
| 5.0 transversal | Soporte nativo de procesos | Administrador de trabajos, allowlist/verificación de cuatro herramientas y UI de configuración/verificación integrados en código; CI x86/x64 y prueba en host pendientes. La PR #3 del Bridge está apilada sobre su PR #2 de identidad de volumen. |
| 5.8 | CUESHEET FLAC | Lectura/edición CD-DA, creación del primer bloque y embeber desde un subconjunto de pistas CUE externo; preservación de bloques, seekpoints, padding, fechas y rollback. |
| 5.9 | Capítulos Matroska | MKVToolNix, XML completo, ediciones/jerarquías, reemplazo seguro y validación. |
| 5.10 | Capítulos MP4/MOV | GPAC/MP4Box, preservación de señalización y salida temporal validada. |
| 5.11 | Integración y estabilización | Pruebas por formato, x86/x64, reproducción, actualización de playlist y recuperación ante fallos/interrupciones. |

Cada subetapa se mantendrá en la misma PR/branch activa mientras este siga siendo el trabajo de la migración. No se crearán PR adicionales por iniciativa propia.

## 11. Criterios de aceptación

### Selección y acciones múltiples

- Ctrl y Shift producen selección idéntica en UI y foobar2000.
- Abrir el menú sobre una fila ya seleccionada no destruye la selección.
- Repeticiones de una misma pista permanecen en las operaciones de copia.
- Una alteración de playlist/contentVersion no dirige una acción hacia filas distintas.
- Copy Filenames conserva la convención sin extensión y Copy Filenames with Enumeration no modifica archivos.

### Metadatos masivos

- Los valores mixtos nunca se interpretan como campos vacíos.
- Un campo sin cambios no se escribe.
- Una operación multivalor conserva orden y duplicados.
- Cada escritura espera su evento final y produce un resultado por pista/subsong.
- Un archivo con varias filas subsong no recibe escrituras concurrentes que compitan sobre el mismo contenedor.
- Las fechas se restauran una vez por archivo físico y se verifican.

### Renombrado de canción y subcarpeta

- F2 abre el `RenameFileDialog` existente para la fila enfocada; no renombra todos los elementos seleccionados.
- F2 no interviene cuando hay un diálogo abierto, el usuario está escribiendo en un campo editable o no existe una pista local enfocada.
- F2 conserva simultáneamente las reservas de atajos existentes, incluido Ctrl+P, y solo funciona con la ventana CrayonShell activa.
- Renombrar un archivo con varios subsongs cambia el archivo físico una sola vez y reconcilia todas sus filas lógicas.
- Al restaurar la reproducción, se elige la fila por índice del reproductor y path/subsong. Si el índice no está disponible, solo se acepta una coincidencia única; ante filas duplicadas ambiguas se cancela antes de detener o renombrar.
- El menú **Renombrar Subcarpeta** aparece solo en la columna Subfolders.
- Una etiqueta de subcarpeta repetida en varios años obliga a elegir una ruta concreta antes de renombrar; nunca renombra todos los directorios del mismo nombre.
- El diálogo Tradicional permite renombrar sin depender de los mapas Verbose y permanece como método predeterminado.
- El modo Verbose muestra una etiqueta descriptiva para cada identificador abreviado, pero al guardar escribe el identificador real, nunca la etiqueta descriptiva.
- El modo Verbose precarga correctamente el identificador y sufijo existentes; al confirmar conserva el prefijo numérico y permite modificar el sufijo opcional.
- El análisis de nombres reconoce primero el identificador más largo; un identificador desconocido no selecciona ni escribe silenciosamente el primer elemento del catálogo.
- El diálogo muestra un selector explícito Architecture/Business; solo ofrece mapas JSON cargados y validados junto a `infrastructure.json`. No adivina el tipo. Si no hay mapas válidos, Verbose se deshabilita y Tradicional sigue disponible.
- Se prueban al menos los mapas architecture y business, la conservación de prefijos, identificadores con prefijos similares, sufijos vacíos/con texto y nombres no reconocidos.
- El renombrado de una subcarpeta cambia el directorio completo, no los nombres de sus archivos ni su enumeración.
- Tras renombrar, ReFacets, Media Library y playlist vuelven a resolver la ruta nueva; la selección queda en la subcarpeta renombrada.
- Si un archivo de la subcarpeta está reproduciéndose, se restaura su reproducción por la nueva ruta y subsong, no por el índice antiguo.
- Si el mismo path/subsong aparece en varias filas, se usa el índice exacto del reproductor; sin índice y con más de una coincidencia, se cancela sin adivinar qué fila debe reanudarse.
- Antes del cambio físico se persiste un manifiesto JSON atómico en `%profile%\\CrayonShell\\FolderRenameTransactions`, con rutas, identidad ReFacets, inventario descendiente, playlist/subsongs, selección, foco y estado de reproducción.
- El manifiesto registra los estados `prepared`, `renamed`, `completed`, `rolling-back`, `rolled-back`, `cancelled` y `recovery-required`; no se marca `rolled-back` hasta verificar playlist, selección y foco.
- Si `file.rename` devuelve un resultado ambiguo, se comprueba el estado físico de origen y destino. Si no se puede determinar, se conserva un manifiesto `recovery-required` y no se reanuda una pista cuya ruta sea incierta.
- Un fallo después del cambio físico intenta rollback del directorio; si no se puede, queda un manifiesto recuperable con las rutas, el árbol de archivos/directorios y el detalle de los errores original y de rollback.
- Se rechaza un componente de más de 255 caracteres o una ruta de destino superior a 259 caracteres antes de llamar a `sdk.file.rename`.

### Cut/Paste masivo
- Solo se aceptan rutas nativas de Windows obtenidas mediante APIs/datos del host; rutas no resueltas y URI no se convierten ni se usan para mover.
- El lote se bloquea antes de comenzar si algún origen, referencia o GUID de volumen no puede verificarse.
- No se permite mover entre volúmenes y no hay sobrescritura.
- Un archivo físico seleccionado mediante varias filas se mueve una sola vez; todas sus referencias deben poder reconciliarse.
- CUE externos con dependencias ambiguas quedan bloqueados.
- Los movimientos son secuenciales. Al primer fallo se detiene el lote, se conservan los movimientos ya completados y se informa qué quedó pendiente. No hay rollback masivo automático.
- Cut Selection vive solo en la sesión; no modifica configuración, temas, fondos ni otros datos persistentes.
- La pista activa solo se detiene cuando uno de sus archivos realmente será modificado y solo se restaura seek después de confirmar `canSeek: true`.

### Capítulos y subsongs

- Leer y guardar sin cambios un archivo de prueba no modifica su estructura.
- CUE conserva encoding/BOM, líneas, directivas no editadas, INDEX 00/01, gaps y referencias FILE.
- FLAC conserva tags, imágenes, seek table y bloques no relacionados al cambiar CUESHEET.
- MKV conserva todas las ediciones, flags, UIDs, capítulos anidados e idiomas no modificados.
- MP4/MOV conserva streams y contenido multimedia; si no se demuestra, la escritura está deshabilitada.
- El subsong reproducido se reasigna por identidad/tiempo absoluto; nunca por el antiguo índice sin validación.
- Cualquier error de escritura/verificación permite rollback o genera un estado de recuperación explícito.

## 12. Fuera del alcance inicial

- Edición masiva de artwork.
- Newgrounds masivo y consultas de red por selección.
- Transcodificación o corte físico de audio/vídeo.
- Movimiento entre volúmenes.
- Movimiento de CUE multi-archivo o paquetes con referencias no resolubles.
- Edición genérica de subsongs de decodificadores que no exponen un escritor.
- Escritura MP4/MOV para variantes que no superen las pruebas de preservación.
- Cancelación forzada de un proceso que ya está modificando el archivo.
- Cambios en el motor actual de enumeración para tratar los capítulos como archivos independientes.

## 13. Riesgos y puertas de compatibilidad

| Riesgo | Resolución |
|---|---|
| Foobar2000 puede cambiar handles y subsongs después de editar capítulos. | Releer playlist completa y reconciliar por fuente, UID y timeline. |
| Un subsong no tiene archivo físico individual. | Separar identidad de pista lógica e identidad de contenedor. |
| CUE con varias referencias FILE puede romperse al mover una parte. | Bloquear ese movimiento masivo hasta contar con una operación de paquete. |
| Codificación CUE no identificable. | No reescribir sin pérdida; permitir solo lectura o conversión explícita. |
| MKVToolNix reemplaza el árbol completo de capítulos. | Mantener el XML completo y preservar todos los nodos que no se cambian. |
| GPAC puede reescribir la estructura del MP4. | Salida temporal y comparación de todos los streams; deshabilitar si no se puede verificar. |
| Procesos largos no tienen resultado final consultable con una simple llamada a shell.spawn. | Usar el administrador de trabajos del Bridge, no esperar indefinidamente desde React. |
| Diferentes versiones de herramientas pueden variar. | Registrar versión, verificar capacidades y probar versiones soportadas. |

## 14. Referencias técnicas

### CrayonShell y foo-webview-sdk

- [foo-webview-sdk 2.2.0 — file namespace (rename/list/getInfo)](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/file.ts)
- [foo-webview-sdk 2.2.0 — file rename parameters](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/types/generated/params.ts)
- [foo-webview-sdk 2.2.0 — keyboard namespace](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/keyboard.ts)
- [CrayonShell — RenameFileDialog](https://github.com/mhz698a/fb2k-CrayonShell/blob/docs/numhand-migration-stage0-roadmap/src/components/RenameFileDialog.jsx)
- [CrayonShell — ReFacetsPanel](https://github.com/mhz698a/fb2k-CrayonShell/blob/docs/numhand-migration-stage0-roadmap/src/components/refacets/ReFacetsPanel.jsx)
- [CrayonShell — useLibraryFacets](https://github.com/mhz698a/fb2k-CrayonShell/blob/docs/numhand-migration-stage0-roadmap/src/hooks/useLibraryFacets.js)
- [foo-webview-sdk 2.2.0 — metadata namespace](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/metadata.ts)
- [foo-webview-sdk 2.2.0 — playlist namespace](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/playlist.ts)
- [foo-webview-sdk 2.2.0 — file namespace](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/file.ts)
- [foo-webview-sdk 2.2.0 — media namespace](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/media.ts)
- [foo-webview-sdk 2.2.0 — parameters](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/types/generated/params.ts)
- [foo-webview-sdk 2.3.0 — file namespace y helpers binarios](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.3.0/sdk/src/bridge/namespaces/file.ts)
- [foo-webview-sdk 2.3.0 — parámetros de escritura atómica](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.3.0/sdk/src/types/generated/params.ts)
- [foo-webview-sdk 2.3.0 — contrato de file.write y file.exists](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.3.0/docs/vitepress/api/file.md)
- [foo-webview-sdk 2.2.0 — response and event types](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/types/generated/events.ts)
- [foo_crayonshell_bridge — API HTTP v1](https://github.com/mhz698a/foo_crayonshell_bridge/blob/main/docs/http-api-v1.md)

### NumHand — diálogo Verbose de subcarpetas

- [NumHand — implementación de `VerboseRenameDialog` y parser de nombres](https://github.com/mhz698a/NumHand/blob/main/pyutils/verbose_folders.py)
- [NumHand — uso del diálogo en el renombrado de subcarpetas](https://github.com/mhz698a/NumHand/blob/main/sub_controller.py)
- [NumHand — mapa descriptivo architecture](https://github.com/mhz698a/NumHand/blob/main/__structure__/verbose_architecture.json)
- [NumHand — mapa descriptivo business](https://github.com/mhz698a/NumHand/blob/main/__structure__/verbose_business.json)

### CUE y FLAC

- [GNU ccd2cue — CUE sheet format](https://www.gnu.org/software/ccd2cue/manual/ccd2cue.html)
- [libodraw — CUE sheet format reference](https://github.com/libyal/libodraw/blob/main/documentation/CUE%20sheet%20format.asciidoc)
- [FLAC — metaflac documentation](https://github.com/flac-website/flac-website/blob/main/documentation_tools_metaflac.md)
- [FLAC — CUESHEET metadata and command-line source](https://github.com/xiph/flac/blob/master/src/metaflac/usage.c)

### Matroska y MP4

- [MKVToolNix — mkvextract](https://mkvtoolnix.download/doc/mkvextract.html)
- [MKVToolNix — mkvpropedit](https://mkvtoolnix.download/doc/mkvpropedit.html)
- [MKVToolNix — Matroska chapter XML](https://mkvtoolnix.download/doc/mkvmerge.html)
- [GPAC — MP4Box general options](https://wiki.gpac.io/MP4Box/mp4box-gen-opts/)
- [GPAC — MP4Box import options](https://wiki.gpac.io/MP4Box/mp4box-import-opts/)
- [GPAC — MP4Box chapter export options](https://www.dev.wiki.gpac.io/MP4Box/mp4box-dump-opts/)

---

**Resultado esperado de la Etapa 4:** un contrato aprobado y suficientemente detallado para implementar la Etapa 5 por subetapas, sin decisiones pendientes sobre selección, operaciones masivas, identidad de subsongs, formatos de capítulo, motores de escritura, recuperación y validación.
