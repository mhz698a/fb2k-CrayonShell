# Modos de apariencia de Windows — plan y contrato

## Objetivo

Extender Windows Color Auto Presets para que cada tema de CrayonShell pueda seleccionar una de estas modalidades de apariencia de Windows:

1. **Usar Color personalizado**: Windows en modo oscuro, con el color hexadecimal de la regla aplicado mediante el Windows Accent Engine. Se mantiene la colorización nativa de Inicio y la barra de tareas.
2. **Usar modo claro de Windows**: Windows en modo claro nativo, con la barra de tareas blanca y texto/iconos oscuros. Se conserva el color Accent elegido en la regla y se mantiene desactivada su visualización en Inicio/barra mediante la preferencia nativa de Windows; no se aplica un tinte artificial a la barra.

La modalidad pertenece a la regla del tema. No depende de cómo esté construido el tema visual de CrayonShell.

Este documento define el contrato para la ampliación. La implementación se dividirá en las etapas descritas al final. No se debe modificar el Bridge de operaciones de archivos `foo_crayonshell_bridge`.

## Alcance y límites

- Se modifica el administrador de Windows Color Auto Presets y su proveedor global de ajustes.
- La aplicación de cambios del sistema se realiza exclusivamente mediante `foo_crayonshell_windows_bridge`.
- El frontend no escribe directamente en el Registro ni controla Explorer.
- No se requiere elevación de privilegios: el alcance es HKCU del usuario actual.
- No se modifican transparencia, contraste, fondos, barras de título ni bordes de ventana.
- No se reactiva el antiguo destino Taskbar Tint para estas reglas. El modo personalizado utiliza Windows Accent; el modo claro utiliza la apariencia nativa de Windows.
- La ausencia del Bridge nunca debe impedir que foobar2000 arranque, reproduzca audio o cambie de tema.

## Modelo funcional de las reglas

Cada tema admite una sola regla de apariencia.

### Usar Color personalizado

Contrato lógico:

```js
{
    mode: 'custom-color',
    color: '#RRGGBB'
}
```

Comportamiento:

- Establecer el modo de aplicaciones en oscuro.
- Establecer el modo del sistema en oscuro.
- Aplicar el color hexadecimal mediante Windows Accent Engine.
- Mantener habilitada la preferencia nativa de color Accent en Inicio y la barra de tareas que administra el Accent Engine.
- No utilizar el antiguo Taskbar Tint.

Los dos valores de modo claro/oscuro deben quedar en `0` (oscuro) durante esta modalidad. El color se valida como `#RRGGBB` y es obligatorio.

### Usar modo claro de Windows

Contrato lógico:

```js
{
    mode: 'windows-light',
    color: '#RRGGBB' // Accent elegido para Windows Light
}
```

Comportamiento:

- Reemplazar el color Accent interno y las ocho entradas de AccentPalette por el RGB elegido para la regla `windows-light`, en vez de dejar valores RGB del preset anterior.
- Suspender su visualización en Inicio/barra mediante `REG_DWORD 0` en `Personalize\\ColorPrevalence`; verificar la lectura posterior de todos los valores y notificar a Windows.
- Mantener activo el journal de Accent y la instantánea original; no restaurar ni eliminar la sesión al entrar en modo claro.
- Si la primera regla activa es Windows Light, crear la instantánea de Accent antes de modificar la preferencia.
- Establecer el modo de aplicaciones en claro.
- Establecer el modo del sistema en claro.
- Aplicar el color hexadecimal configurado para `windows-light` como Accent interno, pero mantener `ColorPrevalence=0` para ocultarlo en Inicio/barra. No aplicar Taskbar Tint.
- Dejar que Windows represente la barra de tareas mediante su apariencia clara nativa.

Los dos valores de modo claro/oscuro deben quedar en `1` (claro) durante esta modalidad. La apariencia clara nativa es la que debe producir la barra blanca con texto e iconos oscuros; no se simulará ese resultado pintando la barra.

### Temas sin regla, Default y desactivación

- Un tema sin regla no mantiene una apariencia impuesta por CrayonShell.
- El tema Default es una instrucción de liberación/restauración; no admite una regla.
- Desactivar el interruptor global restaura los cambios que sigan siendo propiedad de CrayonShell.
- Eliminar una regla del tema activo provoca la misma transición de liberación.
- Guardar un borrador en el administrador no debe realizar cambios en Windows.

## Contrato del Registro de Windows

Los valores de apariencia a administrar se encuentran en:

