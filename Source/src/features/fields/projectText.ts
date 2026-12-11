/** These textareas apply one timeline edit when the user leaves the field. */
export function isProjectText(target: EventTarget | null): target is HTMLTextAreaElement {
  return target instanceof HTMLTextAreaElement && target.hasAttribute('data-project-text');
}

export function finishProjectText() {
  const field = document.activeElement;
  if (isProjectText(field)) field.blur();
}
