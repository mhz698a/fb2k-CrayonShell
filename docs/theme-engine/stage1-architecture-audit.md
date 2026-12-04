# CrayonShell — Etapa 1: auditoría y arquitectura del Theme Engine

**Estado:** auditoría completada; documento de arquitectura propuesto.  
**Repositorio:** mhz698a/fb2k-CrayonShell  
**Rama base revisada:** main  
**Commit de referencia:** 3395fb55b7919b150ff5aa94ec547e4e05f96542  
**Alcance de esta etapa:** inspección y documentación. No modifica código de ejecución, CSS ni configuración.

## 1. Resultado ejecutivo

CrayonShell ya cuenta con un Theme Engine inicial, incorporado por la PR #17, y con DSP Auto Presets, incorporado por la PR #13. No es necesario construir esos subsistemas desde cero.

El motor actual resuelve tres tareas: define los temas Default, White y Black; aplica 24 tokens de color a variables CSS globales; y carga/importa definiciones JSON desde el perfil del usuario. La sección Apariencia de Settings Center permite seleccionar, importar y guardar el tema activo.

La base todavía no cumple el objetivo de personalizar todos los detalles visuales. El esquema solo admite valores de color hexadecimal, no existe un editor visual ni operaciones CRUD completas y una parte considerable del CSS conserva colores literales. Tampoco existe Theme Auto-Presets.

La recomendación es ampliar la arquitectura existente de forma incremental, no reemplazarla. El Theme Engine debe seguir siendo la única fuente de tokens visuales; el resolver y el controlador automáticos de temas deberán ser módulos independientes de DSP Auto Presets.

## 2. Estado real del repositorio

La rama main es la rama predeterminada y el commit revisado es 3395fb55b7919b150ff5aa94ec547e4e05f96542.

Antecedentes confirmados:

- PR #17, “Implement Structure, Settings Center, theme engine and Custom Titlebar”, fue fusionada a main el 29 de noviembre de 2026. Añadió el Theme Engine, Settings Center y Custom Titlebar.
- PR #13, “Add DSP Auto Preset manager and playback activation”, fue fusionada a main el 27 de noviembre de 2026.
- La PR #16, dedicada a la auditoría previa de Settings y Custom Titlebar, continúa abierta y es documentación; no contiene el trabajo de temas.
- Las carpetas relevantes presentes en el árbol actual son src/features/theme, src/features/dspAutoPreset, src/features/settings y src/components/settings.
- No existe un módulo Theme Auto-Presets en el árbol actual.

El commit de referencia incluye un ajuste posterior de Custom Titlebar que comenta temporalmente la presentación del marcador de video. No afecta al motor de temas, pero confirma que la auditoría debe partir del estado de main y no únicamente del contenido de la PR #17.

## 3. Auditoría del Theme Engine existente

### 3.1 Definiciones y formato

Archivo: src/features/theme/themePresets.js

