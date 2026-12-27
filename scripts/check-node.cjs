const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`Se necesita Node.js 22.18 o superior. Version instalada: ${process.versions.node}`)
  process.exit(1)
}
console.log(`Node.js ${process.versions.node}: correcto`)
