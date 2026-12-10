# Política global de diálogos de CrayonShell

## Regla obligatoria

CrayonShell no debe invocar los diálogos JavaScript nativos del navegador/WebView2. Está prohibido utilizar:

- `window.alert()` o `alert()`
- `window.confirm()` o `confirm()`
- `window.prompt()` o `prompt()`

La regla aplica a todo el código de la aplicación, no solo a enumeración. No se deben introducir llamadas nuevas ni conservarlas en flujos existentes.

## Implementación permitida

Toda interacción bloqueante debe utilizar componentes React propios, renderizados dentro de la interfaz de CrayonShell y con estilos de la aplicación:

- Confirmaciones: `ConfirmationDialog` (`src/components/ConfirmationDialog.jsx`).
- Formularios o captura de texto: el diálogo propio correspondiente al flujo.
- Errores y avisos que no requieren decisión: mensajes dentro del panel, diálogo propio o notificación de la aplicación.

Los componentes deben mantener accesibilidad con roles ARIA, control de foco, cierre coherente y estados ocupados cuando corresponda. Se permite usar el elemento HTML `<dialog>` cuando está controlado por el componente, abre con `showModal()` y utiliza el diseño y comportamiento propios de CrayonShell; esto no equivale a los diálogos JavaScript del host (`alert`, `confirm`, `prompt`). Si una confirmación debe mostrarse encima de otro modal abierto, también debe entrar en la top layer mediante `showModal()` para quedar delante del diálogo anterior. No basta con elevar el `z-index` de un overlay normal, porque quedaría detrás de un `<dialog>` modal.

## Verificación

`npm test` ejecuta `scripts/verify-dialog-policy.mjs`, que inspecciona el código fuente y falla si encuentra llamadas a los diálogos JavaScript prohibidos. Esta comprobación forma parte del flujo normal de CI.
