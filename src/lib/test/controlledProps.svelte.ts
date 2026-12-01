/**
 * Props for a controlled component under test (#2836 blind review P2).
 *
 * A harness that only records `onchange` never feeds the emitted value back as
 * `value`, so every edit is applied to the ORIGINAL text and a test cannot tell
 * "the first edit was kept" from "it was discarded". Here the emission becomes
 * the next `value`, as it does in the page, so edits accumulate.
 */
export function controlledProps(initial: string) {
  const emitted: string[] = [];
  const props = $state({
    value: initial,
    onchange: (next: string) => {
      emitted.push(next);
      props.value = next;
    },
  });
  return { props, emitted };
}
