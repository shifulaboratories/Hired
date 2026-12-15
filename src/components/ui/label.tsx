"use client";

import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cn } from "@/lib/utils";

const CONTROL = "input:not([type=hidden]), textarea, select, button[role=combobox], [contenteditable=true]";

/**
 * A label that names its field even when nobody wrote `htmlFor`.
 *
 * Most forms here are `<div><Label>Target role</Label><Input …/></div>`: the
 * words sit right above the box, so a sighted person reads them as its name,
 * but nothing tells a screen reader, and clicking the words did nothing. Rather
 * than thread an id through seventy call sites, a label without `htmlFor` finds
 * the first field that follows it inside the same parent and names it with
 * `aria-labelledby`, and a click on the words focuses that field. A field that
 * already has a name (its own label, aria-label or aria-labelledby) is left
 * alone, so an explicit `htmlFor` or `aria-label` always wins.
 */
function Label({ className, htmlFor, id, onClick, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  const generated = React.useId();
  const labelId = id ?? generated;
  const ref = React.useRef<HTMLLabelElement>(null);

  const field = React.useCallback((): HTMLElement | null => {
    const label = ref.current;
    const parent = label?.parentElement;
    if (!label || !parent) return null;
    for (const candidate of parent.querySelectorAll<HTMLElement>(CONTROL)) {
      // Only a field after the label, so a label never names the box above it.
      if (label.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_FOLLOWING) return candidate;
    }
    return null;
  }, []);

  React.useEffect(() => {
    if (htmlFor) return;
    const control = field();
    if (!control) return;
    const named =
      control.hasAttribute("aria-label") ||
      (control.hasAttribute("aria-labelledby") && control.getAttribute("aria-labelledby") !== labelId) ||
      ((control as HTMLInputElement).labels?.length ?? 0) > 0;
    if (named) return;
    control.setAttribute("aria-labelledby", labelId);
    return () => {
      if (control.getAttribute("aria-labelledby") === labelId) control.removeAttribute("aria-labelledby");
    };
  });

  return (
    <LabelPrimitive.Root
      ref={ref}
      id={labelId}
      htmlFor={htmlFor}
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-[13px] leading-none font-medium select-none text-muted-foreground",
        "group-data-[disabled=true]:pointer-events-none peer-disabled:opacity-50",
        className,
      )}
      onClick={(event) => {
        onClick?.(event);
        if (!htmlFor && !event.defaultPrevented) field()?.focus();
      }}
      {...props}
    />
  );
}

export { Label };
