# Migración de NumHand a CrayonShell

## Roadmap de implementación de NumHand — Etapas 0 a 6

**Proyecto:** fb2k-CrayonShell  
**Fecha:** 8 de diciembre de 2026  
**Estado:** Las capacidades previas y parte de la Etapa 5 están integradas en la PR #27. Por decisión del usuario del 12 de diciembre de 2026, el subsistema de inspección y edición de capítulos queda temporalmente suspendido: el diálogo debe permanecer oculto y deshabilitado, sin eliminar el código ya integrado. La Etapa 5.5 está probada; la 5.6 está aceptada como estable; 5.7 y 5.8 conservan código integrado con validación pendiente; 5.9–5.11 siguen pendientes. El detalle de trabajo faltante y requisitos de reanudación está en [Pausa temporal y plan de reanudación](./numhand-migration-stage4-stage5-design.md#pausa-temporal-y-plan-de-reanudación).  
**Alcance inicial:** documentación y contratos de diseño; la implementación se está realizando incrementalmente en la misma PR #27.

---

## 1. Objetivo

Consolidar en CrayonShell las herramientas de administración de archivos y metadatos que actualmente resuelve NumHand. La migración trasladará la lógica funcional útil, no la interfaz ni la arquitectura PyQt6 de NumHand. Las operaciones deberán integrarse con React, foo-webview-sdk, foobar2000 y los servicios nativos existentes.

Resultados buscados:

- Renombrar y mover archivos desde la playlist y la Media Library.
- Conservar reproducción, posición, selección y foco cuando una operación afecte a la pista activa.
- Administrar metadatos y artwork desde el panel de propiedades.
- Incorporar herramientas contextuales por año, subcarpeta y canción.
- Reutilizar las mismas reglas para operaciones individuales y masivas.
- Marcar NumHand como obsoleto al completar la migración, manteniéndolo como referencia histórica.

## 2. Arquitectura y repositorios

