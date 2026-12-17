# Windows Color Auto Presets — plan de implementación

## Objetivo

Sincronizar el color de énfasis de Windows 11 y el tinte de la barra de tareas con el tema efectivo de CrayonShell, con restauración fiable cuando corresponda y sin bloquear la interfaz de foobar2000.

Este documento es la hoja de ruta funcional. Las etapas se implementarán incrementalmente y no se abrirá una PR nueva por cada etapa dentro del mismo repositorio.

## Decisiones de arquitectura

### 1. Bridge exclusivo

Se creará un proyecto y repositorio independiente:

- Nombre previsto: `foo_crayonshell_windows_bridge`.
- Propósito único: controlar el énfasis de Windows 11 y la apariencia de su barra de tareas.
- No se añadirán estas funciones a `foo_crayonshell_bridge`.
- No se modificarán, reutilizarán ni acoplarán sus módulos de operaciones de archivos.
- Ambos componentes podrán instalarse y ejecutarse simultáneamente.

El nuevo bridge seguirá el patrón técnico del bridge de archivos, adaptado a esta función:

- Componente C++ de foobar2000 para Win32/x86 y x64.
- Servicio HTTP limitado a `127.0.0.1`, con puerto dinámico.
- Token aleatorio generado con CNG para cada instancia.
- Validación estricta de Host, Origin y autorización.
- Descriptor de servicio en un directorio de perfil propio, con DACL restringida al usuario actual y LocalSystem.
- Parser HTTP estricto, límites de tamaño, workers acotados y apagado ordenado.
- Operaciones potencialmente largas como trabajos asíncronos con consulta de estado.
- Sin operaciones de registro, Explorer o sistema en el hilo de interfaz de foobar2000.

El descriptor y la identidad del servicio serán independientes de los utilizados por el bridge de archivos.

### 2. Helper de Windows independiente del proceso de foobar2000

El bridge podrá iniciar y supervisar un helper nativo, previsto como `CrayonShell.WindowsAgent.exe`.

Se separan por una razón de arquitectura: el componente de foobar2000 debe admitir x86 y x64, mientras que Explorer en Windows 11 x64 es un proceso x64. El helper x64 permite mantener una integración compatible con Explorer cuando foobar2000 sea de 32 bits.

El helper:

- Ejecutará las operaciones de Windows fuera del hilo de foobar2000.
- Recibirá instrucciones por Named Pipes locales con ACL del usuario actual y autenticación de sesión.
- Mantendrá un heartbeat y un canal de desconexión detectable.
- Supervisará el proceso anfitrión y la disponibilidad de Explorer.
- Restaurará el estado ante la desconexión o terminación inesperada del bridge.
- Informará capacidades, versión de Windows y errores concretos.

La primera plataforma objetivo será Windows 11 x64. La compatibilidad ARM64 no se dará por supuesta.

### 3. Dos destinos nativos, una sola regla activa

Windows Bridge conserva dos adaptadores internos de aplicación:

**Color de énfasis de Windows (Accent)**

- Cambia el color de énfasis del ámbito del usuario de Windows.
- Su alcance puede afectar superficies de Windows además de la barra; por eso el usuario debe escoger el color manualmente y evaluar su legibilidad.
- La sesión conserva la lógica existente de foco y restauración.

**Barra de tareas (Taskbar Tint)**

- Cambia el Brush XAML de la barra de tareas mediante el adaptador nativo existente.
- Permite color y alfa manuales.
- Conserva su supervisión de Explorer y su restauración.

CrayonShell ya no presenta estos destinos como dos switches independientes. Cada regla de tema selecciona exactamente uno. Al cambiar de destino, el controlador restaura el anterior y confirma la liberación de su propiedad antes de aplicar el siguiente. Nunca se mantienen ambos destinos aplicados por una misma sesión de presets.

### 4. Reglas de color definidas por el usuario

- Cada tema puede tener una sola regla explícita: `target`, `color` y `alpha`.
- `target` acepta `accent` o `taskbar`; no hay aplicación simultánea.
- `color` siempre es un valor sólido `#RRGGBB` elegido por el usuario.
- `alpha` solo afecta al destino `taskbar` y conserva el rango 0–255.
- Los tokens de color del tema se muestran en el administrador como referencia, pero no se copian, no se heredan y no sustituyen una regla ausente.
- Un tema sin regla no modifica Windows.
- Las reglas se guardan en el proveedor de ajustes globales, fuera de los JSON de tema.
- Default siempre significa liberar los cambios controlados por CrayonShell y recuperar la apariencia anterior.

