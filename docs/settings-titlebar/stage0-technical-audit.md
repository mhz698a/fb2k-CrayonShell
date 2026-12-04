# CrayonShell — auditoría técnica de Settings y Custom Titlebar

**Etapa:** 0 — Auditoría técnica  
**Fecha de auditoría:** 2026-11-28  
**Alcance:** inspección de repositorios, contratos de datos, configuración de rutas y compatibilidad del host.  
**Cambios de comportamiento:** ninguno. Este documento no introduce código de ejecución.

## 1. Repositorios y revisiones inspeccionadas

| Repositorio | Revisión inspeccionada | Uso |
|---|---|---|
| `mhz698a/fb2k-CrayonShell` | `main`, `eb085a213f5e0775aebbd96efd6ad1a59c1d4c34` | Aplicación, configuración y SDK bloqueado |
| `mhz698a/AnuarySignature-Structure` | `main`, `1ccd2e6fa3444ecf2b3cbfbd29bf49aa040b6abd` | Datos vigentes, infraestructura y definición de titlebar |
| `mhz698a/AnuarySignature` | `main` | Resolución del checkout local de Structure |
| `NereaFantasia/foo_ui_webview2` | release `v2.2.0` | Contrato de APIs y componentes de ventana |

El archivo `__structure__/foo_ui_cui_titlebar.txt` se agregó a `AnuarySignature-Structure/main` en el commit `1ccd2e6`, el 2026-11-28 a las 05:18 UTC.

El último cambio de contenido registrado para `__structure__/infrastructure.json` corresponde al commit `107e14e078b6203f64a37461cc54fe465117705e`, del 2026-11-24 a las 22:27 UTC. La definición de titlebar, por tanto, es más reciente que la última actualización observada del JSON. Ambos archivos se leen desde la revisión local de Structure cuando se implemente el resolver; no se tomarán estos snapshots de GitHub como datos de ejecución.

## 2. Fuente canónica de dominios y superdominios

### 2.1 Archivo seleccionado

Fuente principal:

`AnuarySignature-Structure/__structure__/infrastructure.json`

La raíz del documento es un arreglo. Cada elemento representa un superdominio y contiene:

- `super_id`: identificador del superdominio.
- `superdomain`: nombre actual del superdominio.
- `domains[]`: dominios subordinados.
- `connections[]`: relaciones entre periodos o dominios.

Cada entrada de `domains[]` contiene:

- `id`: identificador del dominio dentro de la infraestructura.
- `domain`: nombre actual.
- `range`: intervalo inclusivo expresado como `YYYY-YYYY`.
- `g-OS`: clasificación.
- `role`: función del dominio.

### 2.2 Snapshot observado

Los siguientes valores describen el contenido inspeccionado en esta revisión; no deben convertirse en constantes de CrayonShell.

| Superdominio | Dominio | Intervalo |
|---|---|---|
| `origines_de_natalia` | `paragénesis_de_amelia` | 1999–2003 |
| `origines_de_natalia` | `genesis_de_natalia` | 2004–2008 |
| `origines_de_natalia` | `hermandad_de_renata` | 2009–2011 |
| `recognitio_de_rachel` | `hermandad_de_paulina` | 2012–2014 |
| `recognitio_de_rachel` | `hermandad_de_rachel` | 2015–2018 |
| `recognitio_de_rachel` | `manifiesto_astroturquesa` | 2019–2022 |
| `redimere_de_dorothy` | `manifiesto_sobrescritor` | 2023–2025 |
| `redimere_de_dorothy` | `manifiesto_de_dorothy` | 2026–2028 |
| `redimere_de_dorothy` | `anadema_de_dolores` | 2029–2032 |

El dominio se resuelve buscando el año en los intervalos de `domains[]`. El superdominio se obtiene del elemento padre que contiene esa entrada. De esta manera, un cambio de nombre o de intervalo en Structure no requiere modificar el código de CrayonShell.

Las conexiones se conservan en el modelo normalizado si otros consumidores las necesitan, pero la definición actual de titlebar no las utiliza para seleccionar dominio o superdominio.

### 2.3 No usar domains.json como fuente principal

`__structure__/domains.json` también contiene intervalos y nombres relacionados, pero no coincide en todos los registros con `infrastructure.json`.

