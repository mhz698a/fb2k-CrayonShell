# Theme Engine — Etapa 7: menú contextual y personalización de apariencia

## Menús

La preferencia `menuPresentation` se almacena con los ajustes generales de interfaz bajo `crayonshell.menu.presentation.v1`. Sus valores son `traditional` y `contextual`; el modo tradicional es el valor inicial y el respaldo de valores inválidos.

El menú contextual reutiliza el árbol que entrega el SDK de foobar2000. No reconstruye ni sustituye los comandos nativos: conserva etiquetas, jerarquías, separadores, submenús, disponibilidad, estados marcados y ejecución. El cierre por acción, clic exterior y Escape sigue disponible.

En Standalone, cuando se usa el modo contextual, el icono de CrayonShell (`crayonshell-titlebar-mark`) es el botón que abre el árbol de menús nativos; la barra de menús se oculta y las acciones rápidas se trasladan a la titlebar, antes de minimizar, maximizar y cerrar. En DUI/CUI no se invoca ninguna API de ventana: el menú contextual conserva su disparador en la barra principal y las acciones permanecen en esa misma barra.

## Tokens visuales separados

Se incorporaron tokens independientes para:

- Fondo de ReFacets y fondo de titlebar.
- Fondo de menubar, seekbar, PlaybackBar y StatusBar.
- Fondo de botones de ActivityBar, controles de PlaybackBar, volumen y diálogos.
- Borde derecho de ActivityBar.
- Fondo y tres colores de barras de Spectrum.

Los valores iniciales conservan la paleta anterior. La migración de temas existentes deriva los nuevos fondos de `panelBackground`, `panelRaised` y `controlBackground`, por lo que la actualización no rompe el aspecto de los temas guardados.

## Spectrum y su independencia

Los cuatro colores de Spectrum son editables como tokens del Theme Engine. La sincronización global queda activada para instalaciones nuevas; una preferencia guardada explícitamente como `false` continúa usando los colores independientes de Spectrum. Se puede desactivar desde los ajustes de Spectrum sin modificar los tokens del tema.

## Persistencia del tema activo

Una selección manual del Theme Engine se escribe en `crayonshell.theme.active.v1` al aplicar el tema. Theme Auto-Presets aplica sus reglas sin persistir el tema automático: una regla de canción no sustituye la selección manual que debe recuperarse al reiniciar.

## Edición de tema

Nombre y descripción se pueden guardar sin cerrar el editor. El mensaje de confirmación se muestra a la izquierda de los botones Cancelar y Guardar tema, en el pie del diálogo. El botón Guardar tema persiste la definición completa y cierra el editor.
