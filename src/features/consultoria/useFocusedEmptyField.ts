import { useState, type FocusEvent } from "react";

export function useFocusedEmptyField() {
  const [control, setControl] = useState<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null
  >(null);
  function follow(event: FocusEvent<HTMLElement>) {
    const element = event.target;
    setControl(
      (element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement ||
        element instanceof HTMLSelectElement) &&
        !element.disabled &&
        !("readOnly" in element && element.readOnly) &&
        !element.value.trim() &&
        (element instanceof HTMLSelectElement ||
          !["file", "checkbox", "radio"].includes(element.type))
        ? element
        : null,
    );
  }
  return {
    name: control?.isConnected && !control.value.trim() ? control.name : undefined,
    follow,
    dismiss: () => setControl(null),
  };
}
