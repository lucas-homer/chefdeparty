# @chefdeparty/effect-tea

The Elm Architecture on [Effect](https://effect.website), for React and React Native.
About 350 lines, comments included, with no dependencies beyond `effect` and
`react`. The runtime doesn't care what renders: React DOM here, React Native
later. See [`plans/effect-rn.md`](../../plans/effect-rn.md) for why it exists.

```
           ┌────────── Msg ◄───────────────┐
           ▼                               │
  update(msg, model) ──► [model', commands]│
           │                    │          │
           ▼                    ▼          │
      view(model)        runtime runs ─────┤
                         Effects + Streams ┘
```

- **One model, one pure `update`.** No hooks for state, no hidden mutation.
- **Commands are descriptions.** `update` returns Effects; the runtime runs them.
  Their error type is `never`, so every failure has to become a message.
- **Services come from a Layer.** Swap the real API for a fake in tests or previews.
- **Keyed commands** give "latest wins" for free: a new `search` interrupts
  (and aborts) the one in flight, and the same goes for debounces.
- **Subscriptions** are keyed Streams derived from the model. The runtime starts
  and stops them as keys appear and disappear.
- **StrictMode-safe.** The simulated unmount interrupts in-flight commands, and
  the remount runs them again.

## Usage

```tsx
import { Command, noCmd, withCmd, useProgram, type Program } from "effect-tea"

const program: Program<Model, Msg, RecipeSearch> = {
  init: () => noCmd({ query: "", results: Results.Idle() }),
  update: (msg, model) => Msg.$match(msg, {
    QueryChanged: ({ query }) => withCmd({ ...model, query }, Command.cancel("search"), debounce),
    DebounceElapsed: () => withCmd({ ...model, results: Results.Loading() }, search(model.query)),
    // ...
  })
}

function Screen() {
  const [model, dispatch] = useProgram(program, RecipeSearchLive)
  // render from model; call dispatch(Msg.X(...)) from handlers
}
```

`example/` has a recipe search: `recipeSearch.ts` holds the program and
`RecipeSearch.tsx` the React DOM view. A React Native view would use the same
program with `View`, `TextInput` and `FlatList` in place of the elements.

## API

| | |
|---|---|
| `Command.run(effect)` | Run, then dispatch the message it returns |
| `Command.keyed(key, effect)` | Same, but interrupts the in-flight command with that key |
| `Command.cancel(key)` | Interrupt the in-flight command with that key |
| `Command.delay(key, ms, msg)` | Keyed timer, handy for debouncing |
| `Command.fire(effect)` | Side effect only; dispatches nothing |
| `Command.map(cmd, f)` | Lift a child program's command into the parent's message type |
| `useProgram(program, layer?, options?)` | `[model, dispatch]`; `dispatch` is stable |
| `makeStore(program, layer, options?)` | The framework-free runtime underneath, for tests or non-React hosts |

`options.onUpdate(msg, prev, next)` sees every transition, which is useful for a
dev logger. `options.onDefect(cause)` receives throws and `Effect.die`s (by
default they go to `console.error`).

## Testing

`update` is a pure function, so most tests are plain input/output checks. To test a
command, run its effect with a fake layer. For an end-to-end check, drive
`makeStore` with a fake layer and no React. See `test/`.

```
pnpm --filter @chefdeparty/effect-tea test   # tsc + vitest; also run by the root `pnpm test`
```

## Notes

- `program`, `layer` and `options` are read once on mount, like `useReducer`.
  Define them at module scope.
- The layer is built per mounted program and released on unmount. If you need a
  service shared across screens (a cache, an auth session), build it once and
  provide it from the parent layer, or lift the state into a parent program.
- Subscription keys identify streams. Put any parameters in the key
  (`poll:${id}`), so a change restarts the stream.
- Built against Effect 4.2. Effect 3 differs mainly in service declarations
  (`Context.Tag`), `Effect.catchAll`, and the `ManagedRuntime` calls
  in `Store.ts`.
