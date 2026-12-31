// The list without the item if it was there, or with it at the end if it wasn't.
export const flip = <T,>(list: readonly T[], item: T): T[] =>
  list.includes(item) ? list.filter(x => x !== item) : [...list, item];
