/**
 * Client half of the xiaomaotan pet bridge.
 *
 * Polls the desktop pet's local command queue and switches the visible
 * conversation when the pet asks for a Session. UI-less: it only reacts.
 */
const ENDPOINT = 'http://127.0.0.1:47821'
const POLL_MS = 500

window.__ModuleLoader__.load({
  id: '@local/xiaomaotan-pet-bridge',
  factory(require) {
    return {
      inject: ['uiWorkspace'],
      apply(ctx) {
        let disposed = false
        let timer = null

        const poll = async () => {
          if (disposed) return
          try {
            const response = await fetch(`${ENDPOINT}/take-command`, { cache: 'no-store' })
            if (response.status === 200) {
              const command = await response.json()
              if (command?.type === 'focus' && typeof command.sessionId === 'string') {
                try {
                  ctx.uiWorkspace.openSession(command.sessionId)
                } catch (error) {
                  console.warn('[xiaomaotan-pet] openSession failed', error)
                }
              }
            }
          } catch {
            // Pet not running: poll again later.
          }
          if (!disposed) timer = setTimeout(poll, POLL_MS)
        }

        ctx.effect(() => {
          timer = setTimeout(poll, 600)
          return () => {
            disposed = true
            if (timer !== null) clearTimeout(timer)
          }
        })
      },
    }
  },
})
