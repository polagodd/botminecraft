/** Descarga el servidor oficial de Mojang para las pruebas de integración. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const URL_ = 'https://piston-data.mojang.com/v1/objects/e6ec2f64e6080b9b5d9b471b291c33cc7f509733/server.jar'
const SHA1 = 'e6ec2f64e6080b9b5d9b471b291c33cc7f509733'
if (!process.argv.includes('--accept-eula')) {
  console.error('Para usar el servidor hay que aceptar el EULA de Minecraft: https://aka.ms/MinecraftEULA\nSi estás de acuerdo, ejecutá: npm run test:server -- --accept-eula')
  process.exit(1)
}
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', '.server')
mkdirSync(dir, { recursive: true })
const file = path.join(dir, 'server.jar')
const sha = b => createHash('sha1').update(b).digest('hex')
if (!existsSync(file) || sha(readFileSync(file)) !== SHA1) {
  console.log('Descargando el servidor 1.21.5 (57 MB)...')
  const body = Buffer.from(await (await fetch(URL_)).arrayBuffer())
  if (sha(body) !== SHA1) throw new Error('La descarga no coincide con el SHA-1 oficial')
  writeFileSync(file, body)
}
writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
console.log('Servidor de pruebas listo.')
