/**
 * Copy text from a click, on any address this app is opened at.
 *
 * `navigator.clipboard` exists only on https and on localhost. A self-hosted
 * instance is often neither — http://192.168.1.20:3000 from the laptop next to
 * the Mac mini it runs on — and there the property is simply undefined, so
 * every copy button threw. The old selection trick still works everywhere, so
 * it is the fallback.
 *
 * Rejects when neither way worked, so a caller never says "Copied" falsely.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const previous = document.activeElement as HTMLElement | null;
  // Inside the open dialog when there is one: its focus trap would pull focus
  // straight back out of a field added to the body.
  const host = previous?.closest("[role=dialog]") ?? document.body;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  host.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  previous?.focus?.();
  if (!copied) throw new Error("This browser would not copy that. Select it and copy it by hand.");
}
