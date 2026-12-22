import { describe, expect, it } from 'vitest'
import {
  SafeStretchScheduler,
  type StretchScheduleRequest,
  type StretchSchedulerTarget,
} from '~/lib/audio/safe-stretch-scheduler'

function setup() {
  let now = 0
  const calls: Array<Record<string, unknown>> = []
  const target: StretchSchedulerTarget = {
    schedule: (change) => {
      calls.push(change)
      return Promise.resolve()
    },
  }
  const scheduler = new SafeStretchScheduler({
    now: () => now,
    target,
    guardSeconds: 0.02,
    leadSeconds: 0.02,
  })
  return {
    calls,
    scheduler,
    setNow: (value: number) => {
      now = value
    },
  }
}

describe('SafeStretchScheduler', () => {
  it('schedules an inactive sentinel before the first active segment', async () => {
    const { calls, scheduler } = setup()
    const handle = scheduler.enqueue({ active: true, input: 0, rate: 1 })

    expect(calls).toHaveLength(2)
    expect(calls[0]).toEqual({ active: false, input: null, output: -1, rate: 1 })
    await handle.committed
    expect(calls[1]).toMatchObject({ active: true, input: 0, output: 0.02, rate: 1 })
    expect(handle.output).toBeNull()
  })

  it('keeps one future segment pending and delays later changes until after the guard', async () => {
    const { calls, scheduler, setNow } = setup()
    scheduler.enqueue({ active: true, input: 0 })
    setNow(0.03)

    const future = scheduler.enqueue({ active: false, output: 0.5, input: null })
    scheduler.pump()
    expect(calls).toHaveLength(2)
    expect(scheduler.pendingCount).toBe(1)

    setNow(0.48)
    scheduler.pump()
    expect(calls).toHaveLength(3)
    await future.committed
    expect(calls[2]).toMatchObject({ output: 0.5, active: false })

    const live = scheduler.enqueue({ active: true, rate: 0.5 })
    scheduler.pump()
    expect(calls).toHaveLength(3)
    expect(scheduler.pendingCount).toBe(1)
    setNow(0.53)
    scheduler.pump()
    await live.committed
    expect(calls[3]).toMatchObject({ output: 0.55, active: true, rate: 0.5, input: null })
  })

  it('lets a live command overtake a far-future queued change', async () => {
    const { calls, scheduler, setNow } = setup()
    scheduler.enqueue({ active: true, input: 0 })
    setNow(0.03)
    const future = scheduler.enqueue({ active: true, rate: 0.5, output: 2, input: null })
    const live = scheduler.enqueue({ active: false })

    setNow(0.05)
    scheduler.pump()
    await live.committed
    expect(calls.map((call) => call.output)).toEqual([-1, 0.02, 0.07])
    expect(calls[2]).toMatchObject({ active: false, input: null })

    setNow(1.98)
    scheduler.pump()
    await future.committed
    expect(calls[3]).toMatchObject({ output: 2, active: true, rate: 0.5 })
  })

  it('derives source continuity for rate, pause, and resume while using explicit input only for seek or restart', async () => {
    const { calls, scheduler, setNow } = setup()
    scheduler.enqueue({ active: true, input: 2, rate: 1 })
    setNow(0.05)
    const rate = scheduler.enqueue({ rate: 2 })
    await rate.committed
    setNow(0.11)
    const pause = scheduler.enqueue({ active: false })
    await pause.committed
    setNow(0.21)
    const resume = scheduler.enqueue({ active: true })
    await resume.committed
    setNow(0.31)
    const seek = scheduler.enqueue({ active: false, input: 7 })
    await seek.committed
    setNow(0.41)
    const restart = scheduler.enqueue({ active: true, input: 3, rate: 1 })
    await restart.committed

    expect(calls[1]).toMatchObject({ output: 0.02, input: 2, active: true })
    expect(calls[2]).toMatchObject({ input: null, rate: 2, active: true })
    expect(calls[3]).toMatchObject({ input: null, active: false })
    expect(calls[4]).toMatchObject({ input: null, active: true })
    expect(calls[5]).toMatchObject({ input: 7, active: false })
    expect(calls[6]).toMatchObject({ input: 3, active: true })
    expect((calls[3] as StretchScheduleRequest).input).toBeNull()
  })

  it('does not splice into the past when a requested output time is late', async () => {
    const { calls, scheduler, setNow } = setup()
    scheduler.enqueue({ active: true, input: 0 })
    setNow(0.5)
    const late = scheduler.enqueue({ input: 3, output: 0.2 })
    await late.committed

    expect(calls.at(-1)).toMatchObject({ input: 3, output: 0.52 })
    expect(late.output).toBeNull()
  })

  it('waits for the engine schedule acknowledgement before resolving committed', async () => {
    let now = 0
    let callCount = 0
    let release: () => void = () => undefined
    const calls: Array<Record<string, unknown>> = []
    const scheduler = new SafeStretchScheduler({
      now: () => now,
      guardSeconds: 0.02,
      leadSeconds: 0.02,
      target: {
        schedule: (change) => {
          calls.push(change)
          callCount += 1
          if (callCount <= 2) return Promise.resolve()
          return new Promise<void>((resolve) => {
            release = resolve
          })
        },
      },
    })
    await scheduler.enqueue({ active: true, input: 0 }).committed
    now = 0.05
    const pause = scheduler.enqueue({ active: false })
    scheduler.pump()
    let isSettled = false
    void pause.committed.then(() => {
      isSettled = true
    })
    await Promise.resolve()
    expect(calls).toHaveLength(3)
    expect(isSettled).toBe(false)
    release()
    await pause.committed
    expect(isSettled).toBe(true)
  })

  it('rejects committed and reports the error when scheduling fails', async () => {
    let now = 0
    let callCount = 0
    const errors: unknown[] = []
    const scheduler = new SafeStretchScheduler({
      now: () => now,
      guardSeconds: 0.02,
      leadSeconds: 0.02,
      onError: (error) => errors.push(error),
      target: {
        schedule: () => {
          callCount += 1
          if (callCount <= 2) return Promise.resolve()
          return Promise.reject(new Error('worklet rejected schedule'))
        },
      },
    })
    await scheduler.enqueue({ active: true, input: 0 }).committed
    now = 0.05
    const pause = scheduler.enqueue({ active: false })
    scheduler.pump()
    await expect(pause.committed).rejects.toThrow(
      'worklet rejected schedule',
    )
    expect(errors).toHaveLength(1)
  })

  it('orders intended targets deterministically and rejects queued work on dispose', async () => {
    const { calls, scheduler, setNow } = setup()
    scheduler.enqueue({ active: true, input: 0 })
    const second = scheduler.enqueue({ rate: 0.5, output: 1 })
    const first = scheduler.enqueue({ active: false, output: 0.5 })
    setNow(0.48)
    scheduler.pump()
    await first.committed
    setNow(0.98)
    scheduler.pump()
    await second.committed
    expect(calls.map((call) => call.output)).toEqual([-1, 0.02, 0.5, 1])

    setNow(2)
    const pending = scheduler.enqueue({ active: true, output: 3 })
    scheduler.dispose()
    await expect(pending.committed).rejects.toThrow(/disposed/i)
    expect(scheduler.pendingCount).toBe(0)
  })
})
