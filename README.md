<div align="center">

<img src="docs/icon.svg" width="88" alt="">

# Minecraft Bot Manager

**Tus bots de Minecraft Java en un solo panel, desde el navegador.**

Los creás, los conectás y los manejás de a uno o todos juntos. Corre en tu PC y tus datos se quedan ahí.

![Minecraft](https://img.shields.io/badge/Minecraft_Java-1.21.5-3fbf5f?style=flat-square)
![Node.js](https://img.shields.io/badge/Node.js-22.18+-3fbf5f?style=flat-square)
![Windows](https://img.shields.io/badge/Windows-10_y_11-4a90d9?style=flat-square)
![Licencia](https://img.shields.io/badge/Uso_comercial-prohibido-e5484d?style=flat-square)

[Instalar](#instalar) · [Primeros pasos](#primeros-pasos) · [Todos a la vez](#todos-los-bots-a-la-vez) · [Plugins](#plugins) · [Problemas comunes](#problemas-comunes) · [Licencia](#licencia)

</div>

![Dashboard con los bots, su vida, sus coordenadas y sus muertes](docs/dashboard.jpg)

## Qué hace

| | |
|---|---|
| 🎮 **Control total** | Consola, chat, inventario, movimiento con WASD y mapa de los alrededores. |
| 👥 **Todos juntos** | Un comando, un clic o un paso, y lo repiten todos los bots que elijas. |
| 🧭 **Entra a la modalidad solo** | Grabás una vez cómo se pasa de la lobby y lo repite en cada conexión. |
| 🔑 **Login automático** | Responde a `/login` y `/register` con la contraseña guardada y cifrada. |
| ❤️ **Reaparece siempre** | Si muere, vuelve. Si el servidor no responde, sigue probando. |
| 🔄 **Se reconecta** | Espera cada vez más entre intentos y se detiene ante un baneo. |
| 📊 **Estadísticas** | Muertes, tiempo conectado, distancia, RAM y CPU en vivo. |

## Instalar

Necesitás Windows 10 u 11 e Internet para la instalación.

1. Descargá el proyecto con **Code → Download ZIP** y descomprimilo.
2. Abrí **`INSTALL.bat`** una sola vez. Si falta Node.js, ofrece instalarlo.
3. Abrí **`START.bat`**. El panel aparece en <http://localhost:3000>.

El panel sigue funcionando aunque cierres la ventana. Para desconectar los bots y apagarlo, abrí **`STOP.bat`**.

> [!IMPORTANT]
> Después de actualizar, abrí `STOP.bat`, `INSTALL.bat` y `START.bat`, en ese orden, y recargá la página. Tus bots están en la carpeta `data`: conservala.

## Primeros pasos

1. Tocá **Nuevo bot** y elegí el tipo de cuenta:
   - **Offline**, para servidores con `online-mode=false`.
   - **Microsoft**, para cuentas premium. Aparece un código que ingresás en la web oficial; la aplicación nunca ve tu contraseña.
2. Escribí la dirección del servidor y tocá **Consultar servidor** para comprobar la versión.
3. Si el servidor pide contraseña, activá **Login del servidor** y escribila. El bot se registra o inicia sesión solo.
4. Tocá **Start**.

## Todos los bots a la vez

En **All bots** los manejás como si fueran uno. Arriba tocás los que participan; los demás siguen en lo suyo.

![Menú del servidor visto por un bot y repetido por los demás](docs/server-selector.jpg)

| Pestaña | Para qué sirve |
|---|---|
| **Overview** | Mandar un comando a todos y ver qué pasó con cada uno. |
| **Console** | Leer los mensajes de todos juntos. Un anuncio que llega a varios aparece una sola vez. |
| **Server Selector** | Abrir menús, usar la brújula y elegir modalidad. |
| **Movement** | Caminar, mirar e interactuar con bloques. |
| **Plugins** | Cambiar un ajuste en todos, como la contraseña del login. |

En Server Selector y Movement ves lo que ve un bot y los demás lo repiten. Cada uno busca por su cuenta el objeto, el NPC o el menú. Si alguno falla, el panel dice cuál y por qué.

Mover, equipar y soltar ítems se hace bot por bot, porque cada inventario tiene otro orden.

<table>
<tr>
<td width="50%"><img src="docs/console.jpg" alt="Consola conjunta de todos los bots"></td>
<td width="50%"><img src="docs/movement.jpg" alt="Control manual de movimiento"></td>
</tr>
</table>

## Entrar solo a la modalidad

1. Con el bot conectado, abrí **Server Selector** y tocá **Grabar acciones**.
2. Usá la brújula de la hotbar, interactuá con un NPC o mandá un comando.
3. Cuando se abra el menú, hacé clic en la modalidad.
4. Al entrar, tocá **Terminar y guardar**.

Desde ahí lo repite en cada conexión. Si lo grabás en **All bots**, queda para todos los elegidos. En **Secuencias guardadas** podés editar, reordenar y probar los pasos.

Los comandos con contraseña no se graban: para eso está Login del servidor. Al caminar, el bot no rompe ni coloca bloques.

## Plugins

| Plugin | Qué hace |
|---|---|
| **Auto Respawn** | Reaparece en la cama o en el spawn, y avisa si la cama falta. |
| **Auto Reconnect** | Vuelve a conectar con espera creciente y un máximo de intentos. |
| **Server Login** | Responde a `/login` y `/register`. |
| **Server Selector** | Al conectarse, repite una secuencia para entrar a una modalidad. |
| **Post Spawn Actions** | Ejecuta comandos, esperas e interacciones al entrar. |
| **Auto Eat** | Come cuando baja el hambre, con tu lista de alimentos. |
| **Movement** | Control manual: WASD, espacio, Shift y R para correr. Las flechas giran la vista. |

Los **presets** son combinaciones de plugins. Se duplican, exportan e importan, y nunca incluyen contraseñas.

## Problemas comunes

| Qué pasa | Qué hacer |
|---|---|
| Aparece el aviso de que sigue abierta la versión anterior | Abrí `STOP.bat`, después `START.bat` y recargá la página. |
| El bot entra y lo expulsan por no loguearse | Activá **Login del servidor** en la pestaña Configuration. |
| No inicia por el límite de bots | Subilo en **Settings**. El inicial es 10. |
| El servidor es de otra versión | Elegí la versión correcta o **Automática**. |
| El puerto 3000 está ocupado | Cambialo en el archivo `.env`. |
| Otra cosa | Mirá la pestaña **Logs** del bot o `data/logs/app.log`. |

## Privacidad y seguridad

- El panel solo se abre desde tu PC (`127.0.0.1`). No tiene inicio de sesión: **no lo expongas a Internet**.
- Contraseñas y tokens se guardan cifrados con AES-256-GCM, con una clave protegida por tu usuario de Windows.
- Si copiás `data` a otra PC, los bots se conservan, pero hay que volver a cargar las credenciales.
- `data` no se sube a GitHub. No la compartas.

> [!WARNING]
> Usalo solo en servidores propios o que permitan bots. No evade baneos, límites, CAPTCHA ni protecciones.

## Para desarrolladores

<details>
<summary><b>Arquitectura</b></summary>

Un solo proceso de Node sirve la API, el WebSocket y la interfaz.

```
shared/    Tipos, definiciones de plugins y validación (Zod)
server/    Fastify, Socket.IO y SQLite
  bots/      Un BotInstance por bot, y BotManager que los coordina
  plugins/   Motor de plugins y los siete incluidos
  auth/      Inicio de sesión oficial de Microsoft
  security/  Cifrado y ocultamiento de secretos
  db/        Migraciones, repositorios, eventos y estadísticas
web/       React, Tailwind, Radix, Recharts
scripts/   Inicio, detención y comprobaciones
tests/     unit, simulated, integration
```

Modo desarrollo: `npm run dev:server` y `npm run dev:web` en dos terminales.

</details>

<details>
<summary><b>Agregar un plugin</b></summary>

1. Declaralo en `PLUGIN_DEFINITIONS`, dentro de `shared/plugins.ts`, con sus campos. El formulario, la validación y el guardado salen de esa declaración.
2. Creá `server/plugins/builtin/miPlugin.ts`:

   ```ts
   import type { PluginFactory } from '../types.ts'

   export const miPlugin: PluginFactory = ctx => ({
     onJoin () {
       ctx.status('running', 'Saludando')
       ctx.setInterval(() => ctx.host.send(ctx.config.mensaje), ctx.config.cadaMs)
     }
   })
   ```
3. Registralo en `server/plugins/registry.ts` con el mismo `id`.

Usá `ctx.on`, `ctx.setTimeout`, `ctx.setInterval` y `ctx.sleep`: se limpian solos al desconectar o desactivar. Leé siempre `ctx.config` en el momento, porque cambia en vivo. Un error dentro de un plugin no afecta a los demás.

</details>

<details>
<summary><b>Pruebas</b></summary>

| Tipo | Comando | Qué usa |
|---|---|---|
| Unitarias | `npm test` | Lógica aislada, sin red |
| Simuladas | `npm test` | La aplicación real, con Microsoft y el servidor de Minecraft reemplazados |
| Integración real | `npm run test:integration` | La aplicación y el servidor oficial de Mojang 1.21.5 |
| Consumo | `npm run bench` | Igual que integración, con hasta 20 bots |

Las dos últimas necesitan Java 21 y el servidor oficial: `npm run test:server -- --accept-eula`.

</details>

<details>
<summary><b>Consumo medido</b></summary>

Ryzen 5 5600XT (12 hilos), 16 GB, Node 24. Proceso completo de la aplicación, sin contar el servidor de Minecraft ni el navegador:

| Bots conectados | RAM | CPU de toda la PC |
|---|---|---|
| 0 | 105 MB | menos de 0,1 % |
| 1 | 157 MB | menos de 0,1 % |
| 5 | 152 MB | menos de 0,1 % |
| 10 | 189 MB | menos de 0,1 % |
| 20 | 270 MB | menos de 0,1 % |

Los bots estaban quietos en un mundo plano y vacío, con distancia de visión 4 y unos 10 segundos por medición. Windows puede contar de menos las ráfagas muy cortas de CPU. Un servidor con más construcciones, mobs y jugadores consume más, así que esto no garantiza una cantidad de bots. El límite inicial es 10 y se cambia en Settings mientras mirás los gráficos del Dashboard.

</details>

## Limitaciones

- **Microsoft**: se comprobó que Microsoft entrega un código real, y el resto del flujo con una simulación. No se probó con una cuenta premium de punta a punta.
- **Otros servidores**: no se probó contra Paper, Spigot, redes con proxy ni otras versiones. Server Login se probó imitando los avisos de un servidor de login, no con un plugin como AuthMe. Server Selector se probó con entidades, menús y cambios de mundo del servidor oficial, no con Citizens ni con plugins de menús. En los aldeanos se ven los slots, pero no la lista de ofertas.
- **Motivo de un kick**: si el servidor expulsa al bot justo mientras carga el mundo, Windows puede descartar el mensaje y se registra una desconexión sin motivo. El siguiente intento recibe el motivo si era un baneo.
- **Anti-bots y CAPTCHA**: no se resuelven ni se evaden.
- **Mapa**: es una vista cenital de los bloques cercanos, no un visor 3D.
- **Reinicio de Windows**: la aplicación no arranca sola con el sistema. Los bots con inicio automático arrancan al abrir `START.bat`.

## Licencia

**[PolyForm Strict 1.0.0](LICENSE.md)** © 2026 [polagodd](https://github.com/polagodd)

| ✅ Se puede | ❌ No se puede |
|---|---|
| Descargarlo y usarlo para vos, sin fines comerciales | Venderlo, alquilarlo o cobrar por usarlo |
| Usarlo para jugar, probar y aprender | Usarlo en un negocio o para ganar dinero |
| | Redistribuirlo, resubirlo o publicar versiones modificadas |

La tabla es un resumen: vale el texto de [LICENSE.md](LICENSE.md), que también permite el uso a organizaciones sin fines comerciales, como escuelas.

Las bibliotecas que usa conservan sus propias licencias. Las texturas salen del paquete `minecraft-assets`, se instalan con npm y son propiedad de Mojang; algunas se ven en las capturas. Este proyecto no está afiliado a Mojang ni a Microsoft.
