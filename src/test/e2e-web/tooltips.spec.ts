/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */
import * as path from 'node:path';
import type { Locator } from '@playwright/test';
import { ARTIFACT_DIR, expect, test, waitForScmReady } from './standalone-fixture';

test('source control and commit details use shared tooltips instead of browser titles', async ({
    page,
    server,
    testRepo,
}) => {
    testRepo.writeFile('docs/changed.ts', 'before\n');
    testRepo.describe('Parent commit');
    testRepo.new();
    testRepo.writeFile('docs/changed.ts', 'after\n');
    testRepo.describe('Working commit');
    const rootChange = testRepo.getChangeId('root()');
    await page.goto(server.serverUrl);
    await waitForScmReady(page);
    await page.evaluate(async () => {
        await window.__JJ_VIEW_ENV__?.config.update?.('appearance.theme', 'pierre-dark-cobalt');
    });

    const tooltip = page.getByRole('tooltip');
    async function checkTooltip(control: Locator, text: string | RegExp): Promise<void> {
        await expect(control).not.toHaveAttribute('title');
        await control.hover();
        await expect(tooltip).toHaveText(text);
        await expect(tooltip).toHaveClass(/tooltip/);
    }

    const scm = page.getByTestId('scm-pane');
    const settings = scm.getByTestId('scm-settings-button');
    await settings.hover();
    await page.waitForTimeout(350);
    await expect(tooltip).toHaveCount(0);
    await expect(tooltip).toHaveText('Settings (Ctrl+,)');

    const titleActions = scm.getByRole('toolbar', { name: 'Source Control Actions' }).getByRole('button');
    for (const button of await titleActions.all()) {
        const label = await button.getAttribute('aria-label');
        if (!label) {
            throw new Error('Expected an accessible Source Control action label');
        }
        await checkTooltip(
            button,
            label === 'Settings' ? 'Settings (Ctrl+,)' : label === 'New' ? 'add new change' : label,
        );
    }

    const group = page.getByTestId('scm-group-working-copy');
    await expect(scm.getByTestId('scm-group-action-jj-view.edit')).toHaveCount(0);
    const parentGroup = scm.locator('.scm-resource-group').filter({ hasText: 'Parent commit' });
    await parentGroup.locator('.group-header').click({ button: 'right' });
    await expect(page.getByTestId('menu-item-jj-view.edit')).toBeVisible();
    await page.keyboard.press('Escape');
    await group.locator('.group-header').hover();
    for (const button of await group.getByRole('toolbar', { name: 'Group Actions' }).getByRole('button').all()) {
        const label = await button.getAttribute('aria-label');
        if (!label) {
            throw new Error('Expected an accessible commit action label');
        }
        await checkTooltip(button, label);
    }

    const file = group.getByTestId('scm-resource-item');
    await file.hover();
    for (const button of await file.getByRole('toolbar', { name: 'File Actions' }).getByRole('button').all()) {
        const label = await button.getAttribute('aria-label');
        if (!label) {
            throw new Error('Expected an accessible file action label');
        }
        await checkTooltip(button, label);
    }
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'source-control-tooltip.png') });
    await checkTooltip(file.locator('.stat-added'), 'Lines added: 1');
    await checkTooltip(file.getByRole('img', { name: 'Modified' }), 'Modified');
    await checkTooltip(scm.getByTestId('agent-draft-button'), 'Draft description with AI agent');
    await expect(scm.locator('[title]:not([title=""])')).toHaveCount(0);

    const collapse = scm.getByTestId('scm-collapse-toggle');
    await checkTooltip(collapse, 'Collapse Source Control');
    await collapse.click();
    await checkTooltip(collapse, 'Expand Source Control');
    await collapse.click();

    await page.locator('.commit-row.working-copy .commit-id').click();
    const details = page.getByTestId('commit-details-view');
    const copyChange = details.getByRole('button', { name: 'Copy Change ID', exact: true });
    await checkTooltip(copyChange, 'Copy Change ID');
    await checkTooltip(details.getByRole('button', { name: 'Copy Commit ID', exact: true }), 'Copy Commit ID');
    await checkTooltip(details.getByRole('link', { name: 'Configure width rulers' }), 'Configure width rulers');
    await checkTooltip(details.locator('.ruler-indicator'), 'Configured rulers for title / body width');
    await checkTooltip(
        details.getByRole('button', { name: 'Format Body' }),
        'No body to format. The first line is the commit title.',
    );
    await checkTooltip(details.getByRole('button', { name: 'Saved', exact: true }), /^\s*Save Changes \(/);
    await checkTooltip(details.getByRole('button', { name: 'Multi-file Diff' }), 'Open diffs for all changed files');
    await checkTooltip(details.locator('.file-path-container'), 'docs/changed.ts');
    await checkTooltip(details.getByRole('img', { name: 'Modified' }), 'modified');
    await checkTooltip(details.locator('.email').first(), '<test@example.com>');
    await checkTooltip(details.locator('.time').first(), /\d{4}/);
    await expect(details.locator('[title]:not([title=""])')).toHaveCount(0);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'commit-details-tooltip.png') });

    await page.mouse.move(1100, 400);
    await copyChange.focus();
    await expect(tooltip).toHaveText('Copy Change ID');
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    const close = details.getByTestId('commit-details-close');
    await checkTooltip(close, 'Close');
    await close.click();
    await expect(page.locator('[role="tooltip"]').filter({ hasText: 'Copy Change ID' })).toHaveCount(0);

    await page.locator(`.commit-row[data-change-id="${rootChange}"] .commit-id`).click();
    await checkTooltip(details.locator('.badge-immutable'), 'This commit cannot be modified');
    await checkTooltip(details.locator('.badge-empty'), 'This commit has no file changes');
});

