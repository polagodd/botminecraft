import 'mineflayer'
declare module 'mineflayer' {
  interface Bot {
    /** Mineflayer lo mantiene en health.js, pero falta en sus tipos. */
    isAlive: boolean
  }
}