- Formato de archivo: crayonshell-theme.
- Versión del formato: 1.
- Clave persistida del tema activo: crayonshell.theme.active.v1.
- Temas integrados: default, white y black.
- El esquema contiene exactamente 24 tokens.
- Todos los tokens se validan como colores hexadecimales de seis dígitos (#RRGGBB).
- La normalización rechaza claves desconocidas, IDs inválidos, nombres vacíos y colores no válidos.
- La serialización produce JSON versionado.

La validación estricta es positiva para evitar archivos ambiguos o con datos inesperados. Sin embargo, el modelo actual no puede representar tipografía, tamaños, espaciado, radios, sombras, opacidad ni valores tipados de componentes. El esquema no se debe ampliar añadiendo valores que no sean colores a la lista actual sin introducir un modelo de tipos y una migración.

### 3.2 Servicio y aplicación

Archivo: src/features/theme/themeService.js

El servicio mantiene un catálogo en memoria, expone snapshots y suscripciones y aplica el tema modificando variables CSS del elemento raíz del documento.

Responsabilidades actuales:

- Mantener los tres temas integrados y los temas personalizados cargados.
- Aplicar los tokens CSS y el atributo data-crayonshell-theme.
- Mantener alias CSS de compatibilidad para estilos heredados.
- Leer archivos JSON desde %profile%\CrayonShell\themes.
- Importar definiciones personalizadas.
- Guardar la definición del tema activo mediante file.write con escritura atómica.
- Publicar cambios de estado, errores y ruta del último archivo guardado.

Limitaciones observadas:

- El servicio no expone operaciones completas de crear, duplicar, editar, renombrar y eliminar.
- No existe una capa separada para catálogo/CRUD de definiciones y aplicación de tokens.
- La aplicación de tokens presupone que cada valor es un color y que existe una correspondencia directa con una variable CSS.
- No hay metadatos por token que indiquen categoría, tipo, descripción, valor predeterminado o regla de validación.
- La disponibilidad de escritura depende de la política FileWrite del host. Las capacidades necesarias para eliminar o renombrar archivos deben confirmarse en la versión real del SDK/host antes de implementar esas operaciones.

### 3.3 Persistencia y respaldo global

Archivo: src/features/theme/themeSettingsProvider.js

El proveedor registrado como theme.active conserva únicamente activeThemeId. La definición JSON de un tema personalizado se almacena por separado, y el respaldo global advierte que es necesario trasladar también el archivo del tema personalizado.

Esta separación es apropiada: el respaldo global no debe incrustar inadvertidamente todos los archivos de temas. No obstante, Theme Auto-Presets introduce una distinción que hoy no es explícita: la preferencia predeterminada del usuario y el tema efectivo aplicado temporalmente por una regla automática no deben tratarse como el mismo dato.

La futura configuración deberá preservar la selección base del usuario. Aplicar una regla automática no debe escribir ese tema como nuevo predeterminado ni alterar el respaldo de la preferencia manual.

### 3.4 Interfaz de Apariencia

Archivo: src/components/settings/SettingsCenterDialog.jsx

La sección Apariencia actualmente:

- Lista los temas disponibles.
- Indica cuál está activo.
- Permite aplicar un tema.
- Permite importar un archivo JSON y activa el tema importado.
- Permite guardar la definición del tema activo dentro del directorio de temas del perfil.
- Informa errores de lectura/escritura y recuerda el requisito FileWrite.

No hay editor de tokens, vista previa editable, duplicación, renombrado, eliminación, restauración ni selección de tema predeterminado independiente del tema efectivo. El editor futuro no debería convertir SettingsCenterDialog en un componente todavía más monolítico: conviene extraer componentes de administración/edición de tema y conservar Settings Center como punto de entrada.

## 4. Auditoría de estilos y cobertura visual

Archivo principal: src/styles/main.css

El archivo tiene 6,007 líneas. El análisis estático encontró:

- 24 variables CSS correspondientes al mapa de tokens actual del Theme Engine.
- 44 nombres de variables CSS distintos usados en total; el total incluye alias heredados y variables de geometría/layout, por lo que no representa 44 tokens de tema.
- 727 referencias a variables CSS.
- 94 apariciones de valores de color hexadecimales.
- 102 apariciones de funciones rgb(), rgba(), hsl() o hsla().

Los conteos de colores literales son un inventario bruto, no una afirmación de que todos deban convertirse directamente en tokens. Antes de migrar cada grupo hay que distinguir colores semánticos, colores de estado, decoración específica, valores de visualizadores y colores que solo se usan en elementos temporales.

### 4.1 Superficies a cubrir

El inventario funcional para la migración debe incluir:

1. Estructura global: fondo de aplicación, paneles, sidebar, divisores y superficies elevadas.
2. Navegación: ActivityBar, FoobarMenuBar, menú de configuración, submenús y navegación lateral.
3. Biblioteca: ReFacets, FacetColumn y Yearbook Explorer, incluidas selección, hover, foco, contadores y encabezados.
4. Reproducción: PlaybackBar, WaveformSeekbar, botones, controles de volumen, progreso y estados de reproducción.
5. Playlist: encabezados, filas, selección múltiple, foco, hover, menús contextuales, columnas y panel de propiedades.
6. Estado: StatusBar, indicadores de conexión, DSP, reproducción, errores y estados informativos.
7. Visualizadores: Spectrum y Waveform, teniendo en cuenta que pueden dibujar directamente en canvas o utilizar estilos distintos del CSS normal.
8. Ventanas y diálogos: Settings Center, administradores, diagnósticos, Spotlight, importación/exportación y diálogos de configuración.
9. Tipografía y geometría visual: familia y tamaño de fuente, peso, altura de línea, espaciado, densidad, radios, bordes, sombras y tamaños de controles.

Este inventario no implica que el tema deba controlar preferencias funcionales como la anchura que el usuario ajusta arrastrando el divisor del sidebar, la anchura del panel de propiedades o la proporción de ReFacets. Esas preferencias deben seguir persistiendo como ajustes de interfaz. El tema podrá controlar variables de presentación como altura estándar de controles, radio, tipografía y densidad, sin sobreescribir tamaños configurados por el usuario.

### 4.2 Estilos que requieren tratamiento específico

- CSS tradicional: migrar los colores y propiedades visuales a variables semánticas, por grupos de componentes.
- Estilos inline: distinguir los valores visuales de los valores geométricos calculados. Por ejemplo, posiciones de menús y proporciones de paneles no son automáticamente tokens de tema.
- Canvas: los colores no se heredan desde CSS y deben recibirse explícitamente desde el Theme Engine o conservar una configuración propia.
- Estados semánticos: errores, advertencias, éxito, foco y selección necesitan tokens de rol, no colores literales dispersos.
- Titlebar: el control del marco y de los botones de ventana depende del modo Standalone y de las APIs del host. No se debe asumir que los elementos nativos del marco pueden tematizarse desde CUI/DUI.

### 4.3 Spectrum como integración existente

Spectrum ya importa themeService, se suscribe a cambios de tema y recibe los tokens para volver a dibujar el canvas. La sincronización está desactivada por defecto mediante syncThemeColors.

Cuando está desactivada, conserva los cuatro colores personalizados del visualizador. Esta conducta debe mantenerse: la ampliación del Theme Engine no debe sobrescribir las preferencias de Spectrum cuando el usuario haya desactivado la sincronización.

## 5. Auditoría de DSP Auto Presets y contexto de reproducción

Archivos principales:

- src/features/dspAutoPreset/dspAutoPresetSettings.js
- src/features/dspAutoPreset/dspPresetResolver.js
- src/features/dspAutoPreset/dspAutoActivationController.js
- src/components/dspAutoPreset/DspAutoPresetDialog.jsx
- src/features/settings/providers/coreSettingsProviders.js
- src/App.jsx

El subsistema actual proporciona una referencia funcional para las reglas automáticas:

- Configuración versionada en localStorage con clave crayonshell.dsp.auto-preset.settings.v1.
- Reglas independientes para carpetas y pistas exactas.
- Resolver con prioridad de pista exacta, luego carpeta coincidente más profunda y finalmente preset predeterminado.
- La carpeta aplica a archivos descendientes, no al directorio mismo.
- Normalización de rutas Windows, separadores, rutas file://, sufijos de subsong, mayúsculas/minúsculas y rutas UNC/unidad.
- Controlador con cola de solicitudes, deduplicación, secuencia de solicitudes, verificación del preset aplicado y suscripción a eventos de reproducción.
- Registro en el proveedor de respaldo global dsp.auto-preset.

App.jsx sincroniza DSP usando playbackController.currentTrackPath, que representa la ruta real de la pista que está sonando. El código evita usar la fila actualmente enfocada o seleccionada en ReFacets/Playlist como fuente de verdad, porque puede no corresponder con la pista en reproducción.

Esta decisión es especialmente relevante para Theme Auto-Presets: una regla de carpeta debe activarse por la canción que se reproduce dentro de esa carpeta, no por el simple hecho de navegar, seleccionar una subcarpeta o tenerla enfocada en la interfaz.

### 5.1 Qué se puede reutilizar

Se pueden reutilizar patrones arquitectónicos:

- Configuración versionada y normalización estricta.
- Identificadores estables de reglas.
- Prioridad pista exacta > carpeta más específica > predeterminado.
- Contexto de la pista nativa en reproducción.
- Suscripciones de estado para la interfaz.
- Control de solicitudes repetidas y cambios rápidos de pista.
- Integración con Settings Registry y respaldo global.

No se debe reutilizar el resolver DSP ni compartir el estado del controlador. DSP aplica presets de procesamiento mediante APIs del SDK; Theme Auto-Presets aplica una definición visual por medio de themeService. Son efectos y ciclos de vida distintos.

### 5.2 Normalización de rutas compartida

Actualmente la normalización está dentro de dspAutoPresetSettings.js y está nombrada específicamente para DSP. Si se extrae una utilidad compartida, debe hacerse sin cambiar el resultado de las reglas DSP existentes. La función común debe aceptar rutas locales y file URI, eliminar sufijos de subsong cuando corresponda, normalizar separadores y comparar rutas Windows sin distinguir mayúsculas/minúsculas. Los streams o rutas no locales deben devolver una ruta no resoluble para reglas de carpeta/canción.

La extracción debe preservar la API existente de DSP mediante funciones delegadas o reexportaciones compatibles.

## 6. Arquitectura objetivo propuesta

La ampliación debe conservar themeService como fachada pública, separando responsabilidades internas a medida que crezca el sistema.

### 6.1 Definición y catálogo de temas

Responsabilidad: esquema, normalización, validación, versiones y catálogo.

- Mantener los tres temas integrados y sus apariencias actuales.
- Introducir metadatos de tokens: ID, categoría, tipo, descripción, variable CSS asociada, valor predeterminado y validador.
- Organizar los tokens por roles y categorías, no por nombres de componentes arbitrarios.
- Separar tokens de color, tipografía, forma, métricas/densidad, efectos y estados.
- Permitir extensiones futuras sin hacer que todos los valores tengan que ser colores hexadecimales.
- Proteger los temas integrados frente a modificación o eliminación destructiva.

### 6.2 Repositorio de definiciones

Responsabilidad: cargar, guardar, importar, exportar, duplicar, renombrar y eliminar definiciones.

Debe encapsular las operaciones de archivos del SDK, validar IDs y nombres, evitar sobrescrituras accidentales y utilizar escritura atómica cuando esté disponible. Las capacidades de borrar y renombrar deben confirmarse con foo-webview2 antes de definir el contrato final. El Theme Engine no debe depender de llamadas directas al SDK desde los componentes React.

### 6.3 Runtime y aplicación de tokens

Responsabilidad: aplicar una definición al documento, publicar el tema efectivo y notificar a suscriptores.

- Aplicar variables CSS centralizadas.
- Mantener aliases heredados durante la migración.
- Publicar un snapshot del tema efectivo y su procedencia.
- Evitar volver a escribir estilos en cada render.
- Permitir que Spectrum y futuros consumidores de canvas reciban los tokens por suscripción.
- Evitar que una aplicación automática escriba la preferencia manual del usuario.

### 6.4 Preferencia predeterminada y tema efectivo

Se requiere distinguir explícitamente:

- Tema predeterminado/preferido: selección persistente del usuario y fallback cuando no se aplique una regla automática.
- Tema efectivo: definición actualmente aplicada a la interfaz. Puede cambiar temporalmente por una regla automática.

El proveedor theme.active actual guarda un solo activeThemeId. Durante la ampliación debe conservarse compatibilidad con el formato existente, pero el contrato debe evolucionar para representar la preferencia predeterminada con claridad. Las reglas automáticas deben invocar la aplicación del tema efectivo sin sobrescribir el predeterminado persistido.

La migración debe reconocer los respaldos existentes que solo contienen activeThemeId. No se debe invalidar el respaldo global ni perder la selección actual del usuario.

### 6.5 Theme Auto-Presets como módulo independiente

Ubicación propuesta: src/features/themeAutoPreset/

Módulos previstos:

- themeAutoPresetSettings.js: esquema, persistencia y normalización de reglas.
- themeAutoPresetResolver.js: resolución pura de pista, carpeta y fallback.
- themeAutoActivationController.js: suscripción al contexto de reproducción, deduplicación, sincronización y estado.
- index.js: fachada pública.
- pruebas junto a los módulos, dentro de la misma etapa de implementación.

Modelo conceptual de configuración:

- enabled: activa o desactiva la aplicación automática.
- trackRules: coincidencias exactas de ruta de canción, cada una con ID estable y themeId.
- folderRules: coincidencias por directorio, cada una con ID estable y themeId.
- La preferencia de tema predeterminado permanece en la configuración de Theme Engine, no duplicada dentro de cada regla.

La resolución será: pista exacta > carpeta coincidente más profunda > tema predeterminado. Las carpetas aplicarán a archivos descendientes. El estado automático indicará tema aplicado, origen de regla, ruta coincidente y errores cuando existan.

El controlador automático debe arrancar después de que la inicialización del Theme Engine haya terminado y el controlador de reproducción pueda proporcionar la pista actual. Al desactivar Theme Auto-Presets o detenerse la reproducción, debe restaurarse el tema predeterminado según la política acordada para el ciclo de reproducción.

### 6.6 Interfaz de administración

Settings Center debe seguir siendo el punto de acceso a Apariencia, pero el editor y el administrador de temas deben estar separados en componentes enfocados.

La interfaz final permitirá administrar temas y editar tokens por categoría, mostrar una vista previa, aplicar cambios en vivo y administrar importación/exportación. Las acciones destructivas deben distinguir los temas integrados de los personalizados. La administración de reglas automáticas se integrará como subsección o módulo de Apariencia sin mezclarla con DSP Auto Presets.

## 7. Esquema de temas y compatibilidad

Se recomienda evolucionar a una versión 2 del formato, no alterar silenciosamente el contrato de la versión 1.

Una organización conceptual posible:

- colors: roles de superficies, texto, bordes, acento, estados, selección y foco.
- typography: familia UI/monoespaciada, tamaños, pesos y alturas de línea.
- shape: radios y grosores de borde.
- spacing: escala de espaciado y densidad de controles.
- effects: sombras, opacidad y elevación.
- components: variaciones particulares justificadas para botones, menús, filas, paneles y visualizadores.

La estructura definitiva debe derivarse del inventario de estilos de la etapa 2. No conviene inventar cientos de tokens antes de migrar los componentes.

La migración v1 -> v2 deberá:

1. Reconocer el formato crayonshell-theme versión 1.
2. Copiar los 24 colores existentes a sus equivalentes semánticos en v2.
3. Completar las nuevas categorías con valores predeterminados compatibles con la apariencia del tema original.
4. Mantener IDs y nombres.
5. Rechazar valores desconocidos, tipos inválidos o rutas de recursos no permitidas.
6. Permitir volver a serializar en el formato nuevo sin perder los colores originales.

JSON es suficiente mientras los temas solo contengan valores declarativos. ZIP no se justifica todavía; se reservaría para el caso de que se incorporen recursos externos reales, como fuentes o imágenes.

## 8. Riesgos y restricciones técnicas

1. Inicialización asíncrona: App.jsx ejecuta void themeService.initialize() en el nivel del módulo sin esperar su resultado. Un controlador automático podría aplicar un tema antes de que la restauración inicial termine y ser sobrescrito después. Debe introducirse una secuencia de inicialización/readiness antes de activar Theme Auto-Presets.
2. Permisos del host: leer y escribir temas depende de las APIs file.list, file.read y file.write y de las rutas permitidas por foo-webview2. FileWrite es requisito para guardar. No se debe prometer CRUD de archivos hasta confirmar las APIs de borrado/renombrado.
3. Respaldo: actualmente solo se respalda el ID activo, no los JSON de temas personalizados. El nuevo modelo debe mantener esta separación y emitir advertencias claras.
4. Compatibilidad CSS: los alias existentes se usan en muchos puntos. Se deben retirar únicamente después de migrar y localizar todos sus consumidores.
5. Canvas: Spectrum tiene integración explícita y opcional; otros consumidores de canvas deberán recibir tokens de forma directa.
6. Contraste y accesibilidad: cada token semántico debe mantener contraste suficiente en Default, White, Black y temas personalizados. Los estados no deben depender únicamente del color.
7. Titlebar: CustomTitlebar no se muestra en CUI/DUI y solo usa APIs de ventana en Standalone. El tema no debe interferir con el marco nativo ni invocar operaciones de ventana desde paneles.
8. Estado de reproducción: reglas automáticas deben basarse en la ruta real de la pista en reproducción, nunca en selección de playlist o navegación de carpetas.

## 9. Decisiones recomendadas para las etapas siguientes

- Conservar el Theme Engine actual y ampliarlo por compatibilidad.
- Centralizar los tokens en el servicio de temas; no crear paletas locales por componente.
- Separar la preferencia predeterminada del tema efectivo.
- Diseñar primero el catálogo tipado de tokens y la migración v1 -> v2; después migrar CSS.
- Mantener colores específicos de Spectrum cuando syncThemeColors esté desactivado.
- Implementar Theme Auto-Presets como controlador independiente que consume el contexto de reproducción.
- Extraer solo utilidades de ruta realmente compartidas, conservando la API DSP.
- Mantener los ajustes de geometría configurables por el usuario separados de los valores de diseño del tema.
- Realizar cada migración por grupos de componentes, sin reescribir ni borrar masivamente main.css.
- Respetar las restricciones Standalone/CUI/DUI del host.

## 10. Alcance y entregable de esta etapa

Esta etapa entrega la auditoría y la arquitectura propuesta. No cambia el comportamiento de ejecución ni reemplaza los estilos actuales.

La implementación comienza en la etapa 2: ampliar el sistema de tokens y migrar la personalización visual de forma progresiva. La administración CRUD, el editor visual, Theme Auto-Presets y el cambio del menú principal permanecen en sus etapas respectivas.

