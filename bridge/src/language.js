// The language Google writes the turns in: the iPhone's, if the watch can show its letters.
const LATIN = new Set("en es fr de it pt nl sv da no nb fi pl cs sk hu ro hr sl et lv lt tr id ms ca".split(" "));

export function plainLanguage(accepted) {
  const first = (accepted ?? "").match(/^[a-zA-Z]{2,3}(-[a-zA-Z]{2,4})?/)?.[0] ?? "en";
  return LATIN.has(first.slice(0, 2).toLowerCase()) ? first : "en";
}