test('tooltips stay immediate between buttons and reset after an idle interval', async ({ page, server, testRepo }) => {
    testRepo.writeFile('feature.txt', 'feature\n');
    testRepo.describe('Feature commit');
    testRepo.new();
    await page.goto(server.serverUrl);
    await waitForScmReady(page);

    const row = page.locator('.commit-row', { hasText: 'Feature commit' });
    const first = row.getByRole('button', { name: 'New Child', exact: true });
    const second = row.getByRole('button', { name: 'Generate description with AI', exact: true });
    const tooltip = page.getByRole('tooltip');
    await row.hover();
    await first.hover();
    await page.waitForTimeout(350);
    await expect(tooltip).toHaveCount(0);
    await expect(tooltip).toHaveText('add new change');

    await second.hover();
    await expect(tooltip).toHaveText('Generate a description for this commit without switching the working copy.', {
        timeout: 300,
    });
    await page.mouse.move(900, 100);
    await expect(tooltip).toHaveCount(0);
    await page.waitForTimeout(1100);
    await row.hover();
    await first.hover();
    await page.waitForTimeout(350);
    await expect(tooltip).toHaveCount(0);
    await expect(tooltip).toHaveText('add new change');
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
});

test('tall graph dot tooltips stay inside the viewport', async ({ page, server, testRepo }) => {
    testRepo.writeFile('feature.txt', 'feature\n');
    const body = Array.from({ length: 30 }, (_, index) => `Line ${index + 1} of a long description`).join('\n');
    testRepo.describe(`Tall commit\n\n${body}`);
    const tallCommit = testRepo.getCommitId('@');
    testRepo.new();
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto(server.serverUrl);
    await waitForScmReady(page);

    const dot = await page.locator(`.graph-svg [data-commit-id="${tallCommit}"]`).boundingBox();
    if (!dot) {
        throw new Error('Expected a visible graph dot');
    }
    await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toContainText('Line 30 of a long description');
    const bounds = await tooltip.boundingBox();
    if (!bounds) {
        throw new Error('Expected a visible tooltip');
    }
    expect(bounds.height).toBeGreaterThan(dot.y - 14);
    expect(bounds.height).toBeGreaterThan(600 - dot.y - dot.height - 14);
    expect(bounds.y).toBeGreaterThanOrEqual(8);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(600 - 8);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'graph-tooltip-tall.png') });
});

