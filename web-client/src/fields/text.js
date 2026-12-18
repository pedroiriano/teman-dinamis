// Unicode White_Space yang sama dengan strings.TrimSpace/Fields pada Go.
const spaces = /[\u0009-\u000d \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;
const content = /[^\u0009-\u000d \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
export const hasText = (value) => content.test(String(value));
export const wordCount = (value) => String(value).split(spaces).filter(Boolean).length;
