# Windows Color Auto Presets — plan revisado

## Objetivo

El administrador asocia una regla explícita a cada tema de CrayonShell. Cada regla contiene un modo de apariencia de Windows y un color Accent seleccionado manualmente. Theme Auto-Presets sigue siendo la única autoridad que decide el tema efectivo; Windows Color Auto Presets solo consume ese resultado.

## Modos por regla

| Opción | Modo de Windows | Barra de tareas | Color Accent |
|---|---|---|---|
| **Usar Color personalizado** | Oscuro | Accent visible | Se aplica el color elegido |
| **Usar modo claro de Windows** | Claro | Blanca, con texto negro; sin tinte Accent | Se conserva el color elegido para otras superficies compatibles |

La segunda opción no borra ni sustituye el Accent. Separa la apariencia de la barra de tareas del color que Windows conserva para otras superficies. No se modifica la preferencia independiente de barras de título y bordes de ventanas.

Los colores son manuales. No se heredan de `theme.tokens.accent`. Cada tema tiene como máximo una regla. Default y un tema sin regla no aplican una nueva apariencia y liberan cualquier estado que siga bajo propiedad de la sesión de CrayonShell.

## Límites de responsabilidad

- **CrayonShell:** administra reglas, recibe el tema efectivo confirmado, conserva la línea base de la sesión y solicita una intención nativa.
- **Windows Bridge:** consulta capacidades/estado, captura y modifica la apariencia de usuario de Windows, verifica la lectura posterior y restaura la línea base.
- **Theme Auto-Presets:** sigue siendo la única autoridad para resolver el tema efectivo.
- **Taskbar Tint/XAML:** no compite con Windows Accent dentro de estas reglas.

El Bridge debe distinguir escritura verificada, notificación enviada y actualización visual. Una respuesta IPC/HTTP o una escritura del registro no demuestra por sí sola que el shell haya repintado. No se reinicia Explorer ni se alteran las preferencias de título/bordes.

## Etapas

1. **Contrato nativo y modelo visual:** definir mensajes tipados para consultar capacidades/estado, aplicar uno de los dos modos y restaurar. En CrayonShell, guardar `mode` + `color`, migrar las reglas anteriores al modo oscuro y mostrar las dos opciones en el administrador.
2. **Resolución del preset:** consumir solo el tema efectivo de Theme Auto-Presets al iniciar, cambiar pista/carpeta, detener y volver al fallback.
3. **Captura y propiedad de sesión:** capturar una única línea base, mantenerla a través de cambios de regla/modo y recuperar con propiedad conservadora.
4. **Modo Color personalizado:** modo oscuro y Accent visible en la barra de tareas.
5. **Modo claro de Windows:** modo claro, barra blanca/texto negro y Accent retenido sin tinte de barra de tareas.
6. **Restauración y ciclo de vida:** Default, regla eliminada/desactivada, reconexión, cierre de foobar2000 y recuperación tras fallo.
7. **Diagnóstico:** logs configurables, estado del Bridge, secuencia de operaciones y copia íntegra del diagnóstico.
8. **Integración y validación:** arranque, reproducción activa, cambios de tema, stop/fallback, alternancia de modos, Default y cierre.

## Etapa 1 — resultado

- El esquema de configuración usa la versión 5 y cada regla contiene `mode` (`dark-accent` o `light-taskbar`) y `color` (`#RRGGBB`).
- Los esquemas anteriores se migran al modo `dark-accent`; no se infiere un color a partir de los tokens del tema.
- El administrador muestra un selector de modo por regla y conserva un único selector de color Accent.
- El protocolo nativo 1.3 define consultas de capacidades/estado, aplicación tipada y restauración.
- La ejecución real de los nuevos modos, su coordinador y la restauración nativa pertenecen a las etapas siguientes.

## Etapa 2 — resultado

- Se centralizó el arranque de los controladores de apariencia en una secuencia determinista.
- Theme Engine se inicializa primero; después Theme Auto-Presets resuelve el contexto de reproducción actual; por último Windows Color Auto Presets comienza a consumir el tema efectivo.
- Se eliminó la dependencia de que dos efectos React separados se ejecuten en el orden esperado.
- El desmontaje libera primero Windows Color Auto Presets y después Theme Auto-Presets.
- Se añadieron pruebas para orden de arranque, error de inicialización, cancelación y limpieza inversa.
- La resolución continúa usando ThemeService como estado efectivo; no se consulta previewTheme ni se duplican las reglas de pista/carpeta.
- La aplicación nativa de los modos sigue pendiente de las etapas de coordinador y Bridge. Los modos nuevos no deben enviarse como solicitudes legacy de Accent solamente.

