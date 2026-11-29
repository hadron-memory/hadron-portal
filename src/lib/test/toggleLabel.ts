/** A TableFrame toggle's visible text: what follows its icon, comments, the active dot and entities decoded. */
export const labelText = (html: string): string =>
  html.split('</svg>')[1].replace(/<!--.*?-->/g, '').replace(/<span data-testid="table-header-active".*$/s, '').replace(/&amp;/g, '&').trim();
