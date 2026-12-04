import { Context, Data, Effect, Layer } from "effect"
import { Command, type Next, type Program, noCmd, withCmd } from "../src"

// ── Services ────────────────────────────────────────────────────────────────

export interface Recipe {
  readonly id: string
  readonly name: string
}

export class RecipeSearchError extends Data.TaggedError("RecipeSearchError")<{ readonly message: string }> {}

export class RecipeSearch extends Context.Service<
  RecipeSearch,
  { readonly search: (query: string) => Effect.Effect<ReadonlyArray<Recipe>, RecipeSearchError> }
>()("RecipeSearch") {}

/**
 * Chef de Party has no search endpoint yet, so this lists the signed-in user's
 * recipes from `GET /api/recipes` and filters by name in the client. Swap the
 * body for a real search call when one exists; nothing else changes.
 * Interrupting the effect aborts the request.
 */
export const RecipeSearchHttp = (baseUrl = "") =>
  Layer.succeed(RecipeSearch, {
    search: (query) =>
      Effect.tryPromise({
        try: async (signal) => {
          const response = await fetch(`${baseUrl}/api/recipes`, { signal, credentials: "same-origin" })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const recipes = (await response.json()) as ReadonlyArray<Recipe>
          const needle = query.toLowerCase()
          return recipes.filter((recipe) => recipe.name.toLowerCase().includes(needle))
        },
        catch: (error) => new RecipeSearchError({ message: error instanceof Error ? error.message : String(error) })
      })
  })

// ── Model ───────────────────────────────────────────────────────────────────

export type Results = Data.TaggedEnum<{
  Idle: {}
  Loading: {}
  Loaded: { readonly recipes: ReadonlyArray<Recipe> }
  Failed: { readonly message: string }
}>
export const Results = Data.taggedEnum<Results>()

export interface Model {
  readonly query: string
  readonly results: Results
}

// ── Messages ────────────────────────────────────────────────────────────────

export type Msg = Data.TaggedEnum<{
  QueryChanged: { readonly query: string }
  DebounceElapsed: {}
  SearchSucceeded: { readonly query: string; readonly recipes: ReadonlyArray<Recipe> }
  SearchFailed: { readonly query: string; readonly message: string }
  RetryPressed: {}
}>
export const Msg = Data.taggedEnum<Msg>()

// ── Commands ────────────────────────────────────────────────────────────────

export const DEBOUNCE_MS = 300

const debounce = Command.delay("debounce", DEBOUNCE_MS, Msg.DebounceElapsed())

/** Keyed, so starting a new search interrupts (and aborts) the previous one. */
export const search = (query: string): Command.Command<Msg, RecipeSearch> =>
  Command.keyed(
    "search",
    Effect.gen(function* () {
      const service = yield* RecipeSearch
      const recipes = yield* service.search(query)
      return Msg.SearchSucceeded({ query, recipes })
    }).pipe(Effect.catch((error) => Effect.succeed(Msg.SearchFailed({ query, message: error.message }))))
  )

// ── Update ──────────────────────────────────────────────────────────────────

const startSearch = (model: Model): Next<Model, Msg, RecipeSearch> =>
  model.query.trim() === ""
    ? noCmd({ ...model, results: Results.Idle() })
    : withCmd({ ...model, results: Results.Loading() }, search(model.query.trim()))

export const update = (msg: Msg, model: Model): Next<Model, Msg, RecipeSearch> =>
  Msg.$match(msg, {
    QueryChanged: ({ query }) =>
      query.trim() === ""
        ? withCmd({ query, results: Results.Idle() }, Command.cancel("debounce"), Command.cancel("search"))
        : // Stop any search for the old text; a new one starts when typing pauses.
          withCmd({ ...model, query }, Command.cancel("search"), debounce),

    DebounceElapsed: () => startSearch(model),

    RetryPressed: () => startSearch(model),

    // Results for a query the user has since changed are dropped.
    SearchSucceeded: ({ query, recipes }) =>
      query === model.query.trim() ? noCmd({ ...model, results: Results.Loaded({ recipes }) }) : noCmd(model),

    SearchFailed: ({ query, message }) =>
      query === model.query.trim() ? noCmd({ ...model, results: Results.Failed({ message }) }) : noCmd(model)
  })

export const recipeSearch: Program<Model, Msg, RecipeSearch> = {
  init: () => noCmd({ query: "", results: Results.Idle() }),
  update
}