## Etapas

### Etapa 0 — Contrato y arquitectura

**Alcance de esta etapa**

- Registrar estas decisiones y el ciclo de vida de cada subsistema.
- Definir el contrato del bridge, el helper, los estados y los mensajes de error.
- Definir la ubicación independiente del descriptor y del journal de recuperación.
- Documentar los límites de seguridad y de compatibilidad.
- Establecer los criterios de aceptación para cada etapa.

**Resultado:** arquitectura aprobada antes de empezar la implementación.

### Etapa 1 — Crear el repositorio y la base del Windows Bridge

- Crear el repositorio independiente `foo_crayonshell_windows_bridge`.
- Crear la solución C++ y la estructura de módulos.
- Configurar SDK de foobar2000 y compilaciones Win32/x86 y x64.
- Preparar CI para compilar y ejecutar las pruebas nativas del componente en ambas arquitecturas.
- Crear el esqueleto del helper Windows x64.
- Establecer versionado, empaquetado y documentación propios.
- Verificar que no exista dependencia de código ni de estado con `foo_crayonshell_bridge`.

**Resultado:** ambos bridges son proyectos independientes y pueden convivir.

### Etapa 2 — Servicio local, autenticación y canal IPC

- Implementar el servidor loopback con puerto dinámico.
- Implementar token CNG por instancia y descriptor protegido.
- Implementar validación de origen, Host y autorización.
- Implementar Named Pipes entre el componente y el helper, con ACL y autenticación de sesión.
- Implementar workers acotados, cola de trabajos, cancelación cuando sea segura y consulta de estado.
- Implementar endpoints tipados para consultar capacidades, iniciar/actualizar una sesión de color, consultar su estado y liberar la sesión.
- Rechazar rutas de registro arbitrarias, comandos de shell y parámetros no admitidos.
- Garantizar que las llamadas HTTP nunca esperen una operación de Explorer en el hilo de interfaz.

**Resultado:** comunicación segura y asíncrona, sin aplicar todavía cambios persistentes de apariencia.

### Etapa 3 — Windows Accent Engine

- Investigar y encapsular distintos proveedores de cambio de color según versión y compilación de Windows 11.
- Implementar detección de capacidades y selección de proveedor.
- Evaluar los valores de personalización del usuario, las claves relevantes y el mecanismo correcto de notificación/refresco del shell.
- Capturar antes de modificar los valores originales, incluyendo tipo, contenido y ausencia de valores.
- Aplicar el color solicitado con validación de formato y rango.
- Notificar los cambios a Windows mediante el mecanismo compatible con el proveedor seleccionado.
- Leer de vuelta el estado efectivo y devolver diagnóstico si Windows no confirma el cambio.
- Implementar restauración idempotente.

No se asumirá que escribir una sola clave del registro es suficiente para todas las compilaciones. Cada proveedor deberá declarar qué versiones soporta y qué valores modifica.

**Resultado:** cambio y restauración del énfasis de Windows, aislados del sistema de barra de tareas.

### Etapa 4 — Taskbar Tint Engine

- Integrar en el repositorio exclusivo la implementación necesaria basada en TranslucentTB.
- Fijar la revisión upstream utilizada y conservar avisos, licencia y modificaciones.
- Mantener la integración XAML/Explorer dentro del helper de arquitectura compatible.
- Aplicar color y alfa personalizados a la barra de tareas.
- Limitar el alcance a la barra de tareas; no cambiar Inicio, el fondo ni otras superficies.
- Detectar ausencia, reinicio o incompatibilidad de Explorer.
- Reaplicar el tinte después de reinicios de Explorer cuando la versión sea compatible.
- Desactivar únicamente Taskbar Tint ante una incompatibilidad, sin afectar Accent Color ni foobar2000.
- No modificar ni tomar control de una instalación externa de TranslucentTB.

**Resultado:** tinte de la barra de tareas controlado por CrayonShell y aislado del resto de Windows.

### Etapa 5 — Sesiones, foco, recuperación y propiedad de cambios

