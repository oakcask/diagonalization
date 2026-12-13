import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { termify } from '../src/glossary';

export const markup = (node: ReactNode) =>
  renderToStaticMarkup(createElement(Fragment, null, termify(node)));
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'" };
const decodeAttribute = (html: string) =>
  html.replace(/&(amp|lt|gt|quot|#x27);/g, (_, e) => ENTITIES[e]);

export const text = (node: ReactNode) =>
  markup(node)
    .replace(/<math data-text="([^"]*)">.*?<\/math>/g, (_, plain: string) => decodeAttribute(plain))
    .replace(/<span class="term"[^>]*>(.*?)<\/span>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');
