import axeCore from 'axe-core';
import { render } from 'preact';
import type { ComponentChild } from 'preact';
import { afterEach, expect } from 'vitest';
import '../src/ui/tokens.css';

const roots = new Set<HTMLElement>();

afterEach(() => {
  for (const root of roots) {
    render(null, root);
    root.remove();
  }
  roots.clear();
  delete document.documentElement.dataset.theme;
});

/** Mounts into the page and returns the container. Everything is unmounted after the test. */
export function mount(node: ComponentChild, into?: HTMLElement): HTMLElement {
  const root = into ?? document.body.appendChild(document.createElement('main'));
  roots.add(root);
  render(node, root);
  return root;
}

/** Fails on any axe violation in either theme. */
export async function expectAccessible(root: Element = document.body): Promise<void> {
  for (const theme of ['light', 'dark']) {
    document.documentElement.dataset.theme = theme;
    // Colours halfway through a transition would fail the contrast check.
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getTiming().iterations !== Infinity) animation.finish();
    }
    const { violations } = await axeCore.run(root, {
      rules: { region: { enabled: false }, 'page-has-heading-one': { enabled: false } },
    });
    expect(
      violations.map((v) => `${theme}: ${v.id}: ${v.nodes.map((n) => n.html).join('\n')}`),
    ).toEqual([]);
  }
  delete document.documentElement.dataset.theme;
}
