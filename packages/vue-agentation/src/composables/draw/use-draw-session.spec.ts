// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const shots: Array<{ resolve: (v: unknown) => void }> = []
const captureViewport = vi.fn(
  () => new Promise((resolve) => { shots.push({ resolve }) }),
)
vi.mock('./use-draw-capture', () => ({ captureViewport: () => captureViewport() }))
// Resolve the timer at call time so fake timers drive it (the real one is bound at import).
vi.mock('../../utils/freeze-animations', () => ({
  originalSetTimeout: (fn: () => void, ms?: number) => globalThis.setTimeout(fn, ms),
}))

import { useDrawSession, type DrawSession } from './use-draw-session'

const SHOT = { src: 'data:image/png;base64,AAAA', width: 100, height: 80, dpr: 1 }

/** Let the 50 ms paint delay pass and the capture start. */
async function startCaptures(): Promise<void> {
  await vi.advanceTimersByTimeAsync(60)
}

async function finishShot(index: number): Promise<void> {
  shots[index].resolve({ ...SHOT })
  await vi.advanceTimersByTimeAsync(0)
}

const sessions: DrawSession[] = []
function createSession(layersPanelDefault = false): DrawSession {
  const session = useDrawSession({ layersPanelDefault: () => layersPanelDefault })
  sessions.push(session)
  return session
}

