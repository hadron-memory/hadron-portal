/**
 * portal#2751: one shared `onError` for a form POST that fails before any ActionResult comes back (a rejected
 * fetch, an edge HTML 5xx, kit's CSRF 403, or an error an action throws outside its own catch). An answered
 * failure (`fail()` or `message()` with a status) goes to `onUpdated`, never here.
 *
 * Superforms' default `onError` is `throw event.result.error`, and it runs before the submit completes: the form
 * stays "submitting" for the page's lifetime, `multipleSubmits: 'prevent'` drops every later submit, and nothing
 * is shown. A custom `onError` fixes the first two but, per
 * `hrn:node:hadronmemory.com:hadron-portal:findings:custom-superform-onerror-swallows-error-results`, sets no
 * message, so this helper sets the form's own one. The transport error's text is never shown.
 *
 * The sign-in family keeps `email-submit-failure.svelte.ts`: it also tells a lost connection from an answered
 * failure and resets Turnstile. Every other form names this.
 */
import { postFailureStrings } from '$lib/i18n/post-failure-strings';

export type PostFailureCopy =
  | { kind: 'create'; what: string; checkIn: string }
  | { kind: 'change'; /** The whole clause: "the memory was detached". */ what: string }
  | { kind: 'send'; /** The whole clause: "your message was sent". */ what: string };

/** The message for a POST whose outcome is unknown. A create sends the person to check before a second submit. */
export function postFailureText(copy: PostFailureCopy): string {
  if (copy.kind === 'create') return postFailureStrings.create(copy.what, copy.checkIn);
  return copy.kind === 'send' ? postFailureStrings.send(copy.what) : postFailureStrings.change(copy.what);
}

/** The part of a superForm `message` store this helper writes. */
export type MessageSink = { set: (message: App.Superforms.Message) => void };

/**
 * Use as the superForm `onError`:
 * `onError: postFailureOnError((): MessageSink => message, postFailureText({ ... }))`.
 *
 * `message` is a getter because the store comes out of the very `superForm(` call that takes this `onError`:
 * naming it directly reads it before it exists. Annotate the getter `(): MessageSink`: unannotated, TypeScript
 * infers the store's type from the options that contain the getter and reports a circular type. (Superforms does
 * pass its own `message` to `onError` at runtime, but its public event type omits it.)
 */
export function postFailureOnError(message: () => MessageSink, text: string) {
  return (_event?: unknown): void => {
    message().set({ type: 'error', text, unconfirmed: true });
  };
}

/**
 * The text of a message `postFailureOnError` set, or null for anything else. A page that reads its message only
 * through `scopedActionError` shows nothing for a POST that got no answer (no action result was submitted), so it
 * falls back to this. It matches only the unconfirmed marker, so an answered failure stays with
 * `scopedActionError`'s scoping and is never shown twice.
 */
export function unconfirmedPostText(message: App.Superforms.Message | null | undefined): string | null {
  return message?.type === 'error' && message.unconfirmed ? message.text : null;
}
