/** The items of page `page` (numbered from 1), `size` items a page. */
export function paginate(items, page, size) {
  const start = page * size;
  return items.slice(start, start + size);
}
