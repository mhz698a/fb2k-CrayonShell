# Theme Engine — Etapa 4: integración global

## Objetivo

La etapa 4 consolida el Theme Engine como la fuente central de estilos de CrayonShell. La migración se realiza sobre los tokens existentes, sin reemplazos amplios de componentes ni reconstrucciones de paneles.

## Contrato CSS canónico

- Los 122 tokens definidos en `THEME_TOKEN_DEFINITIONS` tienen una variable CSS `--cs-*` declarada en `:root`.
- `themeService.applyTheme` aplica las variables desde el esquema tipado; no mantiene una segunda paleta de alias heredados.
- Los selectores que usaban los alias `--bg-principal`, `--accent-color`, `--border-color` y equivalentes ahora consumen sus tokens canónicos.
- Se retiraron las 12 declaraciones/propiedades de compatibilidad únicamente después de migrar las referencias internas de CSS y componentes React.
- Waveform consulta `--cs-accent`, `--cs-waveform-baseline`, `--cs-waveform-color` y `--cs-waveform-played` para pintar el canvas. Spectrum recibe el snapshot de tokens por suscripción y, cuando su opción de sincronización está activada, resuelve la paleta desde `surfaceBackground`, `accentStrong`, `accent` y `accentHover`. Acepta colores hex, `rgb(a)`, `hsl(a)` y `transparent`; los valores inválidos usan la paleta manual configurada.

## Previsualización en vivo

`themeService.previewThemeDefinition` valida y aplica temporalmente una definición sin cambiar `activeThemeId`, persistirla ni escribir el archivo. Notifica a los suscriptores para que los canvas vuelvan a dibujarse. `cancelThemePreview` restituye el tema activo. El guardado de un tema actualiza el archivo y su definición; al cerrar el editor se descarta la capa temporal de vista previa.

## Administración visual y modales

La administración de temas usa overlays propios de React, no `window.prompt`, `window.confirm` ni diálogos JavaScript del host:
- Crear, duplicar, renombrar, eliminar e importar con ID duplicado usan un modal de acción.
- Editar tokens usa un modal separado con categorías de colores, tipografía, espaciado, controles, forma, efectos y movimiento.
- Los tokens de color muestran una muestra real del color y un selector visual `input type=color`; el valor CSS sigue editable para conservar formatos como `rgba()` y `hsl()`.
- La edición previsualiza cambios en la interfaz sin guardar. Cancelar revierte el preview; guardar persiste y cierra el editor.

La ventana principal de Settings Center conserva su contenedor de diálogo existente; los modales de Theme Engine se muestran dentro de esa capa para mantener el orden visual correcto.

## Respaldo y persistencia

El proveedor `theme.active` ahora guarda en Settings Center tanto `activeThemeId` como `defaultThemeId`. Son valores independientes: cambiar el tema predeterminado no cambia la selección visual actual.

Los respaldos anteriores que solo contienen `activeThemeId` siguen siendo válidos; al restaurarlos, el tema predeterminado omitido se normaliza a `default`. Si el respaldo apunta a un tema personalizado que no existe en la instalación, el proveedor emite una advertencia y aplica el fallback integrado disponible.

## Correcciones y pruebas

- Corregidas 13 declaraciones de borde que utilizaban variables `--cs-*` sin envolverlas en `var(...)`.
- Las pruebas de servicio cubren preview/rollback y la separación entre tema activo y predeterminado.
- `themeCss.test.js` verifica que la hoja global declare exactamente los 122 tokens del esquema y que no dependa de los alias heredados. La etapa 7 añadió 15 colores independientes para ReFacets, titlebar, menubar, seekbar, PlaybackBar, StatusBar, botones, ActivityBar y Spectrum.
- `npm test` y `npm run build` deben finalizar en CI para considerar validada la PR.