Ejemplos observados:

| Intervalo | `domains.json` | `infrastructure.json` |
|---|---|---|
| 1999–2003 | `concepcion_pregenesis` | `paragénesis_de_amelia` |
| 2019–2022 | `astroturquesa_celeste` | `manifiesto_astroturquesa` |
| 2023–2025 | `sobrescritor_de_anastasia` | `manifiesto_sobrescritor` |
| 2026–2028 | `lisset_audi_de_dorothy` | `manifiesto_de_dorothy` |
| 2029–2032 | `treinta_de_adriana` | `anadema_de_dolores` |

**Decisión:** `infrastructure.json` es la única fuente canónica del resolver de titlebar. No se combinarán ambos archivos ni se aplicará una prioridad implícita entre ellos.

## 3. Auditoría de foo_ui_cui_titlebar.txt

Archivo inspeccionado:

`AnuarySignature-Structure/__structure__/foo_ui_cui_titlebar.txt`

No es únicamente una plantilla de texto. Contiene expresiones de Title Formatting que implementan presentación y resolución.

### 3.1 Responsabilidades existentes

1. Extraer un año a partir de `%path%`.
2. Mostrar el nombre de archivo o los metadatos de la pista.
3. Identificar archivos de video MP4 y MKV.
4. Mostrar un título delimitado cuando la playlist contiene más de una pista.
5. Examinar el nombre de la carpeta contenedora mediante `$directory(%path%,1)`.
6. Interpretar marcadores de carpeta y resolver nombres de dominio y superdominio.
7. Añadir el indicador `LIVE` cuando hay una pista cargada.

Estas responsabilidades se deben conservar al migrar el comportamiento a JavaScript. No se ejecutará el archivo como código JavaScript ni se intentará interpretar todo Title Formatting mediante un evaluador genérico.

### 3.2 Marcadores identificados

El script reemplaza los siguientes sufijos de nombres de carpeta:

| Marcador | Identificador lógico |
|---|---|
| `_b.rt` / `b.rt` | `base.registrytheme` |
| `_d.rt` / `d.rt` | `domainbase.registrytheme` |
| `_s.rt` / `s.rt` | `superdomainbase.registrytheme` |
| `_b.r` / `b.r` | `base.registry` |
| `_d.r` / `d.r` | `domainbase.registry` |
| `_s.r` / `s.r` | `superdomainbase.registry` |
| `_b.t` / `b.t` | `base.theme` |
| `_d.t` / `d.t` | `domainbase.theme` |
| `_s.t` / `s.t` | `superdomainbase.theme` |

El script resuelve los tokens `domainbase` y `superdomainbase` a partir del año, mientras que `base.` se elimina en el resultado final. El futuro parser debe conservar la transformación y las variantes con y sin guion bajo.

No se encontraron ejemplos de todas las variantes de estos marcadores dentro del repositorio Structure. La auditoría confirma su presencia en la definición de titlebar, pero la interpretación visual final de cada carpeta deberá validarse contra nombres reales de la colección local.

### 3.3 Reglas rígidas que deben eliminarse

El script contiene límites de año y nombres escritos directamente en expresiones condicionales. Hay una discrepancia concreta:

- Para 1999–2003, el script cae en `genesis_de_natalia`.
- `infrastructure.json` identifica ese intervalo como `paragénesis_de_amelia`.

También asigna el último superdominio hasta 2033, mientras que el intervalo observado en infraestructura termina en 2032.

El resto de los nombres codificados coincide en gran medida con el snapshot actual, pero eso no justifica mantenerlos en el código.

**Decisión:** eliminar las tablas de nombres y límites codificados. El resolver seleccionará el intervalo mediante los datos actuales de `infrastructure.json`.

### 3.4 Extracción del año

La expresión actual usa:

`$substr(%path%,14,17)`

Esto depende de que la ruta tenga una longitud y una raíz concretas. No es compatible de forma fiable con otra letra de unidad, otra ubicación de Yearbook o una ruta UNC.

**Decisión propuesta:** usar la raíz `internalBasePath` de External Tools para obtener la ruta relativa de la pista. Cuando la pista esté dentro de esa raíz, el primer segmento relativo que cumpla el formato de año de cuatro dígitos será el año. Si no se puede obtener un año fiable, el resolver devolverá un estado sin resolver, no un dominio inventado.

