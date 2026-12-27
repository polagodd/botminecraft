import { z } from 'zod'

// Va antes que cualquier esquema: sin esto Zod prueba compilar código y la CSP de la página lo bloquea.
z.config({ jitless: true })
