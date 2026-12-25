/** True while the key press belongs to an unfinished Korean (IME) letter. Safari reports the closing key only by its code, 229. */
export function isComposingKey(event: KeyboardEvent) {
  return event.isComposing || event.keyCode === 229
}
