/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { tooltipTop } from '../core/webview/common/tooltip-position';

describe('tooltipTop', () => {
    it('places the tooltip above the anchor when it fits', () => {
        expect(tooltipTop(300, 320, 100, 800)).toBe(194);
    });

    it('places the tooltip below the anchor when it does not fit above', () => {
        expect(tooltipTop(50, 70, 100, 800)).toBe(76);
    });

    it('keeps the tooltip inside the viewport when it fits neither above nor below', () => {
        expect(tooltipTop(500, 520, 600, 800)).toBe(192);
    });

    it('pins a viewport-height tooltip to the top margin', () => {
        expect(tooltipTop(400, 420, 784, 800)).toBe(8);
    });
});
