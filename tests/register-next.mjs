import { registerHooks } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const srcRoot = path.resolve(import.meta.dirname, '..', 'src')

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next/server') {
      return nextResolve('next/server.js', context)
    }
    if (specifier.startsWith('@/')) {
      const target = pathToFileURL(path.join(srcRoot, `${specifier.slice(2)}.ts`)).href
      return nextResolve(target, context)
    }
    return nextResolve(specifier, context)
  },
})