test('graph dot tooltips use readable theme colors and label empty and immutable commits', async ({
    page,
    server,
    testRepo,
}) => {
    testRepo.writeFile('feature.txt', 'feature\n');
    testRepo.describe('Feature commit');
    testRepo.bookmark('feature', '@');
    const featureCommit = testRepo.getCommitId('@');
    testRepo.new();
    const emptyCommit = testRepo.getCommitId('@');
    const rootCommit = testRepo.getCommitId('root()');
    const rootChange = testRepo.getChangeId('root()');
    await page.goto(server.serverUrl);
    await waitForScmReady(page);

    await page.locator(`.commit-row[data-change-id="${rootChange}"] .commit-id`).click();
    const detailsBadge = page.getByTestId('commit-details-view').locator('.badge-immutable');
    const detailsEmptyBadge = page.getByTestId('commit-details-view').locator('.badge-empty');
    await expect(detailsBadge).toBeVisible();
    const tooltip = page.getByRole('tooltip');
    async function hoverDot(commitId: string): Promise<void> {
        const box = await page.locator(`.graph-svg [data-commit-id="${commitId}"]`).boundingBox();
        if (!box) {
            throw new Error('Expected a visible graph dot');
        }
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    }

    let darkBackground = '';
    for (const theme of ['pierre-dark-cobalt', 'pierre-light']) {
        await page.mouse.move(900, 100);
        await page.evaluate(async (value) => {
            await window.__JJ_VIEW_ENV__?.config.update?.('appearance.theme', value);
        }, theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await hoverDot(emptyCommit);
        await expect(tooltip).toContainText('Empty commit');
        await expect(tooltip.locator('.tooltip-heading')).toHaveText('You are here');
        await expect(tooltip).toHaveText(/^You are here\s+.*Empty commit/s);
        await expect(tooltip.locator('.tooltip-heading')).toHaveClass(/badge/);
        await expect(tooltip).not.toContainText('Immutable');
        await expect(tooltip).not.toContainText('(no description)');
        await expect(tooltip).toHaveCSS('font-size', '14px');
        const badge = tooltip.locator('.tooltip-heading');
        const bookmark = page.locator('.bookmark-wrapper .bookmark-pill', { hasText: 'feature' });
        for (const property of [
            'font-size',
            'font-weight',
            'height',
            'padding-left',
            'padding-right',
            'border-radius',
        ]) {
            const value = await bookmark.evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property);
            await expect(badge).toHaveCSS(property, value);
        }
        const background = await tooltip.evaluate((el) => getComputedStyle(el).backgroundColor);
        const border = await tooltip.evaluate((el) => getComputedStyle(el).borderTopColor);
        if (theme === 'pierre-dark-cobalt') {
            await expect(badge).toHaveCSS('background-color', 'rgb(35, 134, 54)');
            await expect(badge).toHaveCSS('border-top-color', 'rgb(35, 134, 54)');
            await expect(badge).toHaveCSS('color', 'rgb(255, 255, 255)');
            await expect(tooltip).not.toHaveCSS('border-top-color', 'rgb(7, 196, 128)');
            darkBackground = background;
        } else {
            expect(background).not.toBe(darkBackground);
            await expect(badge).not.toHaveCSS('background-color', 'rgb(35, 134, 54)');
        }
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `graph-tooltip-${theme}.png`) });
        await hoverDot(rootCommit);
        await expect(tooltip).toContainText('Empty commit');
        const immutableBadge = tooltip.locator('.badge-immutable');
        await expect(immutableBadge).toHaveText('Immutable');
        await expect(immutableBadge).toHaveCSS('font-weight', '400');
        await expect(immutableBadge).toHaveCSS('text-transform', 'uppercase');
        await expect(detailsEmptyBadge).toHaveCSS('font-weight', '400');
        await expect(detailsEmptyBadge).toHaveCSS('text-transform', 'none');
        if (theme === 'pierre-dark-cobalt') {
            await expect(immutableBadge).toHaveCSS('background-color', 'rgb(165, 216, 255)');
            await expect(immutableBadge).toHaveCSS('border-top-color', 'rgb(165, 216, 255)');
            await expect(immutableBadge).toHaveCSS('color', 'rgb(0, 0, 0)');
            await expect(detailsEmptyBadge).toHaveCSS('background-color', 'rgb(31, 31, 31)');
            await expect(detailsEmptyBadge).toHaveCSS('border-top-color', 'rgb(31, 31, 31)');
            await expect(detailsEmptyBadge).toHaveCSS('color', 'rgb(163, 163, 163)');
        }
        await expect(tooltip).toHaveText(/^\s*Immutable\s+.*Empty commit/s);
        for (const property of [
            'background-color',
            'color',
            'border-top-color',
            'border-top-width',
            'border-radius',
            'font-size',
            'font-weight',
            'text-transform',
            'height',
            'padding-left',
            'padding-right',
        ]) {
            const value = await detailsBadge.evaluate(
                (el, name) => getComputedStyle(el).getPropertyValue(name),
                property,
            );
            await expect(immutableBadge).toHaveCSS(property, value);
        }
        await expect(tooltip.locator('.tooltip-heading')).toHaveCount(0);
        await expect(tooltip).toHaveCSS('background-color', background);
        await expect(tooltip).toHaveCSS('border-top-color', border);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `graph-tooltip-immutable-${theme}.png`) });
        await hoverDot(featureCommit);
        await expect(tooltip).toContainText('Feature commit');
        await expect(tooltip.locator('.tooltip-heading')).toHaveCount(0);
        await expect(tooltip).toHaveCSS('background-color', background);
        await expect(tooltip).toHaveCSS('border-top-color', border);
        await expect(tooltip).not.toContainText('Empty commit');
        await expect(tooltip).not.toContainText('Immutable');
    }
});
