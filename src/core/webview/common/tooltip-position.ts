/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

export const TOOLTIP_VIEWPORT_MARGIN = 8;
export const TOOLTIP_ANCHOR_GAP = 6;

export function tooltipTop(anchorTop: number, anchorBottom: number, height: number, viewportHeight: number): number {
    const above = anchorTop - height - TOOLTIP_ANCHOR_GAP;
    if (above >= TOOLTIP_VIEWPORT_MARGIN) {
        return above;
    }
    const below = anchorBottom + TOOLTIP_ANCHOR_GAP;
    const maxTop = viewportHeight - height - TOOLTIP_VIEWPORT_MARGIN;
    return Math.max(TOOLTIP_VIEWPORT_MARGIN, Math.min(below, maxTop));
}
