# Theme Engine — Etapa 6: integración con DSP Auto Presets

## Arquitectura compartida

DSP Auto Presets y Theme Auto-Presets mantienen servicios, configuraciones, resolvers, controladores y estados separados. La coordinación se limita al contexto de reproducción compartido, implementado en `src/features/playbackAutomation/playbackTrackContext.js`.

El servicio escucha una sola vez los eventos nativos `playback:trackChanged` y `playback:stopped`, normaliza la ruta absoluta disponible y distribuye a cada consumidor un contexto inmutable. El controlador principal de reproducción también puede publicar la ruta actual; ambos caminos entregan el mismo contrato de contexto a los subsistemas.

Cada consumidor conserva su resolver y su política de fallback. Una excepción en un consumidor no interrumpe la notificación a los demás. Las suscripciones nativas se liberan cuando deja de existir el último consumidor.

## Resolución independiente

- DSP conserva la prioridad canción exacta → carpeta contenedora más profunda → DSP Preset predeterminado.
- Tema conserva la prioridad canción exacta → carpeta contenedora más profunda → preferencia manual persistida → tema predeterminado del Theme Engine. Dentro de reglas de igual especificidad, gana la prioridad numérica más alta.
- Las reglas, prioridades y claves de persistencia nunca se comparten entre ambos subsistemas.
- Una ruta ausente o un stream no produce una coincidencia de archivo; cada subsistema aplica su propio fallback.

## Fallbacks y no-match

Theme Auto-Presets vuelve al último tema elegido manualmente y persistido (`preferredThemeId`) cuando no hay coincidencia, la ruta está vacía, la fuente es un stream o las reglas están desactivadas. Si esa preferencia ya no existe en el catálogo, usa `defaultThemeId`. Las referencias de reglas a temas eliminados se ignoran y siguen la misma política de fallback. `preferredThemeId` no utiliza una clave nueva: se conserva mediante `crayonshell.theme.active.v1`, mientras las aplicaciones automáticas usan `persist: false` y no reemplazan ese valor.

DSP Auto Presets aplica su DSP Preset predeterminado cuando no hay coincidencia. Si no existe un preset predeterminado configurado, el controlador no borra ni reemplaza la cadena DSP del host: informa el estado `unmanaged` y conserva el procesamiento vigente.

Al detener la reproducción, Theme Auto-Presets restaura la preferencia manual del usuario, no fuerza el tema integrado `Default`. La falta de una regla de tema nunca modifica el DSP, y la ausencia de una regla DSP nunca selecciona un tema.

## Cambios externos

DSP escucha `audio:dspPresetChanged` y consulta primero `config.getActiveDspPreset()`; cuando esa API no está disponible utiliza `dsp.getChain()`. Un cambio que no corresponde a una solicitud automática se muestra con procedencia externa.

Theme Auto-Presets observa los cambios de `activeThemeId` del Theme Engine. Una selección manual externa se guarda como preferencia y no se revierte por reevaluar la misma pista. Solo un cambio real de pista o el inicio desde `stopped` vuelve a evaluar las reglas; pausar y reanudar la misma pista no vuelve a ejecutarlas. Los cambios de catálogo o de tema predeterminado sí fuerzan una nueva resolución para evitar referencias obsoletas.

La vista previa temporal del editor no se clasifica como selección externa, porque no modifica `activeThemeId`.

## Presentación del estado

La Status Bar presenta dos indicadores independientes:

- **DSP**: preset activo, estado de aplicación/verificación, error, origen automático o cambio externo. Cuando no hay coincidencia ni fallback configurado, muestra que el estado está sin administrar y conserva el preset que reporta el host.
- **Tema**: nombre del tema activo, procedencia canción/carpeta/predeterminado, cambio manual externo, error o indisponibilidad.

La visibilidad de cada indicador se configura por separado desde el menú contextual de la Status Bar. Ninguno deriva su estado del otro controlador.

## Restricciones de reproducción

La publicación del contexto no cambia el foco o la selección de playlist, no reconstruye paneles y no detiene ni reinicia la reproducción. Theme Auto-Presets solo aplica tokens visuales; DSP Auto Presets solo cambia la configuración DSP mediante su API nativa. Sus operaciones no comparten colas de ejecución.