## Etapa 3 — resultado

- Se añadió un coordinador de sesión nativa con cola serial, descarte de solicitudes obsoletas y deduplicación de intenciones ya confirmadas.
- Cada aplicación transmite un único par modo + color mediante los endpoints unificados de Windows Appearance.
- Cambiar de tema, modo o color no restaura entre medias: el Bridge conserva la primera línea base y actualiza únicamente los valores esperados de la sesión.
- La restauración completa se solicita una sola vez al entrar en Default, desactivar la función o quedar sin regla, y solo limpia el marcador tras confirmación nativa.
- El marcador persistente pasa de v1 (accent/taskbar) a v2 (appearance/taskbar). Los marcadores v1 se leen conservadoramente y se migran al actualizar el estado.
- Una sesión legacy de Taskbar Tint pendiente se restaura antes de transferir la propiedad a la sesión unificada.
- El coordinador mantiene la línea base marcada ante errores o pérdida de respuesta; no asume que el Bridge no aplicó el cambio.
- Los diagnósticos distinguen la lectura del registro, la notificación enviada y la confirmación visual. La confirmación visual permanece como no verificada.
- Se añadieron pruebas para los dos modos, cambios de modo sin restauración intermedia, deduplicación, errores, restauración completa y migración del marcador anterior.

La aplicación de los valores y la notificación nativa están conectadas; la confirmación visual en el escritorio y el ciclo completo de cierre/recuperación quedan para las etapas de validación y ciclo de vida.

## Etapa 4 — modo Color personalizado

- La regla efectiva se envía como una intención explícita `dark-accent` + color `#RRGGBB` por el endpoint unificado de Windows Appearance. El controlador no usa los endpoints legacy de Accent ni Taskbar Tint para esta regla.
- El Bridge establece `AppsUseLightTheme=0`, `SystemUsesLightTheme=0` y `Personalize\\ColorPrevalence=1`, junto con los valores Accent y la paleta que consume Windows.
- La respuesta nativa expone por separado la lectura verificada, la notificación enviada y la sesión de recuperación activa. El estado permite consultar modo oscuro, Accent solicitado y preferencia de Accent visible en Inicio/barra de tareas.
- La transición de modo claro a modo oscuro vuelve a habilitar la prevalencia de Accent sin reemplazar la línea base original de la sesión.
- Se ampliaron las pruebas nativas para ejercer el contrato tipado `DarkAccentVisible` y las pruebas de CrayonShell para cubrir capacidades, estado, aplicación, restauración, autenticación y rechazo de intenciones no válidas.
- Se conserva la exclusión de `DWM\\ColorPrevalence` y `DWM\\EnableWindowColorization`; las preferencias independientes de barras de título y bordes no se modifican.

**Límite de validación:** CI verifica los valores escritos y leídos, la notificación y la sesión nativa. No mide los píxeles de la barra de tareas ni demuestra que Explorer haya completado el repintado; `visualConfirmation` permanece en `not-verified` hasta una observación visual en Windows.

## Etapa 5 — modo claro de Windows con taskbar neutral

- La regla `light-taskbar` se envía por la sesión unificada de Windows Appearance; no compone los endpoints legacy de Accent y Taskbar Tint.
- Windows Bridge establece `AppsUseLightTheme=1` y `SystemUsesLightTheme=1`.
- `Personalize\\ColorPrevalence=0` evita aplicar el Accent elegido como tinte de Inicio/barra de tareas.
- El color manual se conserva en los valores Accent de DWM y Explorer y en las ocho entradas de `AccentPalette`; no se borra ni se sustituye por el color del tema.
- La preferencia independiente de títulos y bordes (`DWM\\ColorPrevalence` y `DWM\\EnableWindowColorization`) queda fuera de la operación.
- El cambio desde modo oscuro reutiliza la misma línea base. Alternar de nuevo al modo oscuro actualiza los valores esperados sin recapturar el estado original.
- Se reforzaron las pruebas nativas para comprobar el readback de ambos valores de modo claro, el Accent retenido en DWM/Explorer/paleta completa y la invariancia de los valores DWM de títulos/bordes. Las pruebas existentes de CrayonShell cubren resolución explícita del modo claro, transición dark → light sin restauración intermedia y envío del payload tipado.
- La restauración final sigue devolviendo los valores todavía administrados a la primera línea base y preservando los cambios externos.

