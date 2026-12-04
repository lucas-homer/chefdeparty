import { useProgram } from "../src"
import { Msg, RecipeSearchHttp, recipeSearch, Results } from "./recipeSearch"

// Module scope, so a re-render never rebuilds the layer.
const RecipeSearchLive = RecipeSearchHttp()

/**
 * The view is a plain function of the model. In React Native, swap the
 * elements for View/TextInput/FlatList; the program doesn't change.
 * (In the app proper, use the shadcn components instead of raw elements.)
 */
export function RecipeSearch({ layer = RecipeSearchLive }: { readonly layer?: typeof RecipeSearchLive }) {
  const [model, dispatch] = useProgram(recipeSearch, layer)

  return (
    <div>
      <input
        aria-label="Search recipes"
        value={model.query}
        onChange={(event) => dispatch(Msg.QueryChanged({ query: event.target.value }))}
        placeholder="Search recipes"
      />
      {Results.$match(model.results, {
        Idle: () => null,
        Loading: () => <p role="status">Searching…</p>,
        Failed: ({ message }) => (
          <div role="alert">
            <p>Couldn't load recipes: {message}</p>
            <button type="button" onClick={() => dispatch(Msg.RetryPressed())}>
              Try again
            </button>
          </div>
        ),
        Loaded: ({ recipes }) =>
          recipes.length === 0 ? (
            <p>No recipes match “{model.query}”.</p>
          ) : (
            <ul>
              {recipes.map((recipe) => (
                <li key={recipe.id}>{recipe.name}</li>
              ))}
            </ul>
          )
      })}
    </div>
  )
}