`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize`

| Valor | Tipo | Dato oscuro | Dato claro | Función |
|---|---|---:|---:|---|
| `AppsUseLightTheme` | REG_DWORD | 0 | 1 | Preferencia de color de las aplicaciones |
| `SystemUsesLightTheme` | REG_DWORD | 0 | 1 | Preferencia de color del sistema |

La documentación de Microsoft identifica ambos valores y su significado. Su lectura/escritura debe encapsularse en el nuevo Windows Appearance Engine; no se exponen rutas ni valores del Registro al frontend.

El motor debe preservar el estado original exacto de ambos valores, incluyendo:
- Si el valor no existía.
- Su tipo original.
- Sus bytes originales.
- El último dato escrito por CrayonShell.

La ausencia de alguno de estos valores no se debe sustituir por una conjetura ni por un valor predeterminado artificial.

### Separación estricta de Color Accent

El Windows Accent Engine existente ya administra la preferencia:

`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize\\ColorPrevalence`

Esta preferencia corresponde a **Mostrar color de énfasis en Inicio y la barra de tareas** y forma parte de la sesión de Accent existente.

No debe confundirse con:

`HKCU\\Software\\Microsoft\\Windows\\DWM\\ColorPrevalence`

Este último valor corresponde a la colorización de barras de título y bordes de ventana. Queda expresamente fuera del alcance y no se debe modificar.

El modo personalizado debe reutilizar la escritura/restauración de Accent que ya existe. El modo claro utiliza el mismo Accent Engine para aplicar el color elegido en la regla `windows-light` a todos los valores internos (incluida `AccentPalette`) y mantener `ColorPrevalence=0`; así se conserva el énfasis elegido sin volverlo visible en Inicio/barra. La operación conserva el journal y la instantánea originales. Al salir de la sesión administrada, el restore devuelve los datos originales exactos o elimina los valores que originalmente no existían. No se crea una segunda propiedad ni un segundo journal para `ColorPrevalence`.

## Transiciones obligatorias

Todas las transiciones se serializan. No se permite ejecutar simultáneamente operaciones de Appearance y Accent que compitan por la apariencia del sistema.

### Activación desde Theme Auto-Presets

- Theme Auto-Presets es el único componente que resuelve la pista de reproducción y cambia el tema efectivo.
- Windows Color Auto Presets no debe escuchar directamente `trackChanged` ni `stopped`. Reacciona a las actualizaciones confirmadas de ThemeService y resuelve Accent a partir de ese tema.
- Al iniciar CrayonShell, Playback Controller debe completar su lectura inicial y publicar el contexto de la pista activa antes de iniciar Windows Color Auto Presets. Así, el primer Accent se calcula con el tema ya resuelto por Theme Auto-Presets, no con el tema persistido anterior.
- Los cambios de pista y las detenciones solo provocan una nueva aplicación de Accent cuando Theme Auto-Presets confirma un cambio del tema efectivo. No se mantienen dos rutas de activación paralelas.


| Origen | Destino | Secuencia obligatoria |
|---|---|---|
| Sin sesión | Color personalizado | Aplicar modo oscuro; después aplicar Accent |
| Sin sesión | Modo claro | Capturar baseline; aplicar el Accent de la regla a todos los valores Accent; mantener ColorPrevalence=0; después aplicar modo claro |
| Color personalizado | Modo claro | Reemplazar el RGB anterior por el Accent de la regla, mantener ColorPrevalence=0 y el journal Accent activo; después aplicar modo claro |
| Modo claro | Color personalizado | Aplicar modo oscuro; después reutilizar el journal, reactivar Accent y aplicar el color |
| Cualquier modalidad | Tema sin regla / Default | Restaurar Accent y después Appearance |
| Cualquier modalidad | Aplicación global desactivada | Restaurar Accent y después Appearance |
| Cualquier modalidad | Cierre de foobar2000 | Restauración nativa de ambos motores |

La secuencia no debe borrar la sesión original de Appearance al cambiar de oscuro a claro o viceversa. Mientras CrayonShell conserve la propiedad de la sesión, el motor debe actualizar el estado aplicado esperado sin reemplazar la instantánea original.

Si una fase falla:
- No se informa la transición como aplicada.
- No se aplica la siguiente fase cuando su precondición no se confirmó.
- Se conserva toda marca/journal necesaria para recuperar.
- Si una restauración falla, la aplicación de la modalidad contraria queda bloqueada hasta reconciliar la restauración pendiente.
- Los errores de Appearance y Accent se informan por separado.


