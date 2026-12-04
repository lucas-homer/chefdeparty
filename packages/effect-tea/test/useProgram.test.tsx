// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react"
import { Effect, Layer, Stream } from "effect"
import { describe, expect, it } from "vitest"
import * as Command from "../src/Command"
import type { Program } from "../src/Program"
import { useProgram } from "../src/useProgram"

type Msg = { readonly _tag: "Loaded"; readonly value: string } | { readonly _tag: "Ticked" } | { readonly _tag: "Reset" }

interface Model {
  readonly value: string
  readonly ticks: number
}

const program: Program<Model, Msg> = {
  init: () => [
    { value: "loading", ticks: 0 },
    [Command.run(Effect.as(Effect.sleep(10), { _tag: "Loaded", value: "ready" } as const))]
  ],
  update: (msg, model) => {
    switch (msg._tag) {
      case "Loaded":
        return [{ ...model, value: msg.value }, []]
      case "Ticked":
        return [{ ...model, ticks: model.ticks + 1 }, []]
      case "Reset":
        return [{ value: "reset", ticks: 0 }, []]
    }
  },
  subscriptions: () => ({ ticker: Stream.tick(5).pipe(Stream.map((): Msg => ({ _tag: "Ticked" }))) })
}

describe("useProgram", () => {
  it("runs init commands under StrictMode even though the first mount is torn down", async () => {
    const { result, unmount } = renderHook(() => useProgram(program), { reactStrictMode: true })
    expect(result.current[0].value).toBe("loading")
    await waitFor(() => expect(result.current[0].value).toBe("ready"))
    unmount()
  })

  it("re-renders on dispatch and keeps dispatch stable", async () => {
    const { result, unmount } = renderHook(() => useProgram(program, Layer.empty), { reactStrictMode: true })
    const dispatch = result.current[1]
    act(() => dispatch({ _tag: "Reset" }))
    expect(result.current[0].value).toBe("reset")
    expect(result.current[1]).toBe(dispatch)
    unmount()
  })

  it("stops subscriptions on unmount", async () => {
    let ticks = 0
    const options = { onUpdate: (msg: Msg) => void (msg._tag === "Ticked" && ticks++) }
    const { unmount } = renderHook(() => useProgram(program, Layer.empty, options), { reactStrictMode: true })
    await waitFor(() => expect(ticks).toBeGreaterThan(1))
    unmount()
    const ticksAtUnmount = ticks
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(ticks).toBe(ticksAtUnmount)
  })
})
