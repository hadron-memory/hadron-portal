import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
/** portal#1949: token use moved into the App's Activity tab. Old links keep their account and what-if. */
export const load: PageServerLoad = ({ params, url }) => {
  const query = new URLSearchParams(url.searchParams);
  query.set('tab', 'usage');
  redirect(307, `/app/apps/${encodeURIComponent(params.appId)}?${query}`);
};