### Reintentos de Windows Accent

Una respuesta `deferred-by-focus` o `applied=false` no confirma que el Accent se haya aplicado. CrayonShell conserva la operación como pendiente, realiza reintentos con espera progresiva y después vuelve a reconciliarla durante las comprobaciones de conexión. Solo `status=applied`, el RGB solicitado, la lectura posterior y la notificación confirmadas permiten marcar Accent como aplicado. Los reintentos de Accent no deben volver a aplicar Appearance si el modo correspondiente ya fue confirmado.

## Propiedad, restauración y ciclo de vida

### Journal del Windows Appearance Engine

Se utilizará un journal durable independiente, previsto como `appearance-recovery.bin`, dentro del directorio protegido del Windows Bridge.

Debe registrar:
- Versión del esquema.
- Estado original exacto de `AppsUseLightTheme` y `SystemUsesLightTheme`.
- Estado esperado escrito por CrayonShell.
- Estado de sesión y operación pendiente.
- Datos necesarios para una restauración repetible.

La restauración será ownership-aware: solo se revierte un valor cuyo contenido actual siga coincidiendo con el último contenido escrito por CrayonShell. Un cambio externo posterior del usuario o de Windows se conserva y se comunica como conflicto.

El journal no se elimina hasta completar la restauración y su verificación. Una restauración parcial debe poder reintentarse sin perder la instantánea original.

### Coordinación con Accent

Appearance y Accent tienen journals separados y responsabilidades no solapadas:

- Appearance: `AppsUseLightTheme` y `SystemUsesLightTheme`.
- Accent: color, paleta y preferencia de colorización de Inicio/barra de tareas ya administradas por el motor existente. La suspensión temporal para Windows Light conserva este mismo journal.

El controlador de CrayonShell conserva marcas durables que indiquen qué motores podrían necesitar restauración. Una marca ausente, corrupta o ambigua se interpreta de manera conservadora y no permite olvidar una sesión potencialmente activa.

### Cierre y recuperación

La restauración no depende de React, de `beforeunload` ni de que WebView2 permanezca abierto.

El Windows Agent debe restaurar Appearance y Accent durante:
- El comando de apagado ordenado del Bridge.
- La detección de terminación/desconexión del proceso anfitrión.
- La recuperación del journal al iniciar una nueva instancia del helper.

La recuperación debe completarse antes de aceptar nuevas solicitudes de aplicación. Si un journal no puede recuperarse, la capacidad afectada permanece bloqueada y el error se expone en los diagnósticos.

## Contrato de integración

### CrayonShell

- ThemeService sigue siendo la única fuente del tema efectivo.
- Windows Color Auto Presets conserva el opt-in global.
- Cada regla define `mode`; solo `custom-color` contiene `color`.
- La aplicación se realiza desde el controlador existente, mediante una cola secuencial.
- La ausencia del Bridge conserva los ajustes y las marcas de recuperación sin afectar el reproductor.
- El administrador muestra y edita borradores; solo Guardar persiste reglas.
- El guardado de la configuración no se confundirá con la confirmación de aplicación del sistema.

### Windows Bridge

Se añadirá un subsistema tipado de Appearance al protocolo existente, con operaciones equivalentes a:
- Consultar capacidades y estado.
- Aplicar modalidad `dark` o `light`.
- Restaurar la sesión de Appearance.
- Consultar resultado/error de operaciones.

Las operaciones HTTP autenticadas y los mensajes IPC deben usar tipos y enumeraciones cerrados. No se aceptan rutas de Registro, comandos o nombres de valores arbitrarios enviados desde JavaScript.

El helper conserva todas las operaciones de sistema fuera del hilo de interfaz de foobar2000. Se mantienen el listener loopback, la autenticación, las ACL y el versionado existentes.

## Criterios de aceptación globales

1. Una regla `custom-color` deja aplicaciones y sistema en modo oscuro y aplica el color personalizado en Inicio/barra de tareas.
2. Una regla `windows-light` deja aplicaciones y sistema en modo claro, establece y verifica `Personalize\\ColorPrevalence=0`, conserva el Accent seleccionado en CrayonShell y mantiene la barra/Inicio sin color de énfasis visible.
3. Cambiar entre ambas modalidades no pierde la instantánea original.
4. Default, tema sin regla y desactivación global restauran los valores originales.
5. El cierre ordenado y la finalización inesperada de foobar2000 no dejan cambios abandonados.
6. Los valores originalmente ausentes vuelven a quedar ausentes cuando se restaura la sesión.
7. Los cambios externos del usuario no se sobrescriben durante la restauración.
8. Nunca se escribe `DWM\\ColorPrevalence` ni se altera la preferencia independiente de barras de título/bordes.
9. No se utiliza Taskbar Tint para simular el modo claro.
10. Una falla del Bridge no interrumpe reproducción ni navegación de CrayonShell.

