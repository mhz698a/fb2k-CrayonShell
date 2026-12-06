# Manual de usuario — Temas y apariencia de CrayonShell

## Cambiar el tema

Abre **Ajustes → Apariencia** y selecciona uno de los temas disponibles: Default, White, Black o un tema personalizado. El cambio se aplica de inmediato y no requiere reiniciar CrayonShell.

Los temas integrados se pueden activar, exportar o restaurar a su definición original; no se pueden editar ni eliminar. Para personalizar uno, crea una copia o crea un tema nuevo a partir del tema activo.

## Crear y editar temas personalizados

Desde el administrador de temas:

- **Crear** genera una definición personalizada usando como punto de partida el tema elegido.
- **Duplicar** copia un tema existente con un identificador independiente.
- **Editar** abre el editor por categorías: colores, tipografía, espaciado, controles, forma, efectos y movimiento.
- **Renombrar** cambia el nombre visible sin cambiar el ID del archivo.
- **Eliminar** envía el archivo personalizado a la Papelera del host.

El editor previsualiza los valores en la interfaz. La barra **Buscar token** localiza coincidencias en todas las categorías por nombre, tipo o categoría; al buscar, cada resultado indica su categoría. Al borrar la búsqueda se recupera la categoría seleccionada.

En la categoría Colores, cada fila presenta una muestra, un campo RGBA y el botón **Editar color**, que abre el selector de color. Al cerrar el selector, el editor conserva la posición de desplazamiento y devuelve el foco al control de color que se estaba editando.

El botón **Guardar** junto a Nombre y Descripción guarda esos metadatos sin cerrar el editor. El mensaje **Información guardada** aparece en el lado izquierdo del pie, junto a los botones de cierre del editor. **Guardar tema** persiste el conjunto de tokens y cierra el editor. **Cancelar** descarta la vista previa que todavía no se haya guardado.

## Importar y exportar

Los temas se exportan como archivos JSON con el formato nativo de CrayonShell y el nombre `CrayonShell-Theme-<id>.json`. Para importar, selecciona un archivo JSON o un ZIP exportado por versiones anteriores; la compatibilidad con ZIP se conserva únicamente para importar esos archivos. Si el ID ya existe, asigna otro ID; la importación nunca reemplaza silenciosamente un tema instalado.

Los archivos personalizados se guardan en `%profile%\\CrayonShell\\themes`. La copia de seguridad global también incluye la preferencia **Usar menú contextual compacto** y el ajuste de Spectrum **Sincronizar colores con el tema global de CrayonShell**, junto con el resto de sus ajustes persistentes. El respaldo de Settings Center conserva el tema activo y el predeterminado; los archivos de temas personalizados se transportan mediante la función de exportación/importación de temas.

## Theme Auto-Presets

Theme Auto-Presets aplica temas según la canción reproducida o la carpeta que la contiene. Las reglas se administran en **Ajustes → Apariencia → Theme Auto-Presets**.

La resolución prioriza la canción exacta sobre la carpeta; entre reglas del mismo nivel gana la prioridad configurada más alta. Para carpetas, se elige primero la coincidencia más profunda. Las reglas se pueden habilitar o deshabilitar individualmente y el sistema también tiene un interruptor global.

Cuando no hay coincidencia, la ruta está vacía, la pista es un stream o se detiene la reproducción, CrayonShell recupera el último tema seleccionado manualmente. La preferencia manual no se reemplaza al aplicar una regla automática. Si el tema preferido ya no existe, se utiliza el tema predeterminado configurado.

Theme Auto-Presets solo modifica la apariencia. No cambia los presets DSP ni detiene la reproducción.

## Menú principal y modos de interfaz

En **Ajustes → Apariencia**, elige entre presentación tradicional y contextual.

- **Standalone:** en modo contextual, el icono de CrayonShell en la titlebar abre el menú principal nativo. La barra de menús se oculta y los botones rápidos aparecen antes de minimizar, maximizar/restaurar y cerrar.
- **CUI/DUI:** el host no permite controlar la titlebar de la ventana principal desde el panel. El disparador del menú contextual y los botones rápidos permanecen en la barra principal.
- **Navegador externo:** permite inspeccionar el diseño, pero no dispone de comandos de foobar2000 ni de controles de la ventana principal.

## Spectrum y temas

Los colores de Spectrum se pueden sincronizar con el tema mediante los ajustes propios de Spectrum. La sincronización está activada por defecto en instalaciones nuevas. Si se desactiva, Spectrum conserva su paleta independiente y los cambios de tema no alteran esos colores.

## Caption de la titlebar

En Standalone, cuando hay una pista en reproducción o pausada, el caption puede mostrar año, nombre de archivo, clasificación de carpeta y la etiqueta `[Video]` después de la clasificación cuando el archivo contiene video. Al detener la reproducción, vuelve a mostrar CrayonShell.


## Theme JSON v3 background references

Custom themes may include an optional \`backgroundImage\` field. The field is a relative reference to the shared CrayonShell image library, for example \`../backgrounds/bg_<asset-id>.webp\`. Theme export remains a single editable JSON file and does not embed image bytes.

To transfer a theme background to another installation, copy the referenced image file separately into \`%profile%\\CrayonShell\\backgrounds\\\` while preserving its generated asset filename. Import keeps a valid reference when the image is missing and reports that the shared asset must be copied. Older v1/v2 JSON themes remain importable, as do ZIP archives created by older releases; current exports are JSON-only.
