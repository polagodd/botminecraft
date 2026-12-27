/** Entorno manual: servidor de prueba real, para revisar la interfaz. Uso: node tests/demo.ts */
import { McServer } from './integration/mcServer.ts'
const mc = await McServer.launch('demo', { 'server-port': '25599', motd: '§aServidor de §lpruebas' })
mc.command('fill -6 -61 -6 -3 -61 -3 water', 'setblock 2 -60 0 red_bed[part=foot,facing=south]', 'setblock 2 -60 1 red_bed[part=head,facing=south]', 'setblock -2 -60 1 chest', 'item replace block -2 -60 1 container.4 with golden_apple 3', 'setblock 0 -60 3 oak_door[half=lower]', 'setblock 0 -59 3 oak_door[half=upper]', 'fill 4 -60 -5 6 -58 -5 stone_bricks')
console.log(`puerto ${mc.port}`)
process.stdin.on('data', d => mc.command(...d.toString().split('\n').filter(Boolean)))
