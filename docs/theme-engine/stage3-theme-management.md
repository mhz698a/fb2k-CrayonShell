# Theme Engine — Etapa 3: administración de temas

## Alcance

La administración se integra en Configuración → Apariencia. No introduce todavía Auto-Presets ni modifica la integración con DSP.

## Operaciones disponibles

- Crear un tema personalizado a partir del tema activo.
- Duplicar un tema integrado o personalizado, asignando un ID nuevo.
- Editar un tema personalizado desde un modal organizado por categorías de tokens. Los colores muestran muestras visuales y un selector; el servicio valida los valores contra el esquema tipado de la etapa 2.
- Renombrar un tema personalizado sin cambiar su ID de archivo.
- Eliminar temas personalizados mediante `file.delete` con `moveToTrash: true`; los temas integrados están protegidos.
- Establecer un tema predeterminado independiente del tema activo. El ID predeterminado se guarda en `crayonshell.theme.default.v1`.
- Restaurar un tema integrado aplicando su definición original inmutable.
- Exportar cualquier tema como JSON (`CrayonShell-Theme-<id>.json`) mediante el serializador canónico del formato.
- Importar JSON y ZIP de versiones anteriores. La exportación actual ya no genera ZIP; la importación ZIP se conserva por compatibilidad. La importación no sobrescribe IDs existentes; ante una colisión, la interfaz solicita un ID alternativo.

## Persistencia

Los temas personalizados se guardan como archivos JSON independientes en:

`%profile%\\CrayonShell\\themes\\<id>.json`

El tema activo conserva la clave `crayonshell.theme.active.v1`. El tema predeterminado usa una clave separada para no confundir selección actual con valor de inicio/respaldo.

## Formato de archivo

El archivo JSON interno `<id>.json` y el archivo exportado `CrayonShell-Theme-<id>.json` conservan el formato `crayonshell-theme`, versión 2, y el esquema actual de 122 tokens tipados (81 colores y 41 tokens no cromáticos). La ampliación de la etapa 7 fue aditiva: las definiciones antiguas que no contienen los nuevos tokens reciben valores de migración derivados de sus superficies y paleta existentes. Se mantiene la migración de definiciones JSON v1.

Los ZIP generados por versiones anteriores contienen únicamente `theme.json`; se siguen aceptando al importar. El esquema vigente no define recursos binarios externos, por lo que el JSON directo es suficiente y evita una capa de archivo comprimido innecesaria.

## Restricciones y seguridad

- Los IDs se validan con el patrón del esquema y no pueden contener rutas.
- La edición pasa por `normalizeThemeDefinition`; no se escriben tokens desconocidos o inválidos.
- Los temas integrados no se sobrescriben ni eliminan.
- La eliminación de temas personalizados usa la Papelera de reciclaje del host.
- Los ZIP antiguos importados deben incluir `theme.json` en la raíz. Se admiten entradas ZIP sin compresión y DEFLATE cuando el entorno proporciona `DecompressionStream('deflate-raw')`.
- La exportación actual genera JSON UTF-8 legible y no necesita compresión ni recursos externos.

## Validación

Las pruebas automatizadas cubren el ciclo de vida CRUD, serialización JSON tipada, persistencia del tema predeterminado, prevención de colisiones de importación y lectura de ZIP anteriores. La ejecución real de `npm test` y `npm run build` debe confirmarse en CI antes de considerar la etapa lista para fusionarse.
