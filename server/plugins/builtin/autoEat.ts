import type { PluginFactory } from '../types.ts'

export const autoEat: PluginFactory = ctx => {
  let eating = false
  let reportedEmpty = false
  let retryAt = 0

  const findFood = () => {
    const bot = ctx.host.bot!
    const foods = (bot.registry as any).foodsByName as Record<string, { foodPoints: number; saturation: number }>
    const banned = new Set(ctx.config.banned as string[])
    const key = ctx.config.priority as 'saturation' | 'foodPoints'
    return bot.inventory.items().filter(i => foods[i.name] && !banned.has(i.name))
      .sort((a, b) => foods[b.name]![key] - foods[a.name]![key])[0]
  }

  const check = async () => {
    const bot = ctx.host.bot
if (!bot?.entity || !Number.isFinite(bot.food) || eating || bot.health <= 0 || Date.now() < retryAt) return
    if (bot.food > ctx.config.threshold) { ctx.status('running', `Hambre ${bot.food}/20`); return }
    if (bot.game.gameMode === 'creative' || bot.game.gameMode === 'spectator' || bot.currentWindow) return
    const food = findFood()
    if (!food) {
      if (!reportedEmpty) { reportedEmpty = true; ctx.log('warn', `Hambre ${bot.food}/20 y no hay comida en el inventario`) }
      ctx.status('waiting', 'Sin comida en el inventario')
      return
    }
    reportedEmpty = false
    eating = true
    ctx.status('running', `Comiendo ${food.displayName}`)
    try {
      await ctx.host.exclusive(async b => {
        const before = b.food; const slot = b.quickBarSlot
        await b.equip(food, 'hand')
        await b.consume()
        if (ctx.config.restoreSlot && ctx.host.bot === b) b.setQuickBarSlot(slot)
        await new Promise(r => setTimeout(r, 150))
        ctx.log('success', `Comió ${food.displayName}: hambre ${before} → ${b.food}`)
      })
    } catch (e) {
      retryAt = Date.now() + 5000
      if (ctx.host.bot) ctx.log('warn', `No pudo comer ${food.displayName}: ${e instanceof Error ? e.message : e}`)
    } finally { eating = false }
    ctx.status('running', `Hambre ${bot.food}/20`)
  }

  return {
    onConnect () { eating = false; reportedEmpty = false; retryAt = 0; ctx.on('health', check) },
    onJoin () { ctx.setInterval(check, 5000); return check() },
    onConfigChange: () => check()
  }
}
