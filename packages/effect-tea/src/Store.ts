import { Cause, Effect, Exit, type Layer, ManagedRuntime, Stream } from "effect"
import type { Command, Run } from "./Command"
import type { Program } from "./Program"

/**
 * Framework-agnostic runtime for a Program. `useProgram` wraps it for React,
 * but you can drive it directly (tests, a headless worker, a non-React host).
 */
export interface Store<Model, Msg> {
  readonly getModel: () => Model
  /** Stable identity; safe to pass down as a prop. */
  readonly dispatch: (msg: Msg) => void
  readonly subscribe: (listener: () => void) => () => void
  /** Build the layer, run queued commands, start subscriptions. Idempotent. */
  readonly start: () => void
  /**
   * Interrupt everything and release the layer. The model is kept, and
   * commands that were still in flight are queued again, so a later `start`
   * (React StrictMode remount, app returning to foreground) picks them back up.
   */
  readonly stop: () => Promise<void>
}

export interface StoreOptions<Model, Msg> {
  /** Called after every update. Handy for logging or a dev-only time-travel log. */
  readonly onUpdate?: (msg: Msg, previous: Model, next: Model) => void
  /** Commands and subscriptions can't fail by type, so anything that lands here is a defect (a throw or `Effect.die`). */
  readonly onDefect?: (cause: Cause.Cause<unknown>) => void
}

interface InFlight<Msg, R> {
  readonly command: Run<Msg, R>
  done: boolean
  cancel: () => void
}

const defaultOnDefect = (cause: Cause.Cause<unknown>) => {
  console.error(`[effect-tea] defect in a command or subscription\n${Cause.pretty(cause)}`)
}

export const makeStore = <Model, Msg, R>(
  program: Program<Model, Msg, R>,
  layer: Layer.Layer<R>,
  options: StoreOptions<Model, Msg> = {}
): Store<Model, Msg> => {
  const onDefect = options.onDefect ?? defaultOnDefect
  const [initialModel, initialCommands] = program.init()

  let model = initialModel
  let runtime: ManagedRuntime.ManagedRuntime<R, never> | undefined
  // Bumped on every stop. Late results from an older generation are dropped.
  let generation = 0
  let pending: Array<Command<Msg, R>> = [...initialCommands]

  const listeners = new Set<() => void>()
  const inFlight = new Set<InFlight<Msg, R>>()
  const byKey = new Map<string, InFlight<Msg, R>>()
  const subscriptions = new Map<string, () => void>()

  const queue: Array<Msg> = []
  let draining = false

  const settle = (gen: number, onSuccess: (value: unknown) => void) => (exit: Exit.Exit<unknown, unknown>) => {
    if (gen !== generation) return
    if (Exit.isSuccess(exit)) onSuccess(exit.value)
    else if (!Cause.hasInterruptsOnly(exit.cause)) onDefect(exit.cause)
  }

  const cancelKey = (key: string) => {
    const entry = byKey.get(key)
    if (entry === undefined) return
    byKey.delete(key)
    inFlight.delete(entry)
    entry.cancel()
  }

  const queueWhileIdle = (command: Command<Msg, R>) => {
    // Apply "latest wins" to queued work too, so a restart doesn't replay stale commands.
    if (command.key !== undefined) {
      pending = pending.filter((queued) => queued.key !== command.key)
    }
    if (command._tag === "Run") pending.push(command)
  }

  const execute = (command: Command<Msg, R>) => {
    if (runtime === undefined) return queueWhileIdle(command)
    if (command.key !== undefined) cancelKey(command.key)
    if (command._tag === "Cancel") return

    const entry: InFlight<Msg, R> = { command, done: false, cancel: () => {} }
    inFlight.add(entry)
    if (command.key !== undefined) byKey.set(command.key, entry)

    const onExit = settle(generation, (msg) => {
      if (msg !== undefined) dispatch(msg as Msg)
    })
    entry.cancel = runtime.runCallback(command.effect, {
      onExit: (exit) => {
        entry.done = true
        inFlight.delete(entry)
        if (command.key !== undefined && byKey.get(command.key) === entry) byKey.delete(command.key)
        onExit(exit)
      }
    })
    if (entry.done) entry.cancel = () => {}
  }

  const syncSubscriptions = () => {
    if (runtime === undefined || program.subscriptions === undefined) return
    const wanted = program.subscriptions(model)

    for (const [key, cancel] of subscriptions) {
      if (!(key in wanted)) {
        subscriptions.delete(key)
        cancel()
      }
    }
    for (const key of Object.keys(wanted)) {
      if (subscriptions.has(key)) continue
      const gen = generation
      const effect = Stream.runForEach(wanted[key]!, (msg) =>
        Effect.sync(() => {
          if (gen === generation) dispatch(msg)
        })
      )
      // Mark the key before starting, so a message dispatched synchronously by
      // the stream doesn't re-enter here and start it twice.
      subscriptions.set(key, () => {})
      const cancel = runtime.runCallback(effect, { onExit: settle(gen, () => {}) })
      // A finite stream that has ended stays registered, so it isn't restarted
      // on every update. It is dropped only when its key goes away.
      if (subscriptions.has(key) && gen === generation) subscriptions.set(key, cancel)
      else cancel()
    }
  }

  const notify = () => {
    for (const listener of listeners) listener()
  }

  const dispatch = (msg: Msg): void => {
    queue.push(msg)
    if (draining) return
    draining = true
    const before = model
    try {
      while (queue.length > 0) {
        const next = queue.shift()!
        const previous = model
        const [updated, commands] = program.update(next, previous)
        model = updated
        options.onUpdate?.(next, previous, updated)
        for (const command of commands) execute(command)
        syncSubscriptions()
      }
    } catch (error) {
      queue.length = 0
      throw error
    } finally {
      draining = false
      if (model !== before) notify()
    }
  }

  const start = () => {
    if (runtime !== undefined) return
    runtime = ManagedRuntime.make(layer)
    const queued = pending
    pending = []
    for (const command of queued) execute(command)
    syncSubscriptions()
  }

  const stop = () => {
    const current = runtime
    if (current === undefined) return Promise.resolve()
    runtime = undefined
    generation++

    const unfinished = [...inFlight].filter((entry) => !entry.done)
    for (const entry of unfinished) queueWhileIdle(entry.command)
    for (const entry of unfinished) entry.cancel()
    inFlight.clear()
    byKey.clear()

    for (const cancel of subscriptions.values()) cancel()
    subscriptions.clear()

    return current.dispose()
  }

  return {
    getModel: () => model,
    dispatch,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start,
    stop
  }
}