- Implementar la máquina de estados de la sesión: inactiva, capturando, aplicada, restaurando, recuperada y error.
- Detectar el foco real de la ventana de CrayonShell/foobar2000 mediante eventos de ventana de Windows; no depender solamente del foco interno de React.
- Supervisar la vida del proceso anfitrión con un handle de proceso y heartbeat.
- Guardar un journal atómico antes del primer cambio del sistema.
- Registrar valores originales, valores aplicados, proveedor, proceso propietario y versión del esquema.
- Restaurar al perder el foco, cambiar a Default, cerrar foobar2000 o perder el canal IPC.
- En el siguiente inicio, detectar sesiones incompletas y recuperar antes de permitir una nueva aplicación.
- Si el usuario modifica manualmente una preferencia mientras está activa la sesión, detectar el cambio externo y actualizar la referencia de restauración o suspender esa propiedad; nunca sobrescribir silenciosamente una modificación posterior del usuario.
- Hacer que la restauración sea segura aunque se ejecute más de una vez.

**Resultado:** los cambios no quedan abandonados después de un cierre inesperado, reinicio del helper o reinicio de Explorer.

### Etapa 6 — Integración con Theme Engine y Theme Auto Presets

- Crear el servicio frontend para descubrir, autenticar y consultar el nuevo bridge.
- Leer el tema efectivo desde Theme Service, no duplicar el catálogo de temas.
- Escuchar cambios manuales, cambios de Default y cambios automáticos.
- Resolver una regla explícita del tema efectivo y enviar solamente su destino y color manual.
- Enviar al helper el estado de foco y el estado de ejecución requerido.
- Coordinar una sola transición de destino a la vez, restaurando el anterior antes de aplicar el siguiente y sin bloquear React ni WebView2.
- Tratar la ausencia del bridge como una capacidad no disponible: CrayonShell debe seguir funcionando normalmente.

**Resultado:** el tema efectivo gobierna los colores del sistema sin alterar el funcionamiento del reproductor.

### Etapa 7 — Administrador modal de presets por tema

La sección Windows Color de Settings presenta el estado general y abre un diálogo dedicado a las reglas:

- Activar/desactivar la aplicación automática de reglas.
- Enumerar todos los temas integrados y personalizados en el administrador modal.
- Mostrar los tokens de color y sus valores como referencia visual.
- Añadir, editar o eliminar una regla por tema.
- Elegir un único destino por regla: barra de tareas o color de énfasis de Windows.
- Definir un color hexadecimal manual; no inferirlo desde `theme.tokens.accent`.
- Ajustar alfa 0–255 solo para reglas dirigidas a la barra de tareas.
- Guardar el borrador explícitamente antes de permitir su aplicación.
- Mostrar el estado del Bridge, compatibilidad de destinos y restauración pendiente.
- Ofrecer restauración manual del estado de Windows.

La interfaz no mostrará una operación como aplicada hasta recibir confirmación del bridge.

**Resultado:** configuración explícita y diagnóstico visible desde CrayonShell.

### Etapa 8 — Distribución, actualización y compatibilidad

- Empaquetar el componente foobar2000 para x86 y x64.
- Distribuir el helper x64 junto con el componente, con extracción controlada a una ubicación del perfil protegida.
- Versionar el protocolo HTTP, el descriptor y el IPC.
- Implementar actualización sin dejar sesiones activas ni reemplazar un helper que esté ejecutándose.
- Incorporar logs acotados y diagnósticos de Windows, proveedor y Explorer.
- Definir matriz de compatibilidad por compilación de Windows 11.
- Verificar instalación, actualización, desactivación, restauración y convivencia con el bridge de archivos.
- Documentar la licencia y los avisos de terceros.

**Resultado:** paquete reproducible, actualizable y con compatibilidad declarada.

## Reglas de implementación para todas las etapas

1. No modificar `foo_crayonshell_bridge`; queda reservado exclusivamente para operaciones de archivos.
2. No ejecutar escrituras de registro, comunicación con Explorer, espera de procesos ni operaciones de barra de tareas en el hilo de interfaz de foobar2000.
3. Toda operación externa debe ser acotada, asíncrona, cancelable cuando sea seguro y devolver errores identificables.
4. La ausencia o fallo del Windows Bridge nunca debe impedir que CrayonShell arranque, cambie de tema o reproduzca audio.
5. Accent Color y Taskbar Tint son adaptadores internos; una sesión de presets aplica uno solo y restaura el anterior antes de cambiar de destino.
6. No elevar privilegios ni solicitar administrador para modificar preferencias del usuario actual.
7. No tocar valores de Windows que el proveedor no necesite modificar.
8. No asumir compatibilidad de Explorer por el número de versión únicamente; usar detección de capacidades y validación del proveedor.
9. Mantener las etapas dentro de la PR de integración de CrayonShell y el trabajo del componente en su repositorio propio. GitHub no permite que una PR abarque dos repositorios: el repositorio del bridge tendrá su propia PR de implementación, vinculada a esta PR principal.