La carpeta contenedora inmediata seguirá siendo la fuente para identificar los marcadores de carpeta que utiliza el script actual.

## 4. Rutas de Structure y External Tools

### 4.1 Resolución usada por AnuarySignature

En `AnuarySignature/engines/structure_paths.py` se encontró esta convención:

- Raíz local del checkout: `%LOCALAPPDATA%\AnuarySignature\Structure`.
- Directorio de datos: `%LOCALAPPDATA%\AnuarySignature\Structure\__structure__`.
- JSON: `infrastructure.json`.
- Definición de titlebar: `foo_ui_cui_titlebar.txt`.

La función `get_structure_file()` restringe el nombre del archivo a un nombre simple, evitando que el consumidor construya rutas arbitrarias dentro de `__structure__`.

### 4.2 Campos de External Tools en CrayonShell

La configuración actual contiene:

- `pythonExecutable`
- `frameEtudeScript`
- `catchEtudeScript`
- `anuarySignatureScript`
- `numHandScript`
- `smbYearScript`
- `galleryAnuaryScript`
- `internalBasePath`
- `recycleBinPath`

Observaciones:

- `anuarySignatureScript` identifica el script principal de AnuarySignature; no identifica por sí solo el checkout de Structure.
- `internalBasePath` está documentado como raíz de Yearbook Explorer. No debe reinterpretarse como raíz de Structure.
- No existe actualmente un campo específico para la ubicación del checkout local de `AnuarySignature-Structure`.

### 4.3 Integración recomendada

Agregar a la configuración existente de External Tools un campo:

`structureRepositoryPath`

Semántica: ruta absoluta a la raíz del checkout local de `AnuarySignature-Structure`. Desde ella se resuelven únicamente los dos archivos necesarios dentro de `__structure__`.

Se recomienda mantener el campo dentro del proveedor `external-tools` existente. Ese proveedor ya es dependiente del equipo y el sistema de respaldo global ya solicita confirmación explícita para importar configuraciones de rutas y ejecutables locales.

No se recomienda crear un proveedor de respaldo adicional ni introducir una ruta fija en el código.

### 4.4 Restricción de seguridad del host: lectura de LocalAppData

La API `file.read` de `foo_ui_webview2` utiliza el nivel de seguridad `Read`. La documentación de v2.2.0 indica que los paths se validan contra una política que, en la unidad del sistema, permite el perfil de foobar2000, temporales, OneDrive y directorios de usuario conocidos. No enumera `%LOCALAPPDATA%\AnuarySignature\Structure` como una ubicación permitida. Las unidades que no son la del sistema tienen una política de lectura más amplia.

Además, las variables documentadas de expansión de rutas incluyen `%profile%`, `%component%`, `%music%`, `%APPDATA%` y `%TEMP%`; no documentan `%LOCALAPPDATA%`.

Por tanto, no se puede asumir que un `file.read` directo al checkout predeterminado de AnuarySignature funcione. Debe probarse con el host real.

Opciones de implementación, sujetas a esa prueba:

1. Configurar el checkout de Structure en una ubicación que el host permita leer y proporcionar esa ubicación mediante `structureRepositoryPath`.
2. Si el checkout necesariamente permanece en LocalAppData, definir un mecanismo soportado para publicar/sincronizar una copia de solo lectura de los dos archivos en una ubicación autorizada, manteniendo `infrastructure.json` como fuente de verdad.

No se debe eludir PathSecurity mediante ejecución de comandos, ni consultar GitHub durante el funcionamiento normal de CrayonShell. El resolver debe leer la copia local actualizada por el flujo de sincronización de Structure.

## 5. Compatibilidad de foo_ui_webview2

### 5.1 Versión del SDK

El `package-lock.json` de CrayonShell resuelve `foo-webview-sdk` a la versión **2.2.0**. La auditoría contrastó las APIs con la documentación etiquetada `v2.2.0` de `foo_ui_webview2`.

Esto confirma que el SDK bloqueado documenta las capacidades necesarias. No demuestra por sí solo qué versión del componente nativo está instalada en la máquina del usuario; esa versión debe verificarse dentro de foobar2000.

