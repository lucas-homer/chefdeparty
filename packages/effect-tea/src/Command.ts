import { Effect } from "effect"

/**
 * A description of a side effect. `update` returns commands; it never runs them.
 * The runtime runs each command and dispatches the message it produces.
 *
 * The error channel is `never` on purpose: a command must turn every failure
 * into a message, so the update function decides what a failure means.
 */
export type Command<Msg, R = never> = Run<Msg, R> | Cancel

export interface Run<Msg, R> {
  readonly _tag: "Run"
  /** Commands that share a key replace each other: starting one interrupts the one in flight. */
  readonly key: string | undefined
  /** `undefined` means "no message" (see `fire`). */
  readonly effect: Effect.Effect<Msg | undefined, never, R>
}

export interface Cancel {
  readonly _tag: "Cancel"
  readonly key: string
}

/** Run an effect and dispatch the message it succeeds with. */
export const run = <Msg, R>(effect: Effect.Effect<Msg, never, R>): Command<Msg, R> => ({
  _tag: "Run",
  key: undefined,
  effect
})

/**
 * Like `run`, but starting it interrupts any command in flight under the same key.
 * Use for "latest wins" work: debounces, searches, refreshes.
 */
export const keyed = <Msg, R>(key: string, effect: Effect.Effect<Msg, never, R>): Command<Msg, R> => ({
  _tag: "Run",
  key,
  effect
})

/** Interrupt the command in flight under `key`, if any. */
export const cancel = (key: string): Command<never> => ({ _tag: "Cancel", key })

/** Run an effect for its side effect only (analytics, haptics, logging). No message is dispatched. */
export const fire = <R>(effect: Effect.Effect<unknown, never, R>, key?: string): Command<never, R> => ({
  _tag: "Run",
  key,
  effect: Effect.as(effect, undefined)
})

/** Turn a command into a message after `delay`. Keyed, so a newer one with the same key resets the timer. */
export const delay = <Msg>(key: string, millis: number, msg: Msg): Command<Msg> =>
  keyed(key, Effect.as(Effect.sleep(millis), msg))

/** Wrap a child program's command so its messages become parent messages. */
export const map = <A, B, R>(command: Command<A, R>, f: (a: A) => B): Command<B, R> =>
  command._tag === "Cancel"
    ? command
    : {
        _tag: "Run",
        key: command.key,
        effect: Effect.map(command.effect, (a) => (a === undefined ? undefined : f(a)))
      }
