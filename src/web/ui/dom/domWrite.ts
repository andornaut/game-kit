// Writing an equal attribute still queues a mutation record and can restyle the element, and equal
// text replaces the text node, so a control that refreshes often writes through these.

// Sets the attribute, or removes it for undefined, only where that changes it.
export function writeAttribute(name: string, value: string | undefined, element: Element): void {
  if (value === undefined) {
    element.removeAttribute(name);
  } else if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

// Sets element.dataset[name] only where it differs.
export function writeData(name: string, value: string, element: HTMLElement | SVGElement): void {
  if (element.dataset[name] !== value) {
    element.dataset[name] = value;
  }
}

export function writeHidden(hidden: boolean, element: HTMLElement): void {
  if (element.hidden !== hidden) {
    element.hidden = hidden;
  }
}

// Sets the element's text only where it differs. Child elements are always replaced, since their
// joined text can equal the new text.
export function writeText(text: string, element: HTMLElement): void {
  if (element.firstElementChild !== null || element.textContent !== text) {
    element.textContent = text;
  }
}
