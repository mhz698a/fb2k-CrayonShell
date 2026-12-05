# Theme Engine — Etapa 8: contrato técnico, consolidación y extensión

## Alcance y fuente de verdad

El Theme Engine es la única fuente de tokens de presentación. Los contratos vigentes residen en estos módulos:

| Responsabilidad | Fuente canónica |
|---|---|
| Identidad y versión del archivo | `src/features/theme/themePresets.js` |
| Catálogo, tipos, categorías y valores predeterminados de tokens | `THEME_TOKEN_DEFINITIONS` en `themePresets.js` |
| Normalización, validación y migración | `normalizeThemeDefinition` en `themePresets.js` |
| Conversión de token a variable CSS y aplicación | `themeService.js` |
| Catálogo, persistencia y ciclo de vida | `themeService.js` |
| Resolución de reglas de tema | `themeAutoPresetSettings.js` y `themePresetResolver.js` |
| Contexto de reproducción compartido | `playbackTrackContext.js` |
| Preferencia del menú contextual | `coreUiSettings.js` |
| Estilos de componentes | `src/styles/main.css` |

No se deben introducir paletas independientes dentro de componentes. Los estilos nuevos deben consumir las variables `--cs-*` del Theme Engine. Los colores de Spectrum pueden conservar su configuración independiente solo cuando el usuario desactive explícitamente la sincronización con el tema.

## Contrato de tokens CSS

La versión actual contiene **122 tokens**: 81 tokens de color y 41 de tipografía, dimensiones, controles, forma, efectos y movimiento.

- `THEME_TOKEN_DEFINITIONS` define la clave, tipo, categoría y valor predeterminado.
- `THEME_TOKEN_KEYS` deriva la lista completa de claves y `THEME_COLOR_TOKEN_KEYS` deriva las claves cromáticas.
- `themeService.js` genera el nombre CSS a partir de la clave camelCase: por ejemplo, `activitybarBorder` se convierte en `--cs-activitybar-border`.
- `applyTheme` aplica las propiedades del esquema en la raíz del documento. Los componentes no deben mantener una segunda tabla de valores.
- `themeCss.test.js` comprueba la correspondencia entre esquema y declaraciones CSS. Al agregar un token debe actualizarse el esquema, la declaración CSS, los temas integrados/migración y la prueba que verifica la paridad.

La etapa 7 añadió 15 tokens cromáticos independientes para superficies de ReFacets y titlebar, menubar, seekbar, PlaybackBar, StatusBar, botones de ActivityBar, controles, volumen y diálogos, además de fondo y colores de barras de Spectrum. El total pasó de 107 a 122 sin eliminar las claves anteriores.

## Formato y compatibilidad de temas

La identidad del archivo es:

- `format`: `crayonshell-theme`
- `formatVersion`: `2`
- `id`: identificador corto validado; no admite rutas.
- `name` y `description`: metadatos del tema.
- `tokens`: objeto con las claves declaradas por `THEME_TOKEN_DEFINITIONS`.

`normalizeThemeDefinition` admite las versiones 1 y 2. Valida cada valor según el tipo declarado y rechaza claves desconocidas; no descarta silenciosamente tokens que no conoce. Los tokens nuevos son aditivos: si un archivo anterior no incluye una clave incorporada posteriormente, la normalización completa el valor con la migración cromática correspondiente o con el valor predeterminado del esquema. Los valores de color se normalizan a minúsculas.

La versión del formato solo debe incrementarse cuando cambie de forma incompatible la estructura o semántica del documento. Para una ampliación aditiva:
1. Añadir el token al esquema y a los valores predeterminados.
2. Definir un valor de migración que conserve razonablemente el aspecto de temas existentes.
3. Mantener la lectura de las versiones anteriores.
4. Agregar pruebas de carga/serialización para temas antiguos y nuevos.
5. Actualizar esta documentación y el manual.

No se debe renombrar ni reutilizar una clave existente con otro significado. Si una futura versión requiere eliminar o transformar una clave, debe conservarse una ruta de migración explícita desde cada versión soportada.

El exportador genera JSON UTF-8 mediante `serializeThemeDefinition`, con extensión `.json` y nombre `CrayonShell-Theme-<id>.json`. No hay recursos binarios externos en el contrato vigente, por lo que no se necesita un contenedor ZIP. La importación acepta JSON y conserva la lectura de ZIP anteriores que contienen `theme.json` en la raíz. Nunca sobrescribe un ID existente. Los temas integrados están protegidos contra modificación y eliminación.

## Persistencia y preferencia manual

Las claves persistentes principales son:

| Dato | Clave o ubicación |
|---|---|
| Archivos de temas personalizados | `%profile%\\CrayonShell\\themes\\<id>.json` |
| Último tema elegido manualmente y tema activo al reiniciar | `crayonshell.theme.active.v1` |
| Tema predeterminado del Theme Engine | `crayonshell.theme.default.v1` |
| Reglas Theme Auto-Presets | `crayonshell.theme.auto-preset.settings.v1` |
| Presentación del menú principal | `crayonshell.menu.presentation.v1` |

`preferredThemeId` representa la última selección manual y se inicializa desde el valor persistido de `crayonshell.theme.active.v1`. Una aplicación automática llama a `applyTheme(id, { persist: false })`: cambia el tema visual efectivo, pero no sobrescribe la preferencia. El tema predeterminado configurado se mantiene en una clave separada.