## Referencias técnicas

- [Windows settings: colores y valores de personalización](https://learn.microsoft.com/en-us/windows/apps/develop/settings/settings-common)
- [WM_SETTINGCHANGE](https://learn.microsoft.com/en-us/windows/win32/winmsg/wm-settingchange)
- [TranslucentTB — código y licencia GPL-3.0](https://github.com/TranslucentTB/TranslucentTB)
- [Cómo funciona TranslucentTB — integración con Explorer y XAML](https://translucenttb.dev/docs/how-it-works/)

## Estado

- [x] Etapa 0 — Arquitectura y hoja de ruta.
- [x] Etapa 1 — Repositorio y base del nuevo bridge.
- [x] Etapa 2 — Servicio local e IPC (CI x86/x64, IPC con helper, pruebas HTTP y empaquetado; pendiente validación en instalación real de foobar2000).
- [x] Etapa 3 — Windows Accent Engine (primer proveedor Windows 11 x64 nativo; CI x86/x64 aprobado; sin instalación de uso real todavía).
- [x] Etapa 4 — Taskbar Tint Engine (XAML TAP derivado de TranslucentTB 2026.4; CI x86/x64 y TAP/helper x64 aprobados; validación visual en escritorio pendiente).
- [x] Etapa 5 — Implementación: journal durable, restauración con propiedad, recuperación al arranque, supervisor del helper, foco nativo, Accent diferido/restaurado por foco y replay de Accent/Taskbar Tint tras reinicio del helper.
- [x] Etapa 5 — CI final del commit de foco/replay `0e39b9b914c17d3659be209d1ac0d1d4b00815d7` aprobado en push y pull request (runs `47755858800` y `47755863853`).
- [ ] Etapa 5 — Validación interactiva de foco y XAML en Windows 11 real.
- [x] Etapa 6 — Implementación frontend: descubrimiento/autenticación del bridge, sincronización con ThemeService, Theme Auto Presets, overrides y restauración independiente. CI frontend aprobado en el run #784.
- [ ] Etapa 7 — Administrador modal de reglas explícitas por tema: destino único, color manual, alfa opcional para barra, referencia visual de tokens, migración del esquema v1 y aplicación secuencial. El diseño anterior de switches y herencia automática de Accent queda retirado.
- [ ] Etapa 7 — CI de la nueva interfaz/controlador y validación funcional de reglas de barra de tareas o Accent, cambios de destino, foco y restauración en Windows 11 real.

- [ ] Etapa 8 — Distribución y compatibilidad.

### Estado técnico de la etapa 3

La implementación está en la PR técnica [foo_crayonshell_windows_bridge #1](https://github.com/mhz698a/foo_crayonshell_windows_bridge/pull/1), dentro del mismo branch de trabajo.

- Proveedor inicial `windows11-registry-v1`: Windows 11 Workstation x64 nativo, build 22000 o posterior; ARM64 y Windows Server se rechazan.
- Captura y restauración exacta de valores HKCU (tipo, bytes y valores ausentes). `AccentPalette` se captura, pero no se altera para evitar modificar superficies de barra de tareas sin un mapeo validado.
- Escritura de valores DWM/Explorer, lectura posterior del registro y confirmación del color efectivo DWM mediante `DwmGetColorizationColor`.
- Rollback en caso de error de escritura, notificación o discrepancia con el color efectivo.
- CI aprobado en el commit técnico `bfa2b12620f2b85c73ee6e1218ca18b97fd55d20`: componente Win32/x64, helper x64, compilación y ejecución de pruebas x86/x64, empaquetado y checksum. Las pruebas de registro usan dobles simulados; no alteran el registro del runner.

### Estado técnico de la etapa 4

La implementación está en la misma PR técnica [foo_crayonshell_windows_bridge #1](https://github.com/mhz698a/foo_crayonshell_windows_bridge/pull/1) y el mismo branch de trabajo.

- Upstream fijado: TranslucentTB 2026.4, commit `05bbdf57c8a185bfbb44e5f11457e45365994e82`, GPL-3.0. El paquete conserva el texto completo de licencia y el aviso de modificaciones.
- Proveedor limitado a Windows 11 Workstation x64 nativo, build 22000 o posterior y al `TaskbarFrame/BackgroundFill` de la barra XAML moderna.
- Captura y restauración de la referencia exacta del Brush original, color sólido RGB con alfa 0–255 y seguimiento de reemplazos de brush por Windows.
- TAP por sesión: CLSID y pipe propios, DLL de nombre aleatorio, DACL user/SYSTEM, rechazo de clientes remotos y verificación de PID, ruta y arquitectura de Explorer.
- Supervisión de reinicios de Explorer, conflicto explícito ante un `TranslucentTB.exe` externo y endpoints independientes de capacidades, estado, aplicación y restauración.
- No modifica Start, BackgroundStroke, bordes, taskbars clásicos, otras superficies ni una instalación externa de TranslucentTB.
- CI aprobado en el commit técnico `7cc20012919a3a71a4c5a744d32d5951549691a5`: componente Win32/x64, TAP x64, helper x64, compilación y ejecución de suites x86/x64, empaquetado y checksum. Los workflows de PR y push terminaron en éxito:
  - https://github.com/mhz698a/foo_crayonshell_windows_bridge/actions/runs/47748953472
  - https://github.com/mhz698a/foo_crayonshell_windows_bridge/actions/runs/47748947303

El CI no inyecta en Explorer ni modifica la barra de tareas del runner. **Pendiente:** validar el árbol XAML, el aspecto y los cambios de Explorer en un escritorio Windows 11 real.

**Instalación:** todavía no instalar en el perfil habitual. La etapa 5 pasó CI y la etapa 6 ya conecta el Theme Engine con el bridge, pero aún falta validar el CI frontend de esta etapa. Después quedan la interfaz de ajustes de etapa 7, distribución/actualización de etapa 8, la validación de carga/descarga en foobar2000/WebView2 y la comprobación visual de foco y XAML en Windows 11 real.


### Estado técnico de la etapa 5 — recuperación y ciclo de vida

Implementación principal en la PR técnica [foo_crayonshell_windows_bridge #1](https://github.com/mhz698a/foo_crayonshell_windows_bridge/pull/1).

- Journal binario versionado y acotado, checksum CRC-32, escritura atómica con flush/write-through y DACL protegida user/SYSTEM en el perfil de foobar2000.
- Guarda el estado original exacto (tipo, bytes y ausencia) y el último valor escrito por el bridge para cada uno de los seis valores del registro que modifica Accent Color.
- Recuperación obligatoria al iniciar el helper antes de IPC HELLO; un journal corrupto o una restauración fallida bloquea nuevas aplicaciones de Accent.
- Restore ownership-aware: solo revierte valores que aún coinciden con el último valor escrito por CrayonShell. Conserva cambios posteriores del usuario/Windows, informa conflictos y mantiene el journal ante restauración parcial.
- El componente supervisa proceso y PING cada dos segundos y relanza el helper. La instancia nueva recupera el journal antes de aceptar solicitudes.
- Shutdown ordenado centralizado en el helper: detiene/restaura Taskbar Tint y restaura Accent antes de ACK.
- CI aprobado para el commit de implementación 1184a78bb3ab7f72249d54b78bbf4c005184ba9b: componentes Win32/x64, helper/TAP x64, pruebas de recuperación y journal x86/x64, IPC de componente/helper y paquete/checksum.
- El Brush XAML de la barra pertenece al proceso Explorer y no es serializable. El TAP lo restaura al perder el pipe; un helper reiniciado deja la barra en su apariencia original hasta que CrayonShell reaplique el tinte.

**Estado de implementación de la etapa 5:** el bridge ahora usa `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)` y comprueba el PID de la ventana foreground contra foobar2000; si el hook no está disponible, recurre a polling nativo de `GetForegroundWindow()`. Al perder el foco restaura Accent sin olvidar el color deseado; al recuperarlo lo reaplica. Las peticiones recibidas en segundo plano se difieren y la API declara `deferred-by-focus`. `AgentProcess` conserva el último Accent y el tinte de barra (RGB + alfa) durante reinicios del helper y los reenvía después de HELLO; Accent solo cuando el host está al frente. El TAP inicia su worker antes del handshake para recibir la petición de replay.

El commit `0e39b9b914c17d3659be209d1ac0d1d4b00815d7` incluye pruebas IPC de transición de foco, deferred Accent, restore/reapply y replay de Taskbar Tint después de detener e iniciar el helper. Sus workflows push y pull request pasaron. El CI no sustituye la prueba de foco y aspecto de la barra en un escritorio real.

No se debe instalar para uso diario hasta que pase ese CI y se valide el ciclo de vida foobar2000/WebView2, el foco y el aspecto XAML en Windows 11 real.


### Estado técnico de la etapa 6 — integración frontend

El servicio windowsColorBridgeService lee %profile%\\foo_crayonshell_windows_bridge\\service.json mediante el SDK confiable, valida loopback/protocolo/token/expiración y verifica system health + agent heartbeat antes de enviar comandos. Si el proceso cambia de instancia, vuelve a leer el descriptor y renueva la autenticación.

Windows Color Auto Presets no escucha directamente las mutaciones de ThemeService. Consume el estado efectivo publicado por Theme Auto-Presets después de resolver el contexto de reproducción. El orden obligatorio es Playback Controller → publicación del contexto de pista → Theme Auto-Presets → publicación del tema efectivo → Windows Color Auto Presets → Bridge. Esto evita que Accent aplique el tema anterior mientras Theme Auto-Presets todavía está resolviendo una regla de pista o carpeta. La detención publica primero el tema de fallback y después sincroniza Accent. Las selecciones manuales externas se publican también como tema efectivo. La previsualización temporal de tokens del editor no se considera una transición confirmada. El tema Default libera los subsistemas; el color de Accent procede de la regla explícita de cada tema.

El foco y la vida del proceso siguen bajo el componente nativo de etapa 5. React envía intención de apariencia, no un estado de foco simulado. La ausencia del bridge queda como capacidad no disponible y se reintenta sin afectar reproducción ni cambios de tema.

El provider global windows.color-auto-presets persiste master enable, toggles independientes, overrides por tema y alfa. Master enable inicia desactivado hasta que etapa 7 aporte los controles de Appearance. La etapa 6 no cambia colores de Windows de forma predeterminada.


La integración de etapa 6 mantiene la marca pendiente de restauración separada de los respaldos globales. Antes de enviar un apply de Accent o Taskbar Tint, guarda qué subsistema puede haber quedado modificado; solo la respuesta satisfactoria de su endpoint restore permite borrar esa marca. Una marca dañada se interpreta conservadoramente como una posible sesión de ambos subsistemas. Sin el opt-in maestro y sin una marca pendiente, no lee el descriptor ni hace solicitudes loopback. Esto evita abrir el servicio local al iniciar CrayonShell cuando Windows Color Auto Presets está desactivado.


### Stage 7 — Appearance settings

- [x] Appearance section with explicit master opt-in, independent Accent and Taskbar switches, per-theme overrides, inheritance, alpha and local preview.
- [x] Manual bridge/agent/provider capability diagnostics with separate status and errors.
- [x] Manual disable-and-restore action scoped to durable ownership markers.
- [x] User-reported experimental installation of the native component without perceptible performance degradation or UI stalls (initial observation; feature behavior remains under validation).
- [x] Full frontend CI approval: run #784 passed all 466 tests and the production build.
- [ ] Controlled validation of Accent, Taskbar Tint, focus transitions and restoration in the real Windows 11 environment.

See `docs/windows-color-auto-presets/stage7-appearance-settings.md` for the behavior contract and current validation limits.


---

## Ampliación — Modos de apariencia de Windows

Se añade una modalidad de apariencia por tema a Windows Color Auto Presets:

- **Usar Color personalizado:** Windows oscuro + Windows Accent, con colorización nativa de Inicio y la barra de tareas.
- **Usar modo claro de Windows:** Windows claro nativo, sin Accent ni Taskbar Tint; la barra utiliza la presentación clara del sistema.

El contrato, las transiciones, el alcance del Registro, la recuperación y las etapas de esta ampliación se documentan en [windows-appearance-modes-plan.md](./windows-appearance-modes-plan.md). La especificación nativa complementaria está en [foo_crayonshell_windows_bridge: windows-appearance-modes.md](https://github.com/mhz698a/foo_crayonshell_windows_bridge/blob/feature/windows-appearance-modes-stage0/docs/architecture/windows-appearance-modes.md).

**Estado actualizado:** Etapas 0, 1 y 2 completadas en la rama `feature/windows-appearance-modes-stage0`. El administrador permite guardar ambas modalidades; el proveedor de ajustes ya usa versión 5 y migra el almacenamiento local y los respaldos v4 conservando colores y reglas claras. La siguiente etapa es la Etapa 3 — Windows Appearance Engine en el repositorio Windows Bridge. La aplicación nativa de modo claro/oscuro aún no está implementada. No se han abierto PR para esta ampliación.