**Validación visual manual:** el usuario confirmó en un escritorio Windows que el modo claro funciona como se esperaba. El campo técnico `visualConfirmation` del Bridge sigue siendo `not-verified`, porque el proceso no dispone de una señal automática que inspeccione los píxeles finales.

## Etapa 6 — restauración, recuperación y ciclo de vida

- La sesión nativa pertenece al journal durable del Bridge, no al ciclo de vida del coordinador React.
- CrayonShell escribe el marcador persistente de restauración antes de aplicar el primer cambio. Solo lo limpia después de recibir confirmación de restauración; si Bridge está desconectado o falla la restauración, conserva el marcador para reintentar. El sondeo de conexión vuelve a intentar automáticamente la restauración cuando el estado queda parcial y el tema objetivo está inactivo, incluso si el servicio HTTP nunca perdió conexión. No repite automáticamente una aplicación fallida mientras siga seleccionada una regla activa.
- Al cerrar foobar2000, el componente Bridge detiene el servicio y envía `Shutdown` al helper. El helper intenta restaurar la sesión unificada de apariencia antes de finalizar.
- Si el canal IPC se interrumpe inesperadamente, el helper también intenta restaurar. Si el proceso termina abruptamente, el journal durable se reconcilia al iniciar el siguiente helper, antes del mensaje `HELLO`.
- Cuando el supervisor reinicia un helper mientras Bridge sigue activo, primero se recupera la línea base durable y luego el componente vuelve a aplicar su última intención en memoria.
- Un journal activo vuelve a enviar la notificación de Windows en cada intento de recuperación, incluso si un intento anterior ya restauró los valores pero falló al notificar o limpiar el journal. Los journals parciales permanecen disponibles hasta completar la restauración.
- Los cambios externos se preservan y se reportan; no se sustituyen por la línea base antigua.
- Se añadieron pruebas nativas para recuperación parcial y reintento de notificación, además de pruebas CrayonShell para conservar/reintentar el marcador tras desconexión y fallos de Bridge y para no descartar la sesión al detener el coordinador.
- Bridge registra en Windows Event Log los fallos de restauración durante el cierre o la pérdida del canal IPC, así como conflictos de propiedad externa.

**Límite:** un cierre forzado o una interrupción del sistema no puede ejecutar limpieza síncrona. En ese caso, la recuperación usa el journal durable al volver a iniciar el helper. El diagnóstico interactivo y copiable se desarrolla en la Etapa 7.

## Etapa 7 — diagnóstico y observabilidad

- La consola de Windows Assets muestra el estado de Windows Bridge y Windows Agent, incluido PID del helper, instancia, versión/build del sistema, proveedor nativo y estado de recuperación del journal.
- Se expone la lectura nativa completa de capabilities y Windows Appearance status devuelta por Bridge.
- El registro de operaciones guarda hasta 250 eventos estructurados en el perfil local. Por defecto está activado cuando no existe una preferencia previa; el usuario puede pausar/reanudar la captura y limpiar el registro. La interfaz muestra los últimos 80 eventos.
- El registro sigue resolución del preset, conexión/heartbeat, cambios de estado del Bridge, persistencia de marcas de restauración, solicitudes y resultados de apply/restore, errores de operación y actualización manual de diagnósticos.
- Cada evento tiene timestamp, nivel, nombre y detalles estructurados. El coordinador preserva código, HTTP status, Win32 error y payload nativo cuando una petición falla; el reporte exportado no contiene credenciales Bearer ni el token del descriptor.
- Se añadió **Copiar diagnóstico** para exportar el estado actual del controlador, Bridge/Agent, capacidades, estado nativo, marcas de recuperación y el registro completo.
- Windows Bridge escribe al Windows Event Log los resultados de cada apply/restore: modo, Accent, resultado nativo, valores observados, readback, notificación, sesión y conflictos de propiedad. Los fallos se clasifican como Error y los conflictos externos como Warning.
- Los fallos HTTP de apply/restore conservan en su JSON los indicadores nativos para que CrayonShell pueda mostrarlos y exportarlos sin perder detalle.

