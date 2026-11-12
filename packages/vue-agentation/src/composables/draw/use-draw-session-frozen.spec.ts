// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

const captureViewport = vi.fn(async () => ({ src: 'data:image/png;base64,AAAA', width: 100, height: 80, dpr: 1 }))
vi.mock('./use-draw-capture', () => ({ captureViewport: () => captureViewport() }))

// Real timers and the real freeze module: its patched setTimeout is what is under test.
import { freeze, originalSetTimeout, unfreeze } from '../../utils/freeze-animations'
import { useDrawSession } from './use-draw-session'

const wait = (ms: number) => new Promise<void>((resolve) => originalSetTimeout(resolve, ms))

describe('Draw session on a frozen page', () => {
  afterEach(() => unfreeze())

  it('still takes the screenshot, so the first press is not left waiting', async () => {
    freeze()
    const session = useDrawSession()
    session.enter('pen')
    const done = session.commit()
    await wait(200)
    expect(captureViewport).toHaveBeenCalledTimes(1)
    await done
    expect(session.active.value).toBe(true)
    session.exit()
  })
})
