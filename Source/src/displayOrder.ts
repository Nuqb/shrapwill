/** Natural ordering for names shown in the editor's English-language catalogs. */
export const compareLabels = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
  .compare;

export function compareNames(a: { name: string }, b: { name: string }) {
  return compareLabels(a.name, b.name);
}