### 5.2 APIs disponibles en v2.2.0

La documentación de esa release contiene:

| Necesidad | API |
|---|---|
| Detectar el modo de ejecución | `window.getMode()` / `fb.ui.getMode()` |
| Consultar estado y geometría de titlebar | `window.getTitlebarInfo()` |
| Consultar altura de titlebar | `window.getTitlebarHeight()` |
| Cambiar altura | `window.setTitlebarHeight()` |
| Minimizar | `window.minimize()` / `fb.ui.minimize()` |
| Maximizar/restaurar | `window.toggleMaximize()` / `fb.ui.toggleMaximize()` |
| Cerrar | `window.close()` / `fb.ui.close()` |
| Registrar área de arrastre | `window.setDragRegions()` |
| Excluir controles del arrastre | `window.setNoDragRegions()` |
| Habilitar Snap Layouts | `window.setMaximizeButtonRegion()` |
| Quitar marco nativo | `window.setFrameless()` |
| Seguir cambios del marco | `window:stateChanged` |

También están documentados los componentes `<fb-titlebar>` y `<fb-window-controls>`.

- `fb-titlebar` ofrece región de arrastre, maximización/restauración con doble clic y menú del sistema mediante clic derecho.
- `fb-window-controls` incluye minimizar, maximizar/restaurar y cerrar.
- Los elementos colocados en los slots de la titlebar no se incluyen en la región de arrastre.
- Para Windows 11, el host necesita registrar la región del botón de maximizar para ofrecer Snap Layouts.

### 5.3 Condición de ejecución

La documentación de v2.2.0 distingue:

| Modo | Alcance |
|---|---|
| Standalone | Control de la ventana principal |
| DUI | Solo el panel embebido |
| CUI | Solo el panel embebido |

Las operaciones de titlebar y ventana principal fallan en modo panel. No se debe implementar una titlebar que dependa de `window.*` mientras CrayonShell se ejecuta como panel de Columns UI.

**Decisión:** CustomTitlebar será un componente del Window Shell para Standalone. Al arrancar, CrayonShell consultará `window.getMode()` y solo inicializará los controles de ventana cuando el modo sea compatible. La transición fuera de Columns UI pertenece a la etapa de migración de interfaz, no a la auditoría ni al primer componente visual.

### 5.4 Separación respecto a FoobarMenuBar

CrayonShell ya tiene `FoobarMenuBar`, que administra los menús de la aplicación y comandos de foobar2000.

La nueva CustomTitlebar debe ser una fila de Window Shell independiente. No debe reemplazar ni absorber los menús existentes:

- CustomTitlebar: icono, caption resuelto y botones de ventana.
- FoobarMenuBar: menús y comandos de la aplicación.

## 6. Arquitectura de resolución propuesta

El servicio de resolución no debe depender de React ni de la titlebar visual.

Flujo propuesto:

1. Leer la ruta configurada en `externalTools.structureRepositoryPath`.
2. Resolver `__structure__/infrastructure.json` y `__structure__/foo_ui_cui_titlebar.txt`.
3. Validar presencia y contenido de ambos archivos.
4. Parsear la infraestructura y normalizar superdominios, dominios e intervalos.
5. Extraer el año a partir de la ruta de la pista respecto a `internalBasePath`.
6. Obtener el dominio por intervalo y el superdominio contenedor.
7. Interpretar los marcadores de la carpeta contenedora conforme a la definición de titlebar.
8. Construir un modelo de presentación sin rutas locales ni datos sin resolver.
9. Entregar el modelo a CustomTitlebar.

### Tolerancia a errores

- JSON ausente, ilegible o inválido: diagnóstico visible y titlebar operativa sin datos resueltos.
- Año no identificable: no mostrar un dominio ni superdominio inferidos.
- Intervalos superpuestos: marcar conflicto de datos; no elegir arbitrariamente.
- Dominio no encontrado: conservar el resto del caption y reportar el estado.
- Cambios de archivos durante una lectura: descartar el snapshot inválido y conservar el último snapshot válido.
- Nombres y rutas locales: no incluirlos en logs ni exportarlos como diagnósticos sin saneamiento.

