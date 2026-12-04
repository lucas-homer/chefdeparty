// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react"
import { Effect, Layer } from "effect"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup } from "@testing-library/react"
import { RecipeSearch as RecipeSearchView } from "../example/RecipeSearch"
import { DEBOUNCE_MS, RecipeSearch, RecipeSearchError } from "../example/recipeSearch"

afterEach(cleanup)

const typeQuery = async (value: string) => {
  fireEvent.change(screen.getByLabelText("Search recipes"), { target: { value } })
  await act(() => new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 50)))
}

describe("RecipeSearch view", () => {
  it("shows matching recipes after typing pauses", async () => {
    const search = vi.fn((query: string) => Effect.succeed([{ id: "1", name: `Mushroom ${query}` }]))
    render(<RecipeSearchView layer={Layer.succeed(RecipeSearch, { search })} />)

    await typeQuery("risotto")

    expect(await screen.findByText("Mushroom risotto")).toBeTruthy()
    expect(search).toHaveBeenCalledTimes(1)
  })

  it("shows the error and retries", async () => {
    let attempt = 0
    const search = () =>
      attempt++ === 0
        ? Effect.fail(new RecipeSearchError({ message: "HTTP 500" }))
        : Effect.succeed([{ id: "1", name: "Mushroom risotto" }])
    render(<RecipeSearchView layer={Layer.succeed(RecipeSearch, { search })} />)

    await typeQuery("risotto")
    expect((await screen.findByRole("alert")).textContent).toContain("HTTP 500")

    fireEvent.click(screen.getByText("Try again"))
    expect(await screen.findByText("Mushroom risotto")).toBeTruthy()
  })
})
