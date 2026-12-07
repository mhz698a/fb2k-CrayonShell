# Etapa 7 — Administrador de presets de color de Windows

## Objetivo

La configuración de Windows deja de exponer dos controles técnicos independientes. El usuario define reglas explícitas por tema desde un diálogo propio. Cada regla decide qué superficie modificar y qué color debe recibir; CrayonShell no infiere el color a partir del token Accent.

## Modelo de una regla

Cada tema puede tener una única regla:

- **Destino:** barra de tareas o color de énfasis de Windows.
- **Color:** valor hexadecimal sólido elegido por el usuario.
- **Alfa:** valor 0–255, únicamente cuando el destino es la barra de tareas.

Un tema sin regla no cambia Windows. Default es siempre una instrucción de restauración y no admite una regla de aplicación.

Las reglas se almacenan en el proveedor global de ajustes y no dentro de los JSON de tema. El catálogo de temas sigue perteneciendo al Theme Service.

## Administrador modal

La sección Settings / Windows Color muestra el estado general, la regla del tema efectivo, el opt-in global y el acceso al administrador.

El diálogo independiente:

- Enumera todos los temas integrados y personalizados.
- Muestra sus tokens de color y valores como referencia para la elección manual.
- Permite añadir, editar o eliminar una regla por tema.
- Deja elegir el destino de cada regla.
- Permite introducir un color hexadecimal exacto o seleccionarlo visualmente.
- Muestra y permite ajustar el alfa cuando la regla apunta a la barra de tareas.
- Guarda los cambios de forma explícita; editar el borrador no ejecuta operaciones de Windows.
- No propone automáticamente el token Accent ni lo usa como color de reserva.

La lista de tokens es informativa: el usuario decide el contraste y el tono apropiado según la superficie de Windows que haya elegido.

## Aplicación y exclusividad

Accent Color y Taskbar Tint permanecen como adaptadores nativos internos de Windows Bridge, no como dos funciones que el usuario activa a la vez.

El controlador acepta una sola regla para el tema efectivo. Cuando una transición cambia el destino (por ejemplo, de barra de tareas a Accent), restaura y confirma primero el destino anterior. Solo después consulta la capacidad y aplica el nuevo destino. Si la restauración falla, bloquea la aplicación nueva y conserva la marca de recuperación.

Un tema sin regla, el tema Default o la desactivación global restauran la propiedad administrada por CrayonShell. La ausencia del Bridge conserva los ajustes y las marcas pendientes.

## Migración de ajustes previos

El proveedor pasa al esquema versión 2. Los ajustes previos se migran a reglas por tema usando únicamente los overrides explícitos del destino que estaba seleccionado. Los tokens Accent nunca se convierten implícitamente en reglas; los temas que no tenían un color personalizado quedan sin regla hasta que el usuario configure una.

Los respaldos globales versión 1 del proveedor tienen una migración declarada a la versión 2.

## Seguridad y verificación

- Abrir el administrador, expandir tokens o editar un borrador no contacta Windows Bridge.
- El opt-in global permanece desactivado por defecto.
- La aplicación se confirma únicamente con la respuesta del destino seleccionado.
- No se aplican los dos destinos en paralelo.
- Los diagnósticos manuales pueden consultar ambos adaptadores sin modificar colores.
- Una restauración pendiente bloquea cualquier cambio de destino hasta que sea confirmada.

## Estado

La nueva estructura, migración, controlador secuencial y diálogo de administración se encuentran en implementación en la PR de integración actual. La validación de CI y la comprobación funcional en Windows 11 se mantienen como criterios de cierre de esta etapa.