La primera implementación puede releer los archivos en un evento controlado de actualización o cambio de pista. No debe leer ni parsear el JSON en cada render de React.

## 7. Pruebas requeridas para las siguientes etapas

### Unitarias

- Parseo de la lista de superdominios.
- Parseo de intervalos inclusivos.
- Resolución de los nueve intervalos del snapshot actual.
- Cambios de nombres sin modificar código.
- Rangos desconocidos, superpuestos o malformados.
- Extracción de año independiente de la letra de unidad.
- Normalización de rutas Windows y UNC.
- Resolución de todos los marcadores de carpeta listados en esta auditoría.
- Sustitución de los tokens `domainbase`, `superdomainbase` y `base.`.
- Fallback ante archivos ausentes o JSON inválido.

### Integración en foobar2000

- Confirmar que el host permite leer el directorio de Structure configurado.
- Confirmar que la versión instalada del componente soporta las APIs de ventana.
- Confirmar que `window.getMode()` devuelve `standalone` al usar la interfaz principal.
- Verificar minimizar, maximizar/restaurar, cerrar, arrastre, DPI y Snap Layouts.
- Verificar que CUI/DUI no intenta invocar operaciones de ventana incompatibles.

## 8. Hallazgos, decisiones y pendientes

| ID | Hallazgo | Resolución |
|---|---|---|
| AUD-01 | `infrastructure.json` contiene la jerarquía y los intervalos vigentes. | Usarlo como fuente canónica. |
| AUD-02 | `domains.json` contiene nombres distintos para algunos intervalos. | No utilizarlo para el resolver. |
| AUD-03 | La definición de titlebar tiene límites y nombres codificados. | Sustituirlos por resolución dinámica. |
| AUD-04 | El año se extrae por posiciones fijas de la ruta. | Resolverlo respecto a `internalBasePath`. |
| AUD-05 | External Tools no tiene la ruta del checkout Structure. | Incorporar `structureRepositoryPath` al proveedor `external-tools`. |
| AUD-06 | El checkout predeterminado de AnuarySignature está en LocalAppData. | Verificar la política Read antes de implementar el acceso. |
| AUD-07 | El SDK bloqueado es 2.2.0, pero la versión instalada del host no está demostrada por el repositorio. | Comprobación manual/runtime de la versión y capacidades. |
| AUD-08 | La titlebar requiere control de ventana principal. | Implementarla para Standalone y dejar la migración CUI para su etapa específica. |

### Fuera del alcance de esta auditoría

- No se modificó código de CrayonShell.
- No se modificó AnuarySignature ni AnuarySignature-Structure.
- No se ejecutó CrayonShell dentro de foobar2000.
- No se validó el path local real de Structure en el equipo.
- No se confirmó la versión instalada del componente nativo.
- No se implementó el parser ni el resolver.

## 9. Criterio de cierre de Etapa 0

La auditoría de repositorios, esquemas y APIs queda documentada. La etapa queda **técnicamente auditada, con dos comprobaciones de entorno pendientes**:

1. Validar el acceso de lectura al checkout local de Structure mediante el host instalado.
2. Confirmar la versión del componente nativo y ejecutar una comprobación de capacidades en Standalone.

Estas comprobaciones deben resolverse antes de dar por validado el acceso de datos y la titlebar en producción. No bloquean el diseño del parser ni de los servicios aislados que se pueden probar con fixtures.

## Referencias técnicas

- [CrayonShell](https://github.com/mhz698a/fb2k-CrayonShell)
- [AnuarySignature-Structure](https://github.com/mhz698a/AnuarySignature-Structure)
- [AnuarySignature — structure_paths.py](https://github.com/mhz698a/AnuarySignature/blob/main/engines/structure_paths.py)
- [foo_ui_webview2 v2.2.0 — Window API](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/api/window.md)
- [foo_ui_webview2 v2.2.0 — Window Components](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/components/window.md)
- [foo_ui_webview2 v2.2.0 — Run Modes](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/concepts/run-modes.md)
- [foo_ui_webview2 v2.2.0 — File API](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/api/file.md)
- [foo_ui_webview2 v2.2.0 — Permissions](https://github.com/NereaFantasia/foo_ui_webview2/blob/v2.2.0/docs/vitepress/reference/permissions.md)
