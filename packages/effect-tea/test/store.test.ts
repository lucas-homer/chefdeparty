import { Context, Effect, Layer, Stream } from "effect"
import { describe, expect, it, vi } from "vitest"
import * as Command from "../src/Command"
import type { Next, Program } from "../src/Program"
import { makeStore } from "../src/Store"

type Msg = { readonly _tag: "Got"; readonly value: string } | { readonly _tag: "Send"; readonly command: Command.Command<Msg> }

interface Model {
  readonly log: ReadonlyArray<string>
}

const Got = (value: string): Msg => ({ _tag: "Got", value })
const Send = (command: Command.Command<Msg>): Msg => ({ _tag: "Send", command })

/** A program that logs every Got and runs whatever command a Send carries. */
const harness = (
  init: ReadonlyArray<Command.Command<Msg>> = [],
  subscriptions?: Program<Model, Msg>["subscriptions"]
): Program<Model, Msg> => ({
  init: (): Next<Model, Msg> => [{ log: [] }, init],
  update: (msg, model) =>
    msg._tag === "Got" ? [{ log: [...model.log, msg.value] }, []] : [model, [msg.command]],
  ...(subscriptions ? { subscriptions } : {})
})

const after = (ms: number, value: string) => Command.run(Effect.as(Effect.sleep(ms), Got(value)))
const keyedAfter = (key: string, ms: number, value: string) => Command.keyed(key, Effect.as(Effect.sleep(ms), Got(value)))
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

describe("makeStore", () => {
  it("runs init commands on start and notifies listeners", async () => {
    const store = makeStore(harness([after(5, "a")]), Layer.empty)
    const listener = vi.fn()
    store.subscribe(listener)

    store.start()
    await tick(30)

    expect(store.getModel().log).toEqual(["a"])
    expect(listener).toHaveBeenCalledTimes(1)
    await store.stop()
  })

  it("does nothing before start except queue commands", async () => {
    const store = makeStore(harness(), Layer.empty)
    store.dispatch(Send(after(1, "queued")))
    await tick(20)
    expect(store.getModel().log).toEqual([])

    store.start()
    await tick(20)
    expect(store.getModel().log).toEqual(["queued"])
    await store.stop()
  })

  it("lets a newer keyed command replace one in flight", async () => {
    const store = makeStore(harness(), Layer.empty)
    store.start()

    store.dispatch(Send(keyedAfter("k", 20, "old")))
    store.dispatch(Send(keyedAfter("k", 5, "new")))
    store.dispatch(Send(keyedAfter("other", 5, "unrelated")))
    await tick(50)

    expect([...store.getModel().log].sort()).toEqual(["new", "unrelated"])
    await store.stop()
  })

  it("cancels a keyed command", async () => {
    const store = makeStore(harness(), Layer.empty)
    store.start()

    store.dispatch(Send(keyedAfter("k", 10, "never")))
    store.dispatch(Send(Command.cancel("k")))
    await tick(40)

    expect(store.getModel().log).toEqual([])
    await store.stop()
  })

  it("dispatches nothing for fire-and-forget commands", async () => {
    const sideEffect = vi.fn()
    const store = makeStore(harness(), Layer.empty)
    const listener = vi.fn()
    store.subscribe(listener)
    store.start()

    store.dispatch(Send(Command.fire(Effect.sync(sideEffect))))
    await tick(10)

    expect(sideEffect).toHaveBeenCalledTimes(1)
    expect(listener).not.toHaveBeenCalled()
    await store.stop()
  })

  it("drops late results after stop and replays unfinished work on restart (StrictMode remount)", async () => {
    const store = makeStore(harness([after(15, "init")]), Layer.empty)
    store.start()
    await store.stop()
    await tick(30)
    expect(store.getModel().log).toEqual([])

    store.start()
    await tick(40)
    expect(store.getModel().log).toEqual(["init"])
    await store.stop()
  })

  it("keeps only the latest keyed command when replaying", async () => {
    const store = makeStore(harness(), Layer.empty)
    store.dispatch(Send(keyedAfter("k", 1, "stale")))
    store.dispatch(Send(keyedAfter("k", 1, "fresh")))
    store.start()
    await tick(30)
    expect(store.getModel().log).toEqual(["fresh"])
    await store.stop()
  })

  it("starts and stops subscriptions by key as the model changes", async () => {
    // Subscribe to a ticker until three ticks have been logged.
    const ticker = Stream.tick(5).pipe(Stream.map(() => Got("tick")))
    const store = makeStore(
      harness([], (model) => (model.log.length < 3 ? { ticker } : {})),
      Layer.empty
    )
    store.start()
    await tick(80)

    expect(store.getModel().log).toEqual(["tick", "tick", "tick"])
    await store.stop()
  })

  it("does not restart a finite subscription while its key is still wanted", async () => {
    const store = makeStore(
      harness([], () => ({ once: Stream.make(Got("once")) })),
      Layer.empty
    )
    store.start()
    await tick(20)
    store.dispatch(Got("other"))
    await tick(20)

    expect(store.getModel().log).toEqual(["once", "other"])
    await store.stop()
  })

  it("provides services from the layer", async () => {
    class Greeter extends Context.Service<Greeter, { readonly greet: Effect.Effect<string> }>()("Greeter") {}
    const program: Program<ReadonlyArray<string>, string, Greeter> = {
      init: () => [[], [Command.run(Effect.gen(function* () { return yield* (yield* Greeter).greet }))]],
      update: (msg, model) => [[...model, msg], []]
    }
    const store = makeStore(program, Layer.succeed(Greeter, { greet: Effect.succeed("hello") }))
    store.start()
    await tick(10)
    expect(store.getModel()).toEqual(["hello"])
    await store.stop()
  })

  it("reports defects instead of dispatching", async () => {
    const onDefect = vi.fn()
    const store = makeStore(harness([Command.run(Effect.die(new Error("boom")))]), Layer.empty, { onDefect })
    store.start()
    await tick(10)

    expect(onDefect).toHaveBeenCalledTimes(1)
    expect(store.getModel().log).toEqual([])
    await store.stop()
  })

  it("reports every update to onUpdate", () => {
    const onUpdate = vi.fn()
    const store = makeStore(harness(), Layer.empty, { onUpdate })
    store.dispatch(Got("a"))
    expect(onUpdate).toHaveBeenCalledWith(Got("a"), { log: [] }, { log: ["a"] })
  })
})
