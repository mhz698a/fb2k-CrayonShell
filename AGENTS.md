# Reglas de trabajo para CrayonShell

- No usar nunca los diálogos JavaScript nativos del navegador/WebView2: `window.alert`, `alert`, `window.confirm`, `confirm`, `window.prompt` ni `prompt`.
- Esta prohibición es global para todo el proyecto. Utilizar componentes React propios de CrayonShell para confirmaciones, captura de datos y avisos interactivos.
- Para confirmaciones, reutilizar `src/components/ConfirmationDialog.jsx`; ampliar el componente solo cuando el caso requiera opciones o contenido adicional.
- No introducir diálogos del host aunque parezcan una solución rápida. La verificación automática de `npm test` debe permanecer activa.
- Continuar el trabajo de esta migración dentro de la PR #27 y su rama actual. No crear PR adicionales ni realizar cambios directos en `main`.
