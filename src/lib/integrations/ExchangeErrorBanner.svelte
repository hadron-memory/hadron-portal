<script lang="ts">
  // #2997: a failed mailbox connect can land on the dashboard with `exchangeError` and `ref` in the URL. Nothing from
  // the URL is printed except a `ref` that passes exchangeReference; the error text comes from a fixed table.
  // Nothing is stored: dismissing hides it for this landing, and a reload with the same URL shows it again.
  import { t } from '$lib/i18n/t';
  import { exchangeErrorLabel } from './exchange-error';
  import { exchangeReference } from './exchange-ref';

  let { params }: { params: URLSearchParams } = $props();

  const label = $derived(exchangeErrorLabel(params.get('exchangeError')));
  const reference = $derived(exchangeReference(params));
  // Keyed by the query so a different landing in the same mounted page shows its own banner.
  let dismissedFor = $state<string | null>(null);
</script>

{#if label && dismissedFor !== params.toString()}
  <div
    role="alert"
    data-testid="exchange-error"
    class="flex items-start justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
  >
    <div>
      <div>{label}</div>
      {#if reference}<div data-testid="exchange-reference" class="mt-1">{t('form.org-exchange.reference-label', 'Reference:')} {reference}</div>{/if}
    </div>
    <button
      type="button"
      onclick={() => (dismissedFor = params.toString())}
      class="shrink-0 rounded px-2 py-0.5 font-medium hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:hover:bg-red-900"
    >{t('exchange.error.dismiss', 'Dismiss')}</button>
  </div>
{/if}
