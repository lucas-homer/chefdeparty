import type { Stream } from "effect"
import type { Command } from "./Command"

/** What `init` and `update` return: the next model plus the commands to run. */
export type Next<Model, Msg, R = never> = readonly [Model, ReadonlyArray<Command<Msg, R>>]

/**
 * Long-lived message sources, keyed by a stable string.
 *
 * After every update the runtime compares keys with what is running:
 * new keys start, missing keys stop, and keys still present are left alone.
 * Put any parameters in the key (`poll:${artistId}`) so a change restarts the stream.
 */
export type Subscriptions<Msg, R = never> = Readonly<Record<string, Stream.Stream<Msg, never, R>>>

export interface Program<Model, Msg, R = never> {
  /** Called once per runtime. Return fresh state each time. */
  readonly init: () => Next<Model, Msg, R>
  /** Pure: no I/O, no clocks, no randomness. Side effects go in the returned commands. */
  readonly update: (msg: Msg, model: Model) => Next<Model, Msg, R>
  readonly subscriptions?: (model: Model) => Subscriptions<Msg, R>
}

/** Return the model with no commands. */
export const noCmd = <Model>(model: Model): Next<Model, never> => [model, []]

/** Return the model with the given commands. */
export const withCmd = <Model, Msg, R>(model: Model, ...commands: ReadonlyArray<Command<Msg, R>>): Next<Model, Msg, R> => [
  model,
  commands
]