| Repositorio | Responsabilidad |
|---|---|
| mhz698a/fb2k-CrayonShell | Interfaz, coordinación, playlist, propiedades y Auto Presets. |
| mhz698a/foo_crayonshell_bridge | Servicio nativo para tamaño, fechas e identidad física del volumen (API añadida en la versión 0.1.3, PR #2). |
| mhz698a/foo_crayonshell_windows_bridge | Integración de Windows Color y Taskbar Tint. Mantener independiente de la administración multimedia. |
| mhz698a/NumHand | Referencia funcional para enumeración, movimiento, metadatos, utilidades de texto, Newgrounds y SMB. |

No se necesita crear otro repositorio.

### 2.1 Reutilización del SDK

CrayonShell fija foo-webview-sdk 2.2.0. Esa versión ya dispone de:

| Necesidad | API del SDK | Uso |
|---|---|---|
| Renombrado | file.rename | Renombrado dentro de la carpeta. |
| Movimiento en el mismo volumen | file.move | Solo después de comparar los GUID de volumen de origen y destino mediante el Windows Bridge. |
| Movimiento asíncrono por lotes | file.moveAsync | No usar para esta operación: el SDK puede copiar y eliminar el origen entre volúmenes. |
| Lectura de tags | metadata.read / metadata.readBatch | Panel de propiedades. |
| Escritura de tags | metadata.write / metadata.writeBatch | Escritura individual y masiva mediante foobar2000. |
| Artwork incrustado | metadata.embedArtwork | Escritura cuando el formato y el componente lo permitan. |
| Consulta de artwork | artwork.getAvailableTypes y APIs de lectura | Front Cover, Back Cover, Disc, Icon y Artist. |

Las operaciones de metadata son asíncronas. El despacho inicial no significa que el archivo ya se haya escrito. El resultado final debe obtenerse mediante metadata:writeComplete y asociarse con cada archivo.

file.moveAsync puede copiar y eliminar el origen cuando el destino está en otro volumen. Esto contradice la regla de no permitir movimientos entre unidades. CrayonShell debe validar la identidad física de ambos volúmenes antes de despachar el movimiento y rechazarlo cuando sean distintos o no se pueda comprobar la identidad.

file.getInfo en SDK 2.2.0 no proporciona un identificador de volumen. Para cubrir esa carencia, foo_crayonshell_bridge 0.1.3 añade una consulta nativa Windows, de solo lectura, que obtiene el GUID de volumen de una pista resuelta por foobar2000. La comparación no depende de letras de unidad y contempla puntos de montaje. Cut/Paste permanece bloqueado si no se pueden obtener ambos GUIDs.

### 2.2 Responsabilidad del Bridge de archivos

foo_crayonshell_bridge implementa un servicio local autenticado y de loopback para consultar tamaño y fechas, escribir CreationTime, LastAccessTime y LastWriteTime y, desde la versión 0.1.3 en la PR #2, consultar el GUID de volumen de una pista existente. ChangeTime se puede leer, pero no escribir. Las consultas resuelven la pista mediante el gestor de playlists de foobar2000 y no aceptan rutas arbitrarias suministradas por JavaScript.

No se duplicarán en el Bridge operaciones que ya estén cubiertas por el SDK. Solo se añadirá capacidad nativa cuando exista una necesidad real no cubierta, como la consulta de identidad de volumen.

### 2.3 Seguridad de rutas y operaciones

- El origen se resolverá mediante handles/rutas obtenidos de foobar2000.
- El destino de Paste deberá corresponder a una carpeta de Media Library.
- El SDK comprobará existencia y escritura de las rutas finales. El Bridge resuelve las identidades de volumen desde filas de playlist, sin aceptar rutas arbitrarias.
- No se concatenarán rutas dentro de comandos de shell.
- Los tokens del Bridge permanecerán en memoria y nunca se escribirán en logs.
- No se editarán directamente bases de datos internas de foobar2000.

## 3. Especificación de la Etapa 0

### 3.1 Enumeración de archivos

**Formato reconocido en la primera implementación:** prefijo al inicio del nombre con número, punto y espacio: `1. `, `01. ` o `001. `. El ancho debe ser uniforme en todos los archivos del conjunto. Se reconocen uno, dos o tres dígitos; formatos de cuatro o más dígitos, prefijos malformados y anchos mezclados bloquean las acciones destructivas. Los números duplicados sin saltos siguen bloqueando Regenerar; cuando también existen saltos reales, Regenerar puede reconstruir la secuencia completa según el orden actual de la playlist y corregir simultáneamente los duplicados.

Reglas:

1. El análisis parte de la carpeta del archivo sobre el que se abrió el menú contextual. Solo se consideran archivos locales de esa misma carpeta que estén presentes en la playlist actual.
2. Se agrupan rutas físicas repetidas para no renombrar dos veces el mismo archivo. Si una ruta representa subsongs o una entrada CUE, se excluye; si la carpeta queda incompleta por esa causa, se bloquean las acciones hasta definir la actualización segura de sus referencias.
3. **Crear enumeración** solo está disponible si todos los archivos candidatos carecen de prefijos numéricos reconocibles o malformados. Asigna números en el orden actual de la playlist y calcula ancho de uno, dos o tres dígitos según la cantidad.
4. **Aplicar enumeración** solo está disponible cuando el usuario modificó el orden de los archivos de esa misma carpeta, todos los archivos ya tienen un prefijo válido con el mismo ancho y el orden actual difiere del orden original registrado para esa carpeta. Asigna la secuencia según el orden manual actual y conserva ese ancho. Reordenar archivos de otra carpeta no habilita esta acción.
5. **Regenerar enumeración** está disponible cuando los archivos numerados comparten formato/ancho y se cumple al menos una condición: (a) la secuencia tiene saltos reales, aunque no haya archivos nuevos sin numeración; o (b) hay archivos nuevos sin prefijo al final de la playlist, aunque la secuencia numerada no tenga saltos. Los saltos se calculan con los números únicos ordenados, por lo que un número duplicado no oculta otros números faltantes. Si hay saltos y además números duplicados, Regenerar reconstruye toda la secuencia según el orden actual de la playlist y corrige ambos problemas en una sola operación. Los números duplicados sin saltos siguen bloqueando la acción. Si hay archivos nuevos sin prefijo finales, se numeran al final; los archivos sin prefijo intercalados entre numerados siguen bloqueando la acción. Conserva el ancho existente.

**Revisión manual de duplicados:** cuando dos o más archivos de la misma carpeta comparten el mismo prefijo numérico, el menú contextual muestra **Buscar Enumerados Duplicados**. El diálogo agrupa los archivos por número y muestra los nombres y rutas completas; es una herramienta informativa, no renombra archivos. El usuario corrige los duplicados manualmente.
6. **Quitar enumeración** solo está disponible cuando todos los archivos tienen el prefijo válido y el mismo ancho. Elimina únicamente ese prefijo inicial; no altera el resto del nombre.
7. Los archivos auxiliares, carátulas, subtítulos y documentos no se incorporan por compartir el mismo nombre base. La extensión original siempre se conserva.
8. Los cuatro comandos utilizarán un único motor transaccional de renombrado. No habrá cuatro rutas independientes para renombrar. Antes de comenzar, la vista previa muestra una confirmación propia de CrayonShell (sin `window.confirm` de WebView2); elegir «No» cierra solo la confirmación y mantiene abierta la vista previa con la misma propuesta.

**Regla global de interfaz:** ningún flujo de CrayonShell debe usar `window.alert`, `window.confirm`, `window.prompt` ni sus equivalentes globales. Las confirmaciones, entradas y avisos interactivos deben renderizarse como componentes propios dentro de la aplicación. Esta regla se aplica a todos los módulos y se verifica automáticamente en `npm test`.
9. Antes de ejecutar, una vista previa identificará cada archivo afectado y mostrará nombre actual y destino. Las filas afectadas se marcan en la playlist con el color de acento translúcido, además del aviso superior. Se bloquearán colisiones, rutas inválidas y conjuntos ambiguos.
10. Si hay más de 999 candidatos, la primera versión bloquea la operación. No se ampliará silenciosamente a cuatro dígitos sin acordar esa convención.


**Edición manual del orden de playlist:**
- El cursor permanece normal al pasar sobre una fila; al mantener el botón presionado muestra el cursor de arrastre y cambia a estado de arrastre durante el movimiento.
- Cada cambio de posición resalta las filas cuya posición difiere de la línea base con un fondo de acento translúcido.
- Cambiar la posición de una canción dentro de la playlist no muestra el diálogo de numeración.
- **Revertir Cambios** restaura el orden exacto de la playlist guardado antes del primer movimiento manual; no revierte nombres de archivo.
- La línea base se actualiza después de confirmar una operación de enumeración o descartar los cambios al navegar.

**Renombrado individual:** si el archivo ya tiene un prefijo válido, el diálogo conservará ese prefijo y permitirá editar el nombre base. Renombrar una pista no renumerará el resto de la carpeta.

**Movimiento entre subcarpetas (Cut/Paste):** antes de mover un archivo que tenga un prefijo numérico reconocido, se pregunta si se conserva el prefijo o se quita. Conservar mantiene el nombre; quitar elimina el prefijo únicamente del archivo trasladado y no renumera el resto de la carpeta origen ni la de destino. El destino se valida antes de ejecutar el movimiento.

**Colisiones y recuperación:** los cambios de secuencia se harán en dos fases: primero nombres temporales únicos en la misma carpeta y después nombres finales. Se registrarán los pasos completados para revertir errores recuperables.

### 3.2 Renombrado

- Conservar automáticamente la extensión original.
- Rechazar nombres vacíos, caracteres no permitidos, rutas, puntos finales y destinos duplicados.
- Renombrar dentro de la carpeta actual; Rename File no será una operación de movimiento.
- Recuperar la fila mediante identidad estable de la pista.
- Actualizar foobar2000 y la playlist mediante APIs/eventos soportados.
- Actualizar el caption desde la fuente existente de Now Playing, no construirlo manualmente.

### 3.3 Movimiento y Cut/Paste

- Cut mantiene la canción visible y marca su fila con borde discontinuo.
- El estado vive a nivel de aplicación/sesión para sobrevivir a la navegación entre Years y Subfolders. Se limpia al completar, cancelar o invalidar la operación. En la primera versión no persistirá entre reinicios.
- Paste sobre una canción usa su carpeta contenedora como destino.
- Solo se permiten destinos dentro de Media Library; no se permite pegar en la carpeta de origen.
- Solo se permiten movimientos dentro del mismo volumen físico. Si no se puede comprobar, se rechaza la operación.
- La ejecución usa file.move únicamente después de validar que los GUID de volumen de origen y destino sean iguales. No se usa file.moveAsync porque su fallback entre volúmenes copia y elimina el origen.
- El plan de renumeración de origen y destino se calculará antes de mover y usará nombres temporales.
- Se informarán resultados por archivo; un lote parcial no se mostrará como éxito total.

### 3.4 Estado de reproducción y continuidad

Antes de operar sobre la pista activa, guardar:

- Estado real: reproduciendo, pausada o detenida.
- Identidad estable de pista: handle y ruta.
- Playlist GUID e índice como respaldo.
- Posición temporal.
- Selección y foco.

Reglas:

1. Si la pista activa no forma parte de la operación, no interrumpir la reproducción.
2. Si la operación modifica la pista activa, detenerla cuando sea necesario liberar el archivo y esperar a que foobar2000 confirme el estado detenido.
3. Al finalizar, localizarla mediante ruta nativa de Windows, subsong e identidad de fila; volver a resolver el índice después de sincronizar la playlist o revertirla. No sustituir una fila no identificada por la primera fila del archivo. No se consumen ni convierten URI; las operaciones requieren rutas nativas obtenidas mediante las APIs del host.
4. Reanudar solo si originalmente estaba reproduciéndose. Mantener pausada si estaba pausada y detenida si estaba detenida.
5. Restaurar selección y foco por identidad estable; el índice será el último recurso.
6. Ante un error, no dejar a foobar2000 intentando reproducir una ruta inexistente.

### 3.5 Etiquetas y metadatos

Campos normalizados de NumHand: Title, Artist, Album, Year, Date, Track, Disc, Genre y Comment.

| Campo de interfaz | Tag canónico propuesto |
|---|---|
| Title | TITLE |
| Artist | ARTIST |
| Album | ALBUM |
| Year / Date | DATE; Date no vacío prevalece sobre Year |
| Track | TRACKNUMBER |
| Disc | DISCNUMBER |
| Genre | GENRE |
| Comment | COMMENT |

Conservar valores múltiples cuando el formato los soporte. No dividir automáticamente por coma o punto y coma. El marcador visual de valores múltiples nunca se escribirá en el archivo.

**Backend preferido:** metadata.write y metadata.writeBatch de foo-webview-sdk 2.2.0. El resultado final llega mediante metadata:writeComplete. Se aprovechará el escritor del componente de entrada de foobar2000, sin introducir Mutagen ni una segunda implementación paralela.

**Restaurar** significa descartar los cambios aún no aplicados y volver a mostrar los valores leídos del archivo. No deshace modificaciones ya aplicadas.

### 3.6 Compatibilidad de formatos

NumHand declara soporte para MP3, MP4, M4A y M4V. No incluye MKV en su lista de extensiones admitidas.

CrayonShell necesita contemplar MP3, MP4, M4A y MKV. Se utilizará el escritor nativo de foobar2000 mediante el SDK, validando capacidades reales del componente de entrada por formato y campo. MKV no se considerará compatible con escritura solo por poder reproducirse. Los campos no soportados aparecerán como no disponibles y no se forzará una escritura que pueda eliminar tags no relacionados.

El panel distinguirá campo vacío, campo no soportado, error de lectura y valor no uniforme en selección múltiple.

### 3.7 Artwork

Se contemplan Front Cover, Back Cover, Disc, Icon y Artist.

- Reutilizar las APIs existentes para consultar tipos y leer imágenes.
- Utilizar metadata.embedArtwork y APIs correspondientes para escribir o retirar artwork cuando el formato lo soporte.
- Distinguir imágenes externas de artwork incrustado.
- Copy Artwork requiere comprobar cómo copiar bytes de imagen al portapapeles en el WebView2 integrado; copiar una ruta o URL no equivale a copiar la imagen.

### 3.8 Fechas

Utilizar nombres inequívocos de Windows:

| Nombre | Significado | Restaurable |
|---|---|---|
| creationTime | Windows CreationTime | Sí |
| lastAccessTime | Windows LastAccessTime | Sí |
| lastWriteTime | Windows LastWriteTime (mtime) | Sí |
| changeTime | Windows ChangeTime / cambio NTFS | No |

SetFileTime permite establecer CreationTime, LastAccessTime y LastWriteTime; no ofrece un parámetro para establecer ChangeTime. La preservación garantizada se limitará a esas tres marcas.

Antes de escribir tags o artwork, guardar las tres marcas; después, restaurarlas mediante el Bridge y verificar los valores leídos de vuelta. La restauración de LastAccessTime puede depender de la semántica y resolución del sistema de archivos.

### 3.9 Newgrounds y utilidades de texto

Se migrará la consulta de información por ID: título, artista, ID y URL original. No se migrará el descargador de audio de NumHand.

- Ejecutar HTTP fuera del hilo de UI, con timeout, cancelación y manejo de errores.
- Permitir complementar Comment con un bloque identificable que contenga título, artista, ID y URL, sin duplicarlo.
- Open Original Webpage abre el enlace del ID.
- Google Search compone las variantes solicitadas con codificación URL.
- Implementar como transformaciones reutilizables la limpieza de guion bajo/guion, mayúsculas/minúsculas, tipo oración, nombre propio, sufijo (η), envío de selección a otros campos, fecha y metadatos Newgrounds.
- Conservar Cut/Copy/Paste del control y agregar las utilidades sin sustituir el menú nativo.

### 3.10 SMB

NumHand contiene smb_year_dialog.pyw, basado en WindowsShareManager, con comprobación de estado, acceso de lectura, acceso total y desconexión.

Years deberá abrir la herramienta existente para la carpeta del año, sin duplicar innecesariamente el motor SMB. La Etapa 0 identificará la herramienta heredada de la ActivityBar CUI, su ruta/configuración y contrato de argumentos.

La compartición no será silenciosa. El diálogo mostrará recurso y permisos efectivos, exigirá confirmación para modificarlos y distinguirá lectura de acceso total. No se asignará Everyone con acceso total por defecto. Se documentarán requisitos de permisos y fallos por privilegios insuficientes.

## 4. Ruta completa de implementación

### Etapa 0 — Preparación y diseño técnico

- Cerrar reglas de enumeración, nombres temporales, colisiones y recuperación.
- Definir contratos de Rename, Cut/Paste y movimiento.
- Resolver una comprobación fiable del volumen físico.
- Definir el coordinador de reproducción, posición, selección y foco.
- Mapear campos normalizados a tags de foobar2000.
- Confirmar metadatos y artwork por formato, especialmente MKV.
- Definir preservación de CreationTime, LastAccessTime y LastWriteTime; ChangeTime solo lectura.
- Identificar herramienta SMB heredada y su configuración.
- Definir consulta Newgrounds y transformaciones de texto.

**Entregable:** especificación técnica aprobada para iniciar Etapa 1 sin decisiones estructurales pendientes.

### Etapa 1 — Interfaz y herramientas contextuales

1. Mostrar el tema actual en Windows Color Auto-Presets.
2. Abrir Background Library desde el menú contextual de ajustes. La biblioteca admite importar imágenes desde archivos y desde el portapapeles; la importación del portapapeles acepta PNG, JPEG y WebP y aplica los mismos límites de validación que la importación por archivo.
3. Añadir al panel de propiedades visor de Artwork y selector Front Cover, Back Cover, Disc, Icon y Artist.
4. Añadir Compartir con SMB al menú de Years.
5. Añadir Asignar Tema, Asignar Fondo y Asignar DSP al menú de Subfolders.
6. Crear el menú contextual de canciones: Play, Open Containing Folder, Copy, Copy Artwork, Cut, Paste, Set Theme, Set Background, Rename File, Newgrounds, Google Search y Properties. En Copy, **Filename** copia el nombre sin extensión; **Copy All Filenames** y **Copy All Paths** copian todas las filas de la playlist activa, respetando exactamente su orden actual y conservando entradas repetidas. Cada fila se separa con un salto de línea. Estas opciones permiten inspeccionar la secuencia completa; el análisis de enumeración continúa delimitado por la carpeta del archivo contextual. La Biblioteca de imágenes de fondo muestra una miniatura a la izquierda de cada archivo y mantiene su lista desplazable verticalmente.
7. Añadir Open Recycle Bin a crayonshell-titlebar-menu-actions.

### Etapa 2 — Administración individual de archivos

**Estado de implementación:** código incorporado a la PR #27. El commit `80f22d2c454bb368b13340b4f442cd7c393f77a7` pasó CI: 490 pruebas unitarias aprobadas (0 fallidas) y compilación de producción correcta. Validación interactiva en foobar2000/WebView2 pendiente.

1. [x] Activar Rename File con validación y preservación de reproducción. El plan conserva el nombre editado. Al reanudar, el flujo espera a que `playTrack` cargue la ruta y el subsong nuevos y a que el SDK indique `canSeek: true` antes de restaurar la posición.
2. [x] Activar Cut/Paste con marca visual persistente al navegar entre facetas.
3. [x] Implementar movimiento dentro de Media Library con verificación de GUID de volumen.
4. [x] Actualizar playlist, Media Library, selección y foco; conservar/reanudar reproducción cuando la pista activa se modifica. La operación consulta el estado y la pista actuales del SDK, espera la liberación del archivo y puede reanudar desde la ruta nueva cuando ya no está disponible la fila temporal original de Library Viewer Selection. La prueba del usuario confirmó que Cut/Paste durante reproducción recupera la posición correctamente.
5. [x] Retirar Google Searcher Song y Abrir Origen en Newgrounds de ActivityBar; quedan integrados al menú contextual de playlist.
6. [x] Retirar del menú NumHand extras las acciones sustituidas Open Recycle Bin, Connect Current Year to SMB y Explore Folder of current song.
7. [x] Incorporar etiquetas en Properties en modo lectura; Aplicar/Restaurar siguen deshabilitados hasta Etapa 3.

**Title Formatting de playlist:** el año se obtiene del primer directorio de cuatro dígitos dentro de la ruta relativa a `externalTools.internalBasePath` (raíz configurada de Yearbook). La extracción usa la ruta de la pista (`absolutePath` o `path`), admite letras de unidad y subcarpetas variables, y no depende de `%length%` ni de posiciones fijas de caracteres. Si la ruta no pertenece a la raíz configurada o no contiene un directorio de año, no se inventa `00.`: simplemente no se antepone un año. El nombre de archivo y los marcadores de video siguen evaluándose mediante Title Formatting nativo. La expresión independiente del titlebar no forma parte de esta corrección.

**Dependencia:** Cut/Paste requiere instalar foo_crayonshell_bridge 0.1.3 o posterior con la API de volumen de la PR #2. La operación bloquea el movimiento cuando no se puede confirmar que ambos GUIDs coinciden.

### Etapa 3 — Etiquetas individuales

**Estado:** en implementación. La edición de etiquetas, las utilidades de texto, Newgrounds y las operaciones de artwork están incorporadas a la PR #27, con estas correcciones en curso:
- **Utilidades de texto:** se abren con clic derecho directamente sobre cada campo. Si hay texto seleccionado, las transformaciones actúan únicamente sobre esa selección; si no hay selección, actúan sobre todo el campo.
- **Newgrounds:** la consulta se cachea por ID. Desde Title se carga el título con su sufijo `(ID:)`; desde Artist se carga el artista en su campo. No se añade un bloque agregado a Comment.
- **Copy Artwork:** el portapapeles recibe bytes PNG como imagen, no un fragmento HTML. Las opciones de cada tipo se deshabilitan cuando la pista no contiene ese artwork.
- **Enumeración de archivos:** implementada, estabilizada y confirmada funcionalmente por el usuario. El formato reconocido admite uno, dos o tres dígitos seguidos de punto y espacio.

1. [x] **Enumeración de archivos:** Drag and Drop, detección de cambios, confirmación de descarte en ReFacets/Spotlight, análisis por carpeta, vista previa, validación de nombres/destinos, resaltado de filas, búsqueda manual de duplicados, motor transaccional de dos fases, manifiesto, rollback, recuperación, sincronización de playlist/Media Library y diálogo de progreso están implementados. La reproducción se detiene y restaura con ruta nativa, subsong y fila verificados. Después del renombrado, las referencias afectadas se localizan en una instantánea completa y estable de la playlist por ruta de origen/destino y subsong; no se reutilizan índices anteriores que puedan apuntar a canciones ajenas si foobar2000 reindexa filas. El rollback vuelve a reconciliar solo las referencias que sigan apuntando a destinos de la transacción, y la pista activa conserva su handle como identidad adicional al índice. Validación funcional final confirmada por el usuario; enumeración implementada y estabilizada.
2. [x] Habilitar edición de Title, Artist, Album, Album Artist, Date/Year, Track, Disc, Genre, Composer y Comment en Properties.
3. [x] Incorporar utilidades de texto de NumHand: limpiar guiones y guiones bajos, formato oración, minúsculas, mayúsculas, Title Case, sufijo `(η)`, enviar selección a otros campos, añadir ID a Title y convertir fecha.
4. [x] Incorporar Newgrounds: abrir la página de un ID numérico y obtener Title/Artist para añadir el bloque original de metadatos a Comment. Los datos se añaden al borrador; el usuario debe pulsar Aplicar para escribirlos.
5. [x parcial] Artwork: importar desde archivo o portapapeles, exportar, copiar al portapapeles, incrustar, guardar como imagen externa o ambos, y eliminar imagen incrustada. La eliminación no borra imágenes externas de la carpeta.
6. [x parcial] Antes de modificar artwork incrustado se capturan CreationTime, LastAccessTime y LastWriteTime; después se restauran mediante el Bridge y se espera verificación. Guardar solo una imagen externa no cambia las fechas del archivo de audio. ChangeTime permanece de solo lectura.
7. [x] La escritura de etiquetas utiliza `metadata.write` y espera `metadata:writeComplete`; la aceptación de la solicitud no se trata como confirmación de escritura. La escritura de artwork usa las APIs de metadata del SDK 2.2.0.

**Comportamiento del editor:** se usa una línea por valor en los campos multivalor; comas y punto y coma se conservan literalmente. Comment admite saltos de línea como un solo valor. La consulta Newgrounds se aplica separadamente a Title o Artist según el campo contextual; no compone un bloque agregado en Comment. Aplicar escribe únicamente campos modificados. Restaurar descarta solo cambios no aplicados.

**Validación automática:** la revisión `fbbddfc4c59a4928c5c5fe806853c9e2de64d5dc` pasó GitHub Actions [Build CrayonShell #884](https://github.com/mhz698a/fb2k-CrayonShell/actions/runs/48237567245): 522 pruebas aprobadas, 0 fallidas, y compilación de producción correcta.

**Pendiente de validación en el host:** probar escritura y lectura real con foobar2000/WebView2, confirmar el comportamiento de copia/pegado de imágenes según los permisos de Clipboard API y validar compatibilidad por formato, incluidos MKV y WAV con texto no ASCII. La capacidad de reproducción de un formato no demuestra que su contenedor permita editar etiquetas o artwork.

### Etapa 4 — Diseño de la Etapa 5: operaciones masivas, renombrado y capítulos/subsongs

**Estado:** especificación funcional y técnica ampliada en [numhand-migration-stage4-stage5-design.md](./numhand-migration-stage4-stage5-design.md). No introduce todavía cambios funcionales.

La Etapa 4 define el alcance y los contratos de la Etapa 5:

1. Selección múltiple nativa en playlist: clic, Ctrl+clic y Shift+clic; selección preservada al abrir el menú contextual.
2. Atajo F2 para renombrar la canción enfocada, reutilizando `RenameFileDialog` y el motor individual existente; F2 no ejecuta un renombrado masivo.
3. Menú contextual de Subfolders en ReFacets con **Renombrar Subcarpeta**. Se conserva el renombrado Tradicional y se añade **Verbose** como opción semántica basada en NumHand: selector de etiquetas descriptivas que conserva el identificador abreviado real y permite un sufijo libre. Una faceta agregada debe resolverse a una única ruta física antes de renombrar.
4. Menú múltiple: Copy Paths, Copy Filenames, Copy Filenames with Enumeration y Cut Selection.
5. Edición masiva de metadatos: valores comunes/mixtos, limpieza, transformaciones, restauración del borrador y confirmación por pista/subsong.
6. Movimiento masivo: prevalidación, GUID de volumen, colisiones, prefijos de enumeración, manifiesto, rollback y resultado por archivo.
7. Reproducción durante lotes y renombrados de directorio: detener solo cuando se modifica el archivo activo, reconciliar identidad/ruta y restaurar seek después de confirmar `canSeek: true`.
8. Editor de estructura: CUE externo, CUESHEET embebido en FLAC, capítulos Matroska/MKV y capítulos MP4/MOV.
9. Separación entre editar tags de un subsong y editar la estructura temporal que crea los capítulos.
10. Arquitectura de procesos nativos, preservación de fechas, recuperación y compatibilidad x86/x64.

**Decisiones técnicas principales:** usar el SDK 2.2.0 para selección, tags, `file.rename` de archivos/directorios y `file.list` recursivo para inventariar los descendientes de una subcarpeta; reutilizar el motor de renombrado de canción; usar `file.read/write` binario y atómico para CUE externo; `metaflac` para CUESHEET FLAC; MKVToolNix para XML de capítulos Matroska; GPAC/MP4Box para capítulos MP4/MOV, condicionado a pruebas de preservación. Los procesos largos requerirán un administrador de trabajos verificables en el `foo_crayonshell_bridge` existente. No se creará un repositorio nuevo.

**Decisiones del diálogo de subcarpeta:** Tradicional será el método predeterminado y seguirá permitiendo introducir el nombre manualmente. Verbose será una opción adicional que reproduce el diálogo real de NumHand (`pyutils/verbose_folders.py`): un selector muestra etiquetas descriptivas, pero conserva el identificador abreviado como dato real; un campo independiente permite editar el sufijo. Al guardar se reconstruye el nombre con el prefijo numérico original, el identificador abreviado y el sufijo, sin escribir la etiqueta larga en el nombre físico. Los mapas `verbose_architecture.json` y `verbose_business.json` se guardarán junto a `infrastructure.json` en `%profile%\\CrayonShell\\data`; sus rutas se derivarán del directorio de ese archivo. Como la infraestructura actual no declara el tipo de esquema, el diálogo ofrecerá un selector explícito Architecture/Business y solo habilitará mapas cargados y validados; no copiará la constante fija de NumHand ni adivinará el tipo. Si no hay ningún mapa válido, Verbose quedará deshabilitado y Tradicional seguirá disponible. La etiqueta agregada de ReFacets tampoco se tomará como identidad: cuando el mismo nombre aparezca bajo varios años, el usuario elegirá una ruta concreta y no se renombrarán coincidencias en bloque.

**Límites de seguridad:** no mover CUE multi-archivo con referencias ambiguas; no renombrar subcarpetas a partir de una etiqueta ambigua; no editar subsongs genéricamente; no reescribir MP4/MOV si no se puede verificar que sus streams y contenido se preservan; no usar el índice de subsong anterior como identidad después de cambiar capítulos.

**Entregable:** contrato aprobado para implementar la Etapa 5 por subetapas, con selección, renombrado F2, renombrado de subcarpetas, operaciones masivas, matriz de formatos, herramientas, transacciones, recuperación y criterios de aceptación.

### Etapa 5 — Operaciones masivas, renombrado y edición de capítulos/subsongs

**Estado de ejecución:** iniciada dentro de esta PR/branch. 5.1–5.4 permanecen integradas según el estado documentado en sus apartados. **5.5 Cut/Paste múltiple está terminada y probada funcionalmente por el usuario.** La enumeración de archivos también está implementada y estabilizada. **5.6 está cerrada y aceptada como estable por el usuario.** La falta de una muestra FLAC local no bloquea el cierre; cualquier incidencia futura se revisará cuando pueda reproducirse con un archivo real. **5.7 está iniciada** con la base del parser CUE sin pérdida; el editor y el guardado seguro continúan en las siguientes subetapas.

| Subetapa | Estado actual |
|---|---|
| 5.1 Selección múltiple y F2 | Código integrado; pendiente CI completa y validación en el host. |
| 5.2 Renombrado de subcarpetas | Diálogo, mapas Verbose, transacción y manifiesto persistente integrados; pendiente CI y validación en el host. |
| 5.3 Acciones de copia múltiple | Copy Paths, Copy Filenames y Copy Filenames with Enumeration integradas con snapshot de selección; pendiente CI y prueba en foobar2000/WebView2. |
| 5.4 Edición masiva de metadatos | Diálogo, lectura por lotes, valores mixtos, transformaciones, escritura por subsong, eventos de resultado y preservación de fechas por archivo integrados; pendiente CI y prueba en foobar2000/WebView2. |
| 5.5 Cut/Paste múltiple | Completada e integrada; el usuario confirmó la prueba funcional en foobar2000/WebView2. |
| 5.6 Detección y lectura de capítulos | Cerrada y aceptada como estable. Incluye el visor de solo lectura, lectura MP3 ID3v2.3/2.4 y la inspección de fuentes disponibles. El comportamiento FLAC actual queda aceptado sin requerir una muestra local; cualquier incidencia observada se tratará posteriormente. |
| 5.7 CUE externo y tags CUE | 5.7.1 parser sin pérdida, 5.7.2 editor visual, 5.7.3 guardado transaccional y 5.7.4 tags de subsongs con preservación de fechas integrados. Pruebas y validación en foobar2000/WebView2 pendientes. |
| 5.0 Soporte nativo de procesos | Bridge PR #3: CI Win32/x64, suites nativas y paquete multi-arquitectura aprobados en el run [#48925469222](https://github.com/mhz698a/foo_crayonshell_bridge/actions/runs/48925469222). CrayonShell: rutas, verificación, registro vivo y cancelación en cola integrados; pruebas JS añadidas pero no ejecutadas. Validación en foobar2000/WebView2 pendiente. |
| 5.8 CUESHEET FLAC | Pendiente; depende de la verificación de metaflac y del adaptador de operaciones tipadas del Bridge. |
| 5.9 Capítulos Matroska | Pendiente. |
| 5.10 Capítulos MP4/MOV | Pendiente. |
| 5.11 Integración y estabilización | Pendiente. |

La secuencia continúa desde 5.6, ya cerrada por decisión del usuario, y desarrolla 5.0 en paralelo con las subetapas que no dependen de herramientas externas:

1. **5.7 — CUE externo:** parser/serializador sin pérdida, editor visual, guardado transaccional y edición de tags de subsongs ya integrados. El guardado CUE conserva bytes originales, detecta cambios externos, genera respaldo verificado y sustituye mediante escritura binaria atómica del SDK 2.3.0. La edición de tags usa metadata.readRaw/metadata.write sobre el subsong exacto; captura CreationTime, LastAccessTime y LastWriteTime antes de escribir y espera la restauración/verificación del Bridge tras metadata:writeComplete. Si las fechas no pueden capturarse, bloquea la escritura; si no pueden restaurarse, muestra el fallo sin informar éxito completo. Pruebas y validación real todavía pendientes. El CUE externo no requiere el administrador de procesos.
2. **5.0 transversal — Bridge:** implementar y validar el administrador de procesos y la verificación de herramientas. El Bridge tiene ya el allowlist de metaflac, MKVToolNix y GPAC/MP4Box, comprobación de ruta, identidad, versión y arquitectura, trabajos asíncronos, consulta de estado, timeout y cancelación solo en cola. CrayonShell conserva las cuatro rutas y la última ruta verificada en la configuración local; ofrece **Guardar y verificar**, muestra el registro vivo del Bridge y permite cancelar una verificación que todavía está en cola. Solo muestra una herramienta como verificada cuando la ruta actual coincide con la última ruta verificada localmente. La integración está en foo_crayonshell_bridge PR #3, apilada sobre la PR #2 de identidad de volumen. El CI nativo Win32/x64 del Bridge terminó correctamente: compilaron el componente y ambas suites, y se empaquetó/subió el artefacto multi-arquitectura ([run #48925469222](https://github.com/mhz698a/foo_crayonshell_bridge/actions/runs/48925469222)). Las pruebas automatizadas de CrayonShell se añadieron pero no se han ejecutado; la validación dentro de foobar2000/WebView2 sigue pendiente. La operación conectada en 5.0 es la verificación de versión; las operaciones de edición por formato se añadirán como adaptadores tipados en las etapas 5.8–5.10.
3. **5.8 — CUESHEET FLAC:** usar metaflac mediante el administrador del Bridge, preservar bloques y seekpoints, conservar las tres fechas Windows y ejecutar rollback verificable.
4. **5.9 — Matroska/MKV:** editar el XML completo mediante MKVToolNix y validar ediciones y jerarquías.
5. **5.10 — MP4/MOV:** editar mediante GPAC/MP4Box solo para variantes que superen la validación de preservación.
6. **5.11 — Integración:** resultados por archivo, progreso, cancelación segura, reproducción, selección, foco y recuperación.

Cada operación se entregará por subetapa, con pruebas unitarias y validación en foobar2000/WebView2. Los archivos sin escritor compatible conservarán acceso de solo lectura. Las etapas 1–3 se reutilizan; no se reescriben los motores que ya están funcionando.

### Etapa 6 — Retiro de NumHand

**Estado: retirada de las integraciones de NumHand en CrayonShell aplicada; declaración de legado en el repositorio original preparada en PR #27 de NumHand; publicación final todavía pendiente.** El usuario confirmó que la migración funcional de NumHand a CrayonShell está completa.

1. [x] Completar el inventario de funciones migradas y excepciones deliberadas. La decisión de cierre funcional la confirmó el usuario.
2. [x] Actualizar la documentación técnica de migración y contratos de CrayonShell en este roadmap y en el documento de diseño de etapas 4–5. Actualizar el manual de usuario `README.MD` con el estado legado de NumHand, los campos nuevos de Properties, la personalización de líneas de playlist, la importación de temas desde portapapeles y la selección visual de fondos. También se documenta el selector con miniaturas del diálogo contextual `Asignar Fondo`, tanto para canciones como para subcarpetas.
3. [x] Retirar de CrayonShell las acciones ActivityBar `legacy.numhand.extrasMenu` y `legacy.launchNumHand`; retirar `numHandScript` del esquema de herramientas externas y del diálogo de configuración; eliminar las pruebas de esas rutas retiradas. La normalización de ActivityBar descarta esos IDs en perfiles guardados antiguos para que no reaparezcan. Se añadió prueba de regresión para esa depuración.
4. [x parcial] Añadir el aviso de obsolescencia al README de NumHand y preparar `LEGACY_RELEASE_NOTES.md` en la rama `docs/declare-numhand-legacy`. Se abrió [NumHand PR #27](https://github.com/mhz698a/NumHand/pull/27) como Draft. Falta revisar y fusionar esa PR.
5. [ ] Publicar la última versión con designación **Legacy**, tag y artefacto final. Las notas de publicación ya incluyen el checklist, pero esta conexión no permite crear GitHub Releases ni tags; la publicación sigue pendiente de una acción disponible en GitHub.
6. [x] Mantener NumHand como referencia histórica sin archivar el repositorio. No se archivará hasta verificar que no quedan dependencias externas o instalaciones que requieran el ejecutable independiente.

**Verificación de dependencias:** las rutas ejecutables de NumHand se retiraron del catálogo de acciones, la configuración y la interfaz de herramientas externas de CrayonShell. La rama actual de CrayonShell conserva los scripts de otras herramientas externas —FrameEtude, CatchEtude, AnuarySignature, SMB y GalleryAnuary—; no se retiraron porque no pertenecen a NumHand.

## 5. Contratos comunes

- **Fuente de verdad única:** foobar2000/Media Library y estado real del sistema de archivos.
- **Identidad estable:** handle/ruta primero; índice solo como respaldo.
- **No bloquear UI:** I/O de archivos y red fuera del hilo de interfaz.
- **Resultados explícitos:** no mostrar éxito antes de la confirmación final; admitir resultados parciales en lotes.
- **Recuperación:** cambios de nombre por fases temporales y registro de pasos reversibles.
- **Rutas confiables:** origen desde playlist/handles y destino desde Media Library.
- **No cruzar volúmenes:** rechazar si difieren o no se pueden verificar.
- **Reproducción intacta:** no reiniciar pistas previamente pausadas o detenidas.
- **Sin edición de bases internas:** usar interfaces soportadas de foobar2000.
- **Compatibilidad explícita:** no habilitar campos o artwork no soportados.

## 6. Entregables de la Etapa 0

1. Este documento como referencia maestra.
2. Matriz de correspondencia NumHand → CrayonShell.
3. Contrato de enumeración y movimiento.
4. Contrato de continuidad de reproducción y restauración de foco.
5. Mapa de tags y matriz de capacidades por formato.
6. Decisión sobre identidad de volumen y APIs SDK/Bridge.
7. Contrato de integración SMB y Newgrounds.
8. Lista de límites y decisiones bloqueadas hasta disponer de evidencia técnica.

No se resolverán por suposición estos puntos: escritura MKV, movimiento entre volúmenes, restauración de ChangeTime, éxito final de escrituras masivas por su mero despacho, sustitución de artwork externo al editar artwork incrustado ni acceso SMB total para Everyone por defecto.

## 7. Alcance de la PR inicial

Esta PR incorpora documentación y fija la ruta del trabajo. No incluye cambios en la interfaz, nuevas rutas HTTP, escritura de archivos, modificación de metadatos ni cambios en Windows Bridge.

- **Base:** main de mhz698a/fb2k-CrayonShell.
- **Rama:** docs/numhand-migration-stage0-roadmap.
- **Archivo:** docs/roadmap/numhand-migration-stage0.md.
- **Tipo:** documentación/diseño, sin cambios funcionales.

La implementación posterior podrá continuar en esta misma PR mientras siga siendo el trabajo activo de Etapa 0. No se crearán PRs adicionales por iniciativa propia.

## 8. Referencias

- [CrayonShell](https://github.com/mhz698a/fb2k-CrayonShell)
- [NumHand](https://github.com/mhz698a/NumHand)
- [NumHand — diálogo Verbose de subcarpetas](https://github.com/mhz698a/NumHand/blob/main/pyutils/verbose_folders.py)
- [NumHand — integración del diálogo en el renombrado](https://github.com/mhz698a/NumHand/blob/main/sub_controller.py)
- [NumHand — mapa Verbose architecture](https://github.com/mhz698a/NumHand/blob/main/__structure__/verbose_architecture.json)
- [NumHand — mapa Verbose business](https://github.com/mhz698a/NumHand/blob/main/__structure__/verbose_business.json)
- [foo_crayonshell_bridge](https://github.com/mhz698a/foo_crayonshell_bridge)
- [foo-webview-sdk 2.2.0 — changelog](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/CHANGELOG.md)
- [foo-webview-sdk 2.2.0 — file namespace](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/file.ts)
- [foo-webview-sdk 2.2.0 — metadata namespace](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/sdk/src/bridge/namespaces/metadata.ts)
- [foo_crayonshell_bridge — API HTTP v1](https://github.com/mhz698a/foo_crayonshell_bridge/blob/main/docs/http-api-v1.md)
- [Microsoft — SetFileTime](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-setfiletime)