Al detenerse la reproducción, al reproducir un stream o cuando ninguna regla coincide, Theme Auto-Presets recupera la preferencia manual. Si esa referencia dejó de existir, utiliza el tema predeterminado configurado y, como último respaldo, el tema integrado `default`. Los cambios automáticos no cambian el estado DSP.

## Contrato de Theme Auto-Presets

La configuración versión 1 contiene:

- `enabled`: habilitación global.
- `trackRules`: reglas para una ruta absoluta de canción.
- `folderRules`: reglas para carpetas contenedoras.
- Cada regla: `id`, `path`, `themeId`, `enabled` y `priority` (entero limitado a -1000…1000).

La resolución se realiza en este orden:

1. Coincidencia exacta de canción habilitada; entre reglas equivalentes gana la prioridad mayor.
2. Carpeta contenedora coincidente más profunda; la prioridad numérica desempata reglas del mismo nivel.
3. Preferencia manual persistida.
4. Tema predeterminado del Theme Engine si la preferencia manual no está disponible.

Las rutas comparables son rutas locales absolutas Windows con unidad o UNC. Se normalizan separadores y mayúsculas. Las URI `file://` se convierten a ruta Windows. Streams, rutas relativas y rutas vacías no producen coincidencias de archivo.

## Separación respecto a DSP Auto Presets

Theme Auto-Presets y DSP Auto Presets conservan configuración, normalizador, resolver, controlador y estado independientes. Comparten únicamente el contexto de reproducción. El contexto publica cambios reales de pista y detención; pausar o reanudar la misma pista no vuelve a ejecutar las reglas. Las excepciones en un consumidor no deben interrumpir al otro.

El tema automático solo modifica tokens visuales. DSP Auto Presets solo cambia la cadena DSP mediante las APIs del host. Ninguna regla de tema debe activar o borrar DSP y ninguna regla DSP debe cambiar el tema.

## Incorporar un componente compatible con temas

1. Identificar los aspectos visuales que deben responder a la selección: fondo, texto, borde, estado hover/activo/deshabilitado, tipografía, tamaño y foco.
2. Reutilizar un token existente cuando su semántica coincida. No crear tokens duplicados con nombres propios del componente si ya existe un token de propósito general adecuado.
3. Si falta una propiedad global, añadir una definición tipada en `THEME_TOKEN_DEFINITIONS`, su valor predeterminado y su correspondiente propiedad `--cs-*`.
4. Declarar la variable en `:root` dentro de `main.css` y utilizarla con `var(--cs-...)` en el selector del componente. Mantener las reglas responsive y los estilos estructurales no relacionados con el tema.
5. Definir valores coherentes para los temas integrados y una migración para temas personalizados guardados anteriormente.
6. Si el componente dibuja mediante canvas/SVG o mantiene valores en memoria, suscribirse al snapshot del Theme Engine y redibujar sin reconstruir paneles ni alterar reproducción, foco o selección.
7. Agregar pruebas de token, aplicación, migración y contraste/estados interactivos. Ejecutar `npm test` y `npm run build`.

Los estilos estructurales (display, grid, flujo, scroll y layout) pueden permanecer en CSS del componente. Los valores de presentación deben venir de tokens, no de una paleta local.

## Límites del host y modos de ejecución

| Entorno | Menú contextual | Titlebar propia y controles de ventana |
|---|---|---|
| Standalone con APIs de ventana disponibles | El icono `crayonshell-titlebar-mark` abre el árbol nativo; la barra de menús se oculta en modo contextual. | Disponible mediante APIs de `fb.ui`; incluye minimizar, maximizar/restaurar y cerrar. |
| CUI | El disparador del menú contextual permanece en la barra principal. | No se invocan APIs de ventana principal. |
| DUI | El disparador del menú contextual permanece en la barra principal. | No se invocan APIs de ventana principal. |
| Navegador externo/Vite sin puente del host | La interfaz se puede inspeccionar; los comandos nativos no están disponibles. | No se puede controlar la ventana de foobar2000. |

CustomTitlebar solo se inicializa cuando `fb.ui.getMode()` confirma `standalone` y las APIs requeridas existen. Si el host no las proporciona, conserva el marco nativo. CUI/DUI son paneles embebidos: no deben llamar a `setFrameless`, `setTitlebarHeight`, `minimize`, `toggleMaximize` ni `close` para la ventana principal.

En Standalone, la marca actúa como botón del menú contextual cuando el modo contextual está habilitado. Las acciones rápidas se alinean verticalmente con los controles de ventana. El caption se renderiza como un único nodo de texto, generado en el orden año, nombre de archivo, clasificación y, para archivos de video, `[Video]`. Los espacios entre segmentos se generan en la cadena de presentación; no se usan spans internos, flex gaps ni anchos independientes por segmento. Si el ancho disponible es insuficiente, el navegador aplica un único truncado al caption completo.

## Validación

Las pruebas automatizadas deben cubrir normalización de formatos, compatibilidad de tokens, fallback manual, resolución de reglas, cambios reales de pista y separación del DSP. La compilación debe verificar el bundle y sus archivos de salida mediante `npm run build`. La confirmación de titlebar, menú nativo y comandos del host requiere cargar la compilación en foobar2000; Chrome/Edge no sustituyen esa validación.
