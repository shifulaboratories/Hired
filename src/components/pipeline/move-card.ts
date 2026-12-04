"use client";

import { createContext, useContext } from "react";
import type { Stage } from "@prisma/client";

/**
 * The board's own way to move a card: optimistically, the way a drag does.
 *
 * A card's "Move to" menu used to wait for the server and a full refresh before
 * the card changed column, while dragging the same card moved it at once. The
 * board provides this; the menu uses it when it is there, and falls back to
 * the plain action anywhere else (the list view, an application page).
 */
export const MoveCardContext = createContext<((id: string, stage: Stage) => void) | null>(null);

export const useMoveCard = () => useContext(MoveCardContext);
