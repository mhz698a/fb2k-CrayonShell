# Theme Engine — Etapa 6: integración con DSP Auto Presets

## Arquitectura compartida

DSP Auto Presets y Theme Auto-Presets mantienen servicios, configuraciones, resolvers, controladores y estados separados. La coordinación se limita al contexto de reproducción compartido, implementado en `src/features/playbackAutomation/playbackTrackContext.js`.

El servicio escucha una sola vez los eventos nativos `playback:trackChanged` y `playback:stopped`, normaliza la ruta absoluta disponible y distribuye a cada consumidor un contexto inmutable. El controlador principal de reproducción también puede publicar la ruta actual; ambos caminos entregan el mismo contrato de contexto a los subsistemas.

Cada consumidor conserva su resolver y su política de fallback. Una excepción en un consumidor no interrumpe la notificación a los demás. Las suscripciones nativas se liberan cuando deja de existir el último consumidor.

## Resolución independiente

- DSP conserva la prioridad canción exacta → carpeta contenedora más profunda → DSP Preset predeterminado.
- Tema conserva la prioridad canción exacta → carpeta contenedora más profunda → tema predeterminado del Theme Engine.
- Las reglas, prioridades y claves de persistencia nunca se comparten entre ambos subsistemas.
- Una ruta ausente o un stream no produce una coincidencia de archivo; cada subsistema aplica su propio fallback.

## Fallbacks y no-match

Theme Auto-Presets vuelve al tema predeterminado del Theme Engine cuando no hay coincidencia, las reglas están desactivadas o una regla referencia un tema que ya no existe.

DSP Auto Presets aplica su DSP Preset predeterminado cuando no hay coincidencia. Si no existe un preset predeterminado configurado, el controlador no borra ni reemplaza la cadena DSP del host: informa el estado `unmanaged` y conserva el procesamiento vigente.

El fin de reproducción sigue usando el fallback propio de cada módulo. La falta de una regla de tema nunca modifica el DSP, y la ausencia de una regla DSP nunca selecciona un tema.

## Cambios externos

DSP escucha `audio:dspPresetChanged` y consulta primero `config.getActiveDspPreset()`; cuando esa API no está disponible utiliza `dsp.getChain()`. Un cambio que no corresponde a una solicitud automática se muestra con procedencia externa.

Theme Auto-Presets observa los cambios de `activeThemeId` del Theme Engine. Una selección manual externa se identifica como tal y no se revierte inmediatamente por la regla de la canción actual. La siguiente transición de pista vuelve a evaluar las reglas. Los cambios de catálogo o de tema predeterminado sí fuerzan una nueva resolución para evitar referencias obsoletas.

La vista previa temporal del editor no se clasifica como selección externa, porque no modifica `activeThemeId`.

## Presentación del estado

La Status Bar presenta dos indicadores independientes:

- **DSP**: preset activo, estado de aplicación/verificación, error, origen automático o cambio externo. Cuando no hay coincidencia ni fallback configurado, muestra que el estado está sin administrar y conserva el preset que reporta el host.
- **Tema**: nombre del tema activo, procedencia canción/carpeta/predeterminado, cambio manual externo, error o indisponibilidad.

La visibilidad de cada indicador se configura por separado desde el menú contextual de la Status Bar. Ninguno deriva su estado del otro controlador.

## Restricciones de reproducción

La publicación del contexto no cambia el foco o la selección de playlist, no reconstruye paneles y no detiene ni reinicia la reproducción. Theme Auto-Presets solo aplica tokens visuales; DSP Auto Presets solo cambia la configuración DSP mediante su API nativa. Sus operaciones no comparten colas de ejecución.