**Separación de canales:** el interruptor de captura controla el registro local de CrayonShell. Los eventos nativos de Windows Event Log permanecen disponibles como canal del sistema y no se desactivan desde la interfaz.

**Límite:** el diagnóstico distingue valores solicitados, readback, notificación y sesión, pero no inspecciona los píxeles finales de la barra de tareas. `visualConfirmation` continúa como `not-verified`.

**Validación CI de Etapa 7 — ejecución 50165875389:**

- Las pruebas de persistencia y secuencia del registro, pausa/reanudación/limpieza, y conservación de errores nativos estructurados aprobaron.
- Suite global: **836 pruebas, 811 aprobadas y 25 fallidas**. Las 25 fallas corresponden a módulos ajenos a Windows Color Auto Presets.
- `Build production files`: correcto.
- La ejecución queda globalmente en `failure` por esas 25 pruebas preexistentes; no se declara verde la suite completa.


## Etapa 8 — integración y validación final

- Se conserva un único punto de arranque en `App.jsx`: Theme Engine se inicializa, Theme Auto-Presets resuelve el contexto actual y solo después Windows Color Auto Presets empieza a consumir el tema efectivo.
- Se añadió una prueba de integración entre el bootstrap y el controlador real de Windows Color Auto Presets. Verifica que la primera aplicación use el tema publicado durante el arranque, que el cambio entre `light-taskbar` y `dark-accent` no restaure ni recapture la línea base, que Default restaure una sola vez y que el desmontaje libere primero Windows Color Auto Presets y luego Theme Auto-Presets.
- La tarjeta de diagnóstico de Windows Bridge ahora muestra el estado de salud publicado por el servicio. Un HTTP 5xx se presenta como **Con problemas**, aunque la conexión HTTP siga abierta; el indicador de Windows Agent permanece separado.
- Se amplió la prueba del Bridge para comprobar la distinción entre transporte conectado y salud degradada.

### Validación manual pendiente en Windows

1. Iniciar foobar2000 con una pista activa que resuelva una regla y comprobar que se aplica la regla de ese tema desde el arranque.
2. Iniciar sin reproducción activa y comprobar que no se aplica una regla de una pista anterior.
3. Cambiar entre temas con reglas `dark-accent` y `light-taskbar`; comprobar Accent visible en modo oscuro y taskbar blanca con texto negro en modo claro.
4. Hacer varios cambios rápidos y verificar que no aparece una restauración intermedia ni se pierde la línea base.
5. Detener la reproducción y comprobar el fallback efectivo; entrar en Default, desactivar la función o eliminar una regla y verificar la restauración.
6. Desconectar y reconectar Windows Bridge con una regla activa y durante una restauración pendiente; comprobar el reintento sin perder el journal.
7. Cerrar foobar2000 con una regla aplicada y comprobar la restauración del estado original. Volver a abrirlo con reproducción activa y repetir la verificación de arranque.
8. En Windows Assets, revisar el estado de Bridge/Agent, copiar el diagnóstico y comprobar que la secuencia coincide con los cambios observados. Revisar el registro **Application** de Windows Event Viewer para los eventos del Agent.

La confirmación visual de Explorer/taskbar se debe marcar como comprobada solo después de observarla en el escritorio. CI no puede confirmar píxeles ni sustituye esta comprobación.

**Validación CI de Etapa 8 — ejecución 50167275488:**

- Suite: **837 tests, 812 aprobados y 25 fallidos**.
- La nueva prueba `integra el tema inicial publicado antes de aplicar, alterna modos y restaura al entrar en Default` aprobó.
- Los 25 fallos restantes están en backgrounds, capítulos/CUE, metadatos de Windows, sincronización de playlist/carpetas, operaciones de archivos y herramientas multimedia. No hay un fallo reportado en los tests de Windows Color Auto Presets de esta ejecución.
- `npm run build` y `scripts/verify-build.mjs`: correctos.
- La suite global queda en `failure`; no se declara verde.

**Estado de etapa:** integración y cobertura completadas. La validación visual y de ciclo de vida en el escritorio Windows queda pendiente. No se modifican los 25 módulos ajenos dentro de esta integración; cualquier corrección posterior se limita a los tests que fallen y a su causa concreta.

## Pull requests

- Windows Bridge: [PR #3](https://github.com/mhz698a/foo_crayonshell_windows_bridge/pull/3)
- CrayonShell: [PR #33](https://github.com/mhz698a/fb2k-CrayonShell/pull/33)
