/** `value` kept between `min` and `max`. */
export function clamp(value, min, max) {
  if (min > max) throw new RangeError(`min ${min} is greater than max ${max}`);
  return Math.min(max, Math.max(min, value));
}
