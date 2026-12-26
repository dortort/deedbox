import type { VNode } from 'preact';
import { t } from './strings.ts';

/** The horizontal lockup of brand/logo.svg, drawn in the colour of the text around it. */
export function Logo(p: { class?: string | undefined }): VNode {
  return (
    <svg class={p.class} viewBox="0 0 413 120" role="img" aria-label={t('logo')}>
      <g transform="translate(10,15)">
        <path fill="#D9A036" d="M26,0 H44 L55,11 V66 H26 Z" />
        <path fill="#A87619" d="M44,0 V11 H55 Z" />
        <path
          fill="currentColor"
          d="M11,36 H49 a11,11 0 0 1 11,11 V79 a11,11 0 0 1 -11,11 H11 a11,11 0 0 1 -11,-11 V47 a11,11 0 0 1 11,-11 Z M13,47 a2,2 0 0 0 -2,2 V77 a2,2 0 0 0 2,2 H47 a2,2 0 0 0 2,-2 V49 a2,2 0 0 0 -2,-2 Z"
        />
      </g>
      <g fill="currentColor">
        <path d="M105,65 H123 V45 H127 L132,50 V105 H105 a11,11 0 0 1 -11,-11 V76 a11,11 0 0 1 11,-11 Z M105,74 a2,2 0 0 0 -2,2 V94 a2,2 0 0 0 2,2 H121 a2,2 0 0 0 2,-2 V76 a2,2 0 0 0 -2,-2 Z" />
        <path d="M152,65 H168 a11,11 0 0 1 11,11 V89 H150 V96 H175 V105 H152 a11,11 0 0 1 -11,-11 V76 a11,11 0 0 1 11,-11 Z M152,74 a2,2 0 0 0 -2,2 V80 a2,2 0 0 0 2,2 H168 a2,2 0 0 0 2,-2 V76 a2,2 0 0 0 -2,-2 Z" />
        <path d="M197,65 H213 a11,11 0 0 1 11,11 V89 H195 V96 H220 V105 H197 a11,11 0 0 1 -11,-11 V76 a11,11 0 0 1 11,-11 Z M197,74 a2,2 0 0 0 -2,2 V80 a2,2 0 0 0 2,2 H213 a2,2 0 0 0 2,-2 V76 a2,2 0 0 0 -2,-2 Z" />
        <path d="M242,65 H260 V45 H264 L269,50 V105 H242 a11,11 0 0 1 -11,-11 V76 a11,11 0 0 1 11,-11 Z M242,74 a2,2 0 0 0 -2,2 V94 a2,2 0 0 0 2,2 H258 a2,2 0 0 0 2,-2 V76 a2,2 0 0 0 -2,-2 Z" />
        <path d="M279,45 H283 L288,50 V65 H306 a11,11 0 0 1 11,11 V94 a11,11 0 0 1 -11,11 H279 Z M290,74 a2,2 0 0 0 -2,2 V94 a2,2 0 0 0 2,2 H306 a2,2 0 0 0 2,-2 V76 a2,2 0 0 0 -2,-2 Z" />
        <path d="M336,65 H352 a11,11 0 0 1 11,11 V94 a11,11 0 0 1 -11,11 H336 a11,11 0 0 1 -11,-11 V76 a11,11 0 0 1 11,-11 Z M336,74 a2,2 0 0 0 -2,2 V94 a2,2 0 0 0 2,2 H352 a2,2 0 0 0 2,-2 V76 a2,2 0 0 0 -2,-2 Z" />
        <path d="M367,65 H378 L403,105 H392 Z M392,65 H403 L378,105 H367 Z" />
      </g>
    </svg>
  );
}