## Etapas

### Etapa 0 — Contrato y arquitectura
- [x] Definir las dos modalidades y sus datos.
- [x] Delimitar los valores del Registro y su propiedad.
- [x] Definir coordinación Appearance/Accent, transición y restauración.
- [x] Definir el ciclo de vida del helper y criterios de aceptación.
- [x] Documentar la separación de responsabilidades en ambos repositorios.

**Resultado:** contrato funcional y técnico aprobado. No incluye implementación de código.

### Etapa 1 — Administrador de presets

- [x] Incorporar el selector `Usar Color personalizado` / `Usar modo claro de Windows` en cada regla de tema.
- [x] Mostrar el selector hexadecimal únicamente para Color personalizado.
- [x] Mostrar la vista explicativa de barra blanca y modo claro nativo para `windows-light`.
- [x] Mantener guardado explícito, aislamiento del borrador y eliminación de reglas.
- [x] Extender de forma retrocompatible el normalizador actual para almacenar `mode`, interpretando reglas antiguas como `custom-color`.
- [x] Proteger el controlador actual: `windows-light` queda como intención guardada pendiente, no envía un color vacío a Accent y libera una sesión Accent anterior si existe.

**Límite de esta etapa:** el administrador puede guardar ambas modalidades. `windows-light` todavía no modifica la apariencia de Windows. `custom-color` conserva la aplicación Accent existente, pero el cambio automático a modo oscuro para aplicaciones y sistema también queda pendiente del Appearance Engine. La aplicación nativa de ambas modalidades se completará con las etapas del Bridge y el controlador. El esquema continúa en versión 4; el versionado formal y la migración desde versión 4 permanecen en la Etapa 2.

### Etapa 2 — Migración del esquema

- [x] Incrementar el proveedor de Windows Color Auto Presets de versión 4 a versión 5.
- [x] Migrar reglas v4 basadas en `target` a `mode: 'custom-color'`, preservando el color hexadecimal.
- [x] Conservar `windows-light` durante la migración, eliminando campos de color residuales.
- [x] Migrar automáticamente el almacenamiento local v4 al leerlo y persistir el sobre v5.
- [x] Mantener las migraciones anteriores de versiones 1, 2 y 3.
- [x] Permitir importar respaldos de proveedor v4; el preview informa `migrated` y la aplicación guarda v5.
- [x] Exportar los ajustes actuales como proveedor v5 sin cambiar el formato global de respaldo (continúa en versión 1).

**Resultado:** almacenamiento local y Settings Backup/Restore utilizan el mismo modelo v5. Los datos v4 mantienen colores y modos claros; los temas sin regla siguen sin obtener reglas implícitas. Las pruebas unitarias para migración local, proveedor y respaldo v4 quedaron actualizadas; su ejecución no se ha confirmado en esta rama.

### Etapa 3 — Windows Appearance Engine
- [x] Implementar lectura/captura de los dos valores de apariencia.
- [x] Implementar aplicación de claro/oscuro y notificación a Windows.
- [x] Implementar verificación de lectura posterior y diagnóstico de la aplicación.
- [x] Implementar journal independiente, protegido, versionado y restauración ownership-aware.
- [x] Mantener la ausencia original de valores y tipos/datos exactos.
- [x] Exponer capacidades, estado, Apply y Restore por IPC 1.4 y HTTP autenticado.
- [x] Recuperar el journal antes del HELLO y restaurar en Shutdown/desconexión del host.

**Resultado:** el motor Appearance administra exclusivamente `AppsUseLightTheme` y `SystemUsesLightTheme`; no modifica `DWM\ColorPrevalence` ni `Personalize\ColorPrevalence`. La preferencia de Inicio/barra en `Personalize\ColorPrevalence` sigue siendo propiedad exclusiva del Accent Engine, que ahora ofrece la suspensión temporal requerida por Windows Light. Los errores de escritura, notificación o restauración conservan el journal y bloquean nuevas modalidades hasta reconciliar el estado. Las pruebas nativas del motor, IPC y parser HTTP quedaron incorporadas; no se han ejecutado en esta etapa.

