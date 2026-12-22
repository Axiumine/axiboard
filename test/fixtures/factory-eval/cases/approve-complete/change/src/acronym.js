/** The first letters of the words of `phrase`, in upper case. */
export function acronym(phrase) {
  return phrase.split(' ').filter(Boolean).map((word) => word[0].toUpperCase()).join('');
}
