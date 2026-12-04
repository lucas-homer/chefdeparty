import { Layer } from "effect"
import { useEffect, useState, useSyncExternalStore } from "react"
import type { Program } from "./Program"
import { makeStore, type Store, type StoreOptions } from "./Store"

/**
 * Run a Program for the lifetime of a component.
 *
 * Like `useReducer`, the program, layer and options are read once on mount;
 * changing them later has no effect. Define programs and layers at module scope.
 *
 * Works under StrictMode: the simulated unmount interrupts in-flight commands
 * and the remount runs them again.
 */
export function useProgram<Model, Msg, R = never>(
  program: Program<Model, Msg, R>,
  // The layer is optional only when the program needs no services.
  ...args: [R] extends [never]
    ? [layer?: Layer.Layer<never>, options?: StoreOptions<Model, Msg>]
    : [layer: Layer.Layer<R>, options?: StoreOptions<Model, Msg>]
): readonly [Model, (msg: Msg) => void] {
  const [layer, options] = args
  const store = useStore(program, (layer ?? Layer.empty) as Layer.Layer<R>, options)
  const model = useSyncExternalStore(store.subscribe, store.getModel, store.getModel)
  return [model, store.dispatch] as const
}

/** The underlying store, for when you want to pass it to children or read it outside render. */
export function useStore<Model, Msg, R>(
  program: Program<Model, Msg, R>,
  layer: Layer.Layer<R>,
  options?: StoreOptions<Model, Msg>
): Store<Model, Msg> {
  const [store] = useState(() => makeStore(program, layer, options))
  useEffect(() => {
    store.start()
    return () => {
      void store.stop()
    }
  }, [store])
  return store
}