### Etapa 4 — Integración nativa y ciclo de vida
- [x] Añadir mensajes IPC 1.4, endpoints HTTP y capacidades de Appearance.
- [x] Añadir endpoint nativo de suspensión de Start/taskbar Accent para preparar el modo claro, conservando el journal original.
- [x] Exponer en el cliente de Bridge las operaciones de capacidades, estado, Apply y Restore.
- [x] Coordinar las transiciones desde CrayonShell con Windows Accent Engine en una cola secuencial.
- [x] Incorporar restauración en Shutdown y desconexión del host.
- [x] Ejecutar recuperación del journal antes de aceptar nuevas operaciones.
- [x] Evitar la modificación de DWM ColorPrevalence y el uso de Taskbar Tint para las reglas nuevas.

### Etapa 5 — Controlador CrayonShell
- [x] Resolver `mode` desde la regla del tema efectivo.
- [x] Para `custom-color`, confirmar Dark antes de aplicar Accent.
- [x] Para `windows-light`, conservar el Accent elegido en la regla, mantenerlo oculto en Inicio/barra con `ColorPrevalence=0` y el journal Accent activo, y restaurar sesiones Taskbar Tint heredadas antes de aplicar Light.
- [x] En Default, tema sin regla o desactivación global, restaurar Accent y después Appearance.
- [x] Ampliar las marcas persistentes de restauración a Appearance (formato v2), migrando marcas v1 sin perder Accent/Taskbar.
- [x] Bloquear modalidades nuevas ante restauraciones pendientes o conflictos de propiedad.
- [x] Mantener la sincronización con ThemeService, la cola existente y los reintentos del Bridge.

**Resultado de las etapas 4 y 5:** las dos modalidades ya se aplican desde la regla del tema efectivo. En Windows Light, el Accent Engine desactiva y verifica temporalmente ColorPrevalence sin perder la instantánea original; el modo claro solo se aplica después de esa confirmación. Al salir de la sesión, Accent recupera el valor original. Los cambios nativos se confirman antes de avanzar a la siguiente fase; las marcas se conservan ante errores, conflictos externos o pérdida de conexión. Las pruebas unitarias actualizadas aún no se han ejecutado en CI.

### Etapa 6 — Diagnóstico y cierre
- Mostrar modalidad efectiva, estado de Appearance, estado de Accent y restauración pendiente.
- Incorporar errores nativos diferenciados y marcas de tiempo.
- Actualizar documentación de uso y arquitectura.
- Cerrar la integración cuando se cumplan los criterios globales y se confirme el comportamiento en Windows 11 real.

## Fuera de alcance

- Cambiar los temas visuales internos de CrayonShell.
- Cambiar barras de título o bordes de ventanas.
- Cambiar transparencia, wallpaper, contraste o filtros de color.
- Reintroducir Taskbar Tint como destino de usuario.
- Modificar el Bridge de operaciones de archivos.
- Mantener una modalidad de Windows después de cerrar foobar2000.

## Referencias

- Microsoft Learn — valores de personalización y modos de color: https://learn.microsoft.com/en-us/windows/apps/develop/settings/settings-common
- Microsoft Support — el color Accent en Inicio/barra de tareas solo está disponible con modo oscuro o personalizado: https://support.microsoft.com/en-us/windows/experience/personalization/personalize-your-colors-in-windows

## Estado

- [x] Etapa 0 — Contrato funcional y especificación del Windows Appearance Engine, documentados en ambos repositorios.
- [x] Etapa 1 — Administrador por tema con selector de modalidad, edición condicional del color y vista explicativa del modo claro. El normalizador admite el nuevo modelo sin romper las reglas existentes; el controlador no intenta aplicar todavía el modo claro.
- [x] Etapa 2 — Migración de almacenamiento local y compatibilidad de Settings Backup/Restore del proveedor v4 a v5.
- [x] Etapa 3 — Windows Appearance Engine nativo, journal, IPC/HTTP y recuperación de ciclo de vida en Bridge.
- [x] Etapa 4 — Cliente HTTP de Appearance y coordinación secuencial Appearance/Accent.
- [x] Etapa 5 — Aplicación automática desde el controlador, marcas de restauración v2 y estados en la pantalla de ajustes.
- [ ] Etapa 6 — Diagnósticos finales y validación en Windows 11 real.

**Siguiente:** Etapa 6 — cerrar diagnósticos nativos, revisar resultados de compilación/pruebas y confirmar las transiciones en Windows 11.
