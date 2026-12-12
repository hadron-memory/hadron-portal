// The Approve form of the Boot prompt tab (portal#3152). It is a factory so the page can create the form above the tab's
// source-mode branch: an answer to a press still out must be read when the tab has been torn down under it.
import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
import { invalidateAll } from '$app/navigation';
import { t } from '$lib/i18n/t';
import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
import type { bootApproveSchema } from './schema';

export type ApproveForm = SuperValidated<Infer<typeof bootApproveSchema, 'zod4'>, App.Superforms.Message>;
/** Returned by a press: takes its refusal, and answers false when the reader has since left the tab or the Agent. */
export type ReportRefusal = (refusal: string) => boolean;

export function createBootApprove(initial: ApproveForm, onPress?: () => ReportRefusal) {
  let report: ReportRefusal | undefined;
  const approve = superForm(initial, {
    // Not run for a second press while one is out (superforms cancels it first), so `report` is the pending one's.
    onSubmit: () => { report = onPress?.(); },
    resetForm: false, clearOnSubmit: 'none', invalidateAll: 'force',
    // portal#2751: the POST may have gone through, so the copy says it is unconfirmed and that trying again is safe.
    onError: postFailureOnError((): MessageSink => approve.message, postFailureText({ kind: 'change', what: t('form.boot-approve.unconfirmed', 'the revision was approved') })),
    // A revision that moved on under the manager: the page reloads with the newest one. The reload rebinds
    // superForm from the fresh loader form and clears its message, so the refusal is handed to the page first
    // (hrn:node:hadronmemory.com:hadron-portal:findings:invalidateall-drops-failed-action-form).
    onResult: ({ result, cancel }) => {
      if (result.type !== 'failure') return;
      const said = (result.data as { form?: { message?: App.Superforms.Message } } | undefined)?.form?.message;
      // A refusal nobody is waiting for is not applied at all: no message, and no jump back to this tab.
      if (said?.type === 'error' && report?.(said.text) === false) cancel();
      // A reload that fails leaves the refusal and the old revision on screen; Refresh is the retry.
      if (result.status === 409) invalidateAll().catch(() => {});
    },
  });
  return approve;
}
