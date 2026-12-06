import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { termify } from '../src/glossary';

export const markup = (node: ReactNode) =>
  renderToStaticMarkup(createElement(Fragment, null, termify(node)));
export const text = (node: ReactNode) =>
  markup(node)
    .replace(/<span class="term"[^>]*>(.*?)<\/span>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');
