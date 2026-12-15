import type { FocusEvent, KeyboardEvent, PointerEvent } from "react";

// Chrome matches :focus-visible on a <select> focused by mouse. Mark pointer focus so the picker ring shows for keyboard focus only.
export const pointerFocus = {
  onPointerDown: (e: PointerEvent<HTMLSelectElement>) => { e.currentTarget.dataset.pointer = ""; },
  onKeyDown: (e: KeyboardEvent<HTMLSelectElement>) => { delete e.currentTarget.dataset.pointer; },
  onBlur: (e: FocusEvent<HTMLSelectElement>) => { delete e.currentTarget.dataset.pointer; },
};
