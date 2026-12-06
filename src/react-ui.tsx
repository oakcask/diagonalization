import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { termify } from './glossary';

export class Mounts {
  private roots = new Map<HTMLElement, Root>();

  render(host: HTMLElement, content: ReactNode, { terms = true } = {}) {
    let root = this.roots.get(host);
    if (!root) {
      root = createRoot(host);
      this.roots.set(host, root);
    }
    flushSync(() => root.render(terms ? termify(content) : content));
  }

  dispose() {
    for (const root of [...this.roots.values()].reverse()) root.unmount();
    this.roots.clear();
  }
}
