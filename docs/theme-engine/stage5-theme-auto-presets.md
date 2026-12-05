# Etapa 5 — Theme Auto-Presets

## Acceso

El administrador se abre desde **Ajustes → Apariencia → Theme Auto-Presets**. El módulo también está disponible como proveedor independiente en Configuración y Respaldo.

## Responsabilidad y separación

Theme Auto-Presets es un subsistema independiente de DSP Auto Presets. Mantiene su propia configuración, normalizador, resolver y controlador. Solo comparte con el resto de CrayonShell el contexto de reproducción y el Theme Engine como destino de aplicación.

Configuración persistida bajo la clave `crayonshell.theme.auto-preset.settings.v1`, con versión propia y entrada independiente en el respaldo global de Settings Center.

## Modelo de reglas

Cada regla contiene `id`, `path`, `themeId`, `enabled` y `priority`. Se permiten varias reglas para una misma ruta con prioridades diferentes; la prioridad más alta gana cuando las reglas tienen la misma especificidad. Los límites son -1000 a 1000.

La configuración global contiene `enabled`, `folderRules` y `trackRules`. El fallback prioriza el último tema elegido manualmente y persistido por el Theme Engine; si esa referencia deja de existir, utiliza `defaultThemeId`. Las aplicaciones automáticas no reemplazan la preferencia manual.

## Resolución

1. Regla habilitada de canción con coincidencia exacta.
2. Regla habilitada de carpeta que contenga la ruta; gana la carpeta más profunda.
3. En un mismo nivel de especificidad, gana la prioridad numérica más alta.
4. Tema seleccionado manualmente y persistido; si no está disponible, tema predeterminado configurado en el Theme Engine.

Las reglas solo comparan rutas absolutas locales Windows (unidad o UNC). Las URI `file://` se convierten a rutas Windows antes de comparar; se normalizan separadores, barras finales y mayúsculas. Streams, rutas relativas y rutas vacías conservan el tema manual preferido o, en su ausencia, el tema predeterminado.

## Aplicación y concurrencia

El controlador escucha los eventos nativos `playback:trackChanged` y `playback:stopped`. También se sincroniza con el path actual del controlador de reproducción al cambiar de pista para cubrir casos donde el host actualice la interfaz antes o después del evento. Si el catálogo de temas o el tema predeterminado cambia mientras hay una pista activa, vuelve a resolver la regla para evitar referencias a temas recién eliminados o todavía no cargados.

La aplicación es idempotente: si el tema solicitado ya está activo no vuelve a aplicar los tokens ni emite un cambio visual. Al detenerse la reproducción se recupera el último tema elegido manualmente, no necesariamente el tema predeterminado integrado. Los cambios de pista reevalúan las reglas; pausar y reanudar la misma pista no vuelve a ejecutarlas. Cambiar de tema no reconstruye paneles, no reinicia selección/foco de playlist y no modifica el estado DSP.

El administrador permite activar/desactivar el sistema y cada regla, asignar prioridades, agregar reglas desde la pista actual y consultar el tema aplicado, su origen y la ruta coincidente.

## Editor de temas

El selector visual utiliza `RgbaColorPicker` de `react-colorful`. Los valores de color se editan y normalizan como `rgba(r, g, b, a)`; las definiciones existentes en HEX/RGB/HSL se convierten al abrir el editor y permanecen compatibles durante la importación. El modal reserva dimensiones fijas para mantener la altura al cambiar de categoría; únicamente la lista de tokens se desplaza.