describe('Draw session: armed → commit', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    shots.length = 0
    captureViewport.mockClear()
    document.documentElement.removeAttribute('style')
  })

  afterEach(() => {
    for (const session of sessions.splice(0)) session.exit()
    vi.useRealTimers()
  })

  it('arms without freezing the page', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    expect(session.armed.value).toBe(true)
    expect(session.active.value).toBe(false)
    expect(session.dock.docked.value).toBe(false)
    expect(session.tool.value).toBe('pen')
    expect(captureViewport).toHaveBeenCalledTimes(1)
  })

  it('picks the tool only when armed again, without a second capture', async () => {
    const session = createSession()
    session.enter('pen')
    session.enter('rect')
    await startCaptures()
    expect(session.tool.value).toBe('rect')
    expect(captureViewport).toHaveBeenCalledTimes(1)
  })

  it('commit opens the stage at once when the screenshot is ready', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    await finishShot(0)
    await session.commit()
    expect(session.armed.value).toBe(false)
    expect(session.active.value).toBe(true)
    expect(session.panelShown.value).toBe(false)
    expect(session.dock.docked.value).toBe(false)
    expect(session.scene.screenshot.value?.src).toBe(SHOT.src)
    expect(captureViewport).toHaveBeenCalledTimes(1)
  })

  it('commit docks the page and shows layers when the setting is on', async () => {
    const session = createSession(true)
    session.enter('pen')
    await startCaptures()
    await finishShot(0)
    await session.commit()
    expect(session.panelShown.value).toBe(true)
    expect(session.dock.docked.value).toBe(true)
  })

  it('a press-opened stage waits for the stroke before showing layers', async () => {
    const session = createSession(true)
    session.enter('rect')
    await startCaptures()
    await finishShot(0)
    await session.commit(new Event('pointerdown') as PointerEvent)
    expect(session.active.value).toBe(true)
    expect(session.panelShown.value).toBe(false)
    expect(session.takePendingPress()?.released).toBe(false)
    session.settleLayersPanel()
    expect(session.panelShown.value).toBe(true)
    expect(session.dock.docked.value).toBe(true)
  })

  it('layers can be collapsed and reopened', async () => {
    const session = createSession(true)
    session.enter('pen')
    await startCaptures()
    await finishShot(0)
    await session.commit()
    session.hidePanel()
    expect(session.panelShown.value).toBe(false)
    expect(session.dock.docked.value).toBe(false)
    session.togglePanel()
    expect(session.panelShown.value).toBe(true)
    expect(session.dock.docked.value).toBe(true)
  })

  it('commit waits for a screenshot that is still being taken', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    const done = session.commit()
    await vi.advanceTimersByTimeAsync(0)
    expect(session.committing.value).toBe(true)
    expect(session.active.value).toBe(false)
    await finishShot(0)
    await done
    expect(session.active.value).toBe(true)
    expect(session.committing.value).toBe(false)
  })

  it('retakes the screenshot after a scroll, and commit uses the fresh one', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    await finishShot(0)

    window.dispatchEvent(new Event('scroll'))
    await vi.advanceTimersByTimeAsync(400)
    await startCaptures()
    expect(captureViewport).toHaveBeenCalledTimes(2)

    const done = session.commit()
    await vi.advanceTimersByTimeAsync(0)
    expect(session.active.value).toBe(false)
    shots[1].resolve({ ...SHOT, src: 'fresh' })
    await done
    expect(session.scene.screenshot.value?.src).toBe('fresh')
  })

  it('commit retakes inline when the page scrolled and the quiet period has not passed', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    await finishShot(0)

    window.dispatchEvent(new Event('scroll'))
    const done = session.commit()
    await startCaptures()
    expect(captureViewport).toHaveBeenCalledTimes(2)
    shots[1].resolve({ ...SHOT, src: 'fresh' })
    await done
    expect(session.scene.screenshot.value?.src).toBe('fresh')
    expect(session.active.value).toBe(true)
  })

  it('ignores scrolls inside Agentation chrome', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    await finishShot(0)

    const chrome = document.createElement('div')
    chrome.setAttribute('data-agentation-root', '')
    document.body.appendChild(chrome)
    chrome.dispatchEvent(new Event('scroll'))
    await vi.advanceTimersByTimeAsync(600)
    chrome.remove()
    expect(captureViewport).toHaveBeenCalledTimes(1)
  })

  it('exit while armed disarms, and a late screenshot does not open the stage', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    const done = session.commit()
    await vi.advanceTimersByTimeAsync(0)
    session.exit()
    await finishShot(0)
    await done
    expect(session.armed.value).toBe(false)
    expect(session.active.value).toBe(false)
    expect(session.capturing.value).toBe(false)
    expect(session.dock.docked.value).toBe(false)
  })

  it('stops listening for scrolls once disarmed', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    await finishShot(0)
    session.exit()
    window.dispatchEvent(new Event('scroll'))
    await vi.advanceTimersByTimeAsync(600)
    expect(captureViewport).toHaveBeenCalledTimes(1)
  })

  it('commit does nothing when not armed', async () => {
    const session = createSession()
    await session.commit()
    expect(session.active.value).toBe(false)
    expect(captureViewport).not.toHaveBeenCalled()
  })

  it('can be armed again after leaving', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    session.exit()
    session.enter('text')
    await finishShot(0)
    await startCaptures()
    expect(session.armed.value).toBe(true)
    expect(session.tool.value).toBe('text')
    expect(captureViewport).toHaveBeenCalledTimes(2)
  })

  it('a press cancelled by Esc does not open the stage after Draw is armed again', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    const done = session.commit()
    await vi.advanceTimersByTimeAsync(0)
    session.exit()
    session.enter('rect')
    await finishShot(0)
    await startCaptures()
    await finishShot(1)
    await done
    expect(session.armed.value).toBe(true)
    expect(session.active.value).toBe(false)
    expect(session.committing.value).toBe(false)
    expect(session.dock.docked.value).toBe(false)
  })

  it('takes one screenshot at a time: a retake waits for the one still running', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    window.dispatchEvent(new Event('scroll'))
    await vi.advanceTimersByTimeAsync(400)
    await startCaptures()
    expect(captureViewport).toHaveBeenCalledTimes(1)
    await finishShot(0)
    await startCaptures()
    expect(captureViewport).toHaveBeenCalledTimes(2)
  })

  it('drops a queued retake when Draw is left before it starts', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    window.dispatchEvent(new Event('scroll'))
    await vi.advanceTimersByTimeAsync(400)
    session.exit()
    await finishShot(0)
    await startCaptures()
    expect(captureViewport).toHaveBeenCalledTimes(1)
    expect(session.capturing.value).toBe(false)
  })

  it('stops retaking when the page keeps scrolling and uses the last screenshot', async () => {
    const session = createSession()
    session.enter('pen')
    await startCaptures()
    await finishShot(0)
    window.dispatchEvent(new Event('scroll'))
    const done = session.commit()
    for (let i = 1; i <= 3; i++) {
      await startCaptures()
      window.dispatchEvent(new Event('scroll'))
      shots[i].resolve({ ...SHOT, src: `shot-${i}` })
      await vi.advanceTimersByTimeAsync(0)
    }
    await done
    expect(captureViewport).toHaveBeenCalledTimes(4)
    expect(session.scene.screenshot.value?.src).toBe('shot-3')
    expect(session.active.value).toBe(true)
  })
})
