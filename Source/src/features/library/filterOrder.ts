import { compareNames } from '../../displayOrder.ts';

/** Keep the reset action first in the filter picker. */
export function compareFilters(a: { name: string }, b: { name: string }) {
  return Number(b.name === 'Original') - Number(a.name === 'Original') || compareNames(a, b);
}
