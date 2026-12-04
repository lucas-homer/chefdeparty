import { Effect, Layer } from "effect"
import { describe, expect, it } from "vitest"
import type { Command } from "../src/Command"
import { makeStore } from "../src/Store"
import {
  type Recipe,
  RecipeSearch,
  RecipeSearchError,
  DEBOUNCE_MS,
  recipeSearch,
  type Model,
  Msg,
  Results,
  search,
  update
} from "../example/recipeSearch"

const model = (overrides: Partial<Model> = {}): Model => ({ query: "", results: Results.Idle(), ...overrides })

const runCommand = <M, R>(command: Command<M, R>, layer: Layer.Layer<R>) => {
  if (command._tag !== "Run") throw new Error("expected a Run command")
  return Effect.runPromise(Effect.provide(command.effect, layer))
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const mushroomRisotto: Recipe = { id: "1", name: "Mushroom risotto" }

describe("recipeSearch.update", () => {
  it("starts idle with no commands", () => {
    const [initial, commands] = recipeSearch.init()
    expect(initial.results._tag).toBe("Idle")
    expect(commands).toEqual([])
  })

  it("debounces typing instead of searching right away", () => {
    const [next, commands] = update(Msg.QueryChanged({ query: "ris" }), model())
    expect(next.query).toBe("ris")
    expect(next.results._tag).toBe("Idle")
    expect(commands).toHaveLength(2)
    expect(commands[0]).toEqual({ _tag: "Cancel", key: "search" })
    expect(commands[1]).toMatchObject({ _tag: "Run", key: "debounce" })
  })

  it("clears results and cancels pending work when the query is emptied", () => {
    const [next, commands] = update(Msg.QueryChanged({ query: "  " }), model({ query: "ris", results: Results.Loading() }))
    expect(next.results._tag).toBe("Idle")
    expect(commands).toEqual([
      { _tag: "Cancel", key: "debounce" },
      { _tag: "Cancel", key: "search" }
    ])
  })

  it("searches the trimmed query when the debounce fires", () => {
    const [next, commands] = update(Msg.DebounceElapsed(), model({ query: " ris " }))
    expect(next.results._tag).toBe("Loading")
    expect(commands).toHaveLength(1)
    expect(commands[0]).toMatchObject({ _tag: "Run", key: "search" })
  })

  it("shows results for the current query", () => {
    const [next] = update(
      Msg.SearchSucceeded({ query: "ris", recipes: [mushroomRisotto] }),
      model({ query: "ris", results: Results.Loading() })
    )
    expect(next.results).toEqual(Results.Loaded({ recipes: [mushroomRisotto] }))
  })

  it("drops results for a query the user has moved on from", () => {
    const current = model({ query: "risot", results: Results.Loading() })
    const [next, commands] = update(Msg.SearchSucceeded({ query: "ris", recipes: [mushroomRisotto] }), current)
    expect(next).toBe(current)
    expect(commands).toEqual([])
  })

  it("shows the error and lets the user retry", () => {
    const failed = update(Msg.SearchFailed({ query: "ris", message: "HTTP 500" }), model({ query: "ris" }))[0]
    expect(failed.results).toEqual(Results.Failed({ message: "HTTP 500" }))

    const [retrying, commands] = update(Msg.RetryPressed(), failed)
    expect(retrying.results._tag).toBe("Loading")
    expect(commands[0]).toMatchObject({ key: "search" })
  })
})

describe("search command", () => {
  it("turns API results into SearchSucceeded", async () => {
    const api = Layer.succeed(RecipeSearch, { search: () => Effect.succeed([mushroomRisotto]) })
    expect(await runCommand(search("ris"), api)).toEqual(Msg.SearchSucceeded({ query: "ris", recipes: [mushroomRisotto] }))
  })

  it("turns API failures into SearchFailed instead of failing", async () => {
    const api = Layer.succeed(RecipeSearch, {
      search: () => Effect.fail(new RecipeSearchError({ message: "HTTP 503" }))
    })
    expect(await runCommand(search("ris"), api)).toEqual(Msg.SearchFailed({ query: "ris", message: "HTTP 503" }))
  })
})

describe("recipeSearch end to end", () => {
  it("debounces keystrokes into one search and aborts superseded requests", async () => {
    const calls: Array<string> = []
    let aborted = 0
    const api = Layer.succeed(RecipeSearch, {
      search: (query) =>
        Effect.sleep(50).pipe(
          Effect.as([{ id: query, name: query }]),
          Effect.tap(() => Effect.sync(() => calls.push(query))),
          Effect.onInterrupt(() => Effect.sync(() => aborted++))
        )
    })
    const store = makeStore(recipeSearch, api)
    store.start()

    for (const query of ["r", "ri", "ris"]) store.dispatch(Msg.QueryChanged({ query }))
    await sleep(DEBOUNCE_MS + 100)
    expect(calls).toEqual(["ris"])
    expect(store.getModel().results).toEqual(Results.Loaded({ recipes: [{ id: "ris", name: "ris" }] }))

    // Type again while a search is in flight: the old request is interrupted.
    store.dispatch(Msg.QueryChanged({ query: "risot" }))
    await sleep(DEBOUNCE_MS + 10)
    store.dispatch(Msg.QueryChanged({ query: "Mushroom risotto" }))
    await sleep(DEBOUNCE_MS + 100)
    expect(aborted).toBe(1)
    expect(store.getModel().results).toEqual(Results.Loaded({ recipes: [{ id: "Mushroom risotto", name: "Mushroom risotto" }] }))

    await store.stop()
  })
})
