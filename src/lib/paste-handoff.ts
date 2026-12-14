/**
 * Hands a paste from the box on Today to the dialog that files it, across a
 * navigation. sessionStorage rather than the URL: a posting or a resume is
 * thousands of characters and private, and an address is neither the place
 * for that nor a place that holds it. Taken once, then gone.
 */
export type HandoffKind = "posting" | "resume";

const key = (kind: HandoffKind) => `hired:handoff:${kind}`;

export function stashPaste(kind: HandoffKind, value: Record<string, string>) {
  try {
    window.sessionStorage.setItem(key(kind), JSON.stringify(value));
  } catch {
    // Storage off: the dialog opens empty and the paste is still on their clipboard.
  }
}

export function takePaste(kind: HandoffKind): Record<string, string> | null {
  try {
    const raw = window.sessionStorage.getItem(key(kind));
    if (!raw) return null;
    window.sessionStorage.removeItem(key(kind));
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return null;
  }
}
