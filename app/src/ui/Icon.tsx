import type { VNode } from 'preact';
import styles from './Icon.module.css';

const paths = {
  activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  add: <path d="M12 5v14M5 12h14" />,
  archive: <path d="M3 4h18v5H3zM5 9v11h14V9M10 13h4" />,
  ask: <path d="M4 5h16v11h-8l-5 4v-4H4zM8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" />,
  business: <path d="M4 21V9l5 3V9l5 3V4h6v17zM8 17h.01M12 17h.01M16 17h.01M16 12h.01M16 8h.01" />,
  calendar: <path d="M4 6h16v15H4zM4 11h16M8 3v5M16 3v5" />,
  camera: (
    <>
      <path d="M4 8h4l2-3h4l2 3h4v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  contacts: (
    <>
      <path d="M6 3h14v18H6zM3 8h3M3 12h3M3 16h3M9.5 17c.5-2 1.7-3 3.5-3s3 1 3.5 3" />
      <circle cx="13" cy="10" r="2.25" />
    </>
  ),
  copy: <path d="M9 9h11v11H9zM5 15H4V4h11v1" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  download: <path d="M12 4v11M7 11l5 5 5-5M4 20h16" />,
  drag: <path stroke-width="2.5" d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />,
  edit: <path d="m4 20 1-5L16 4l4 4L9 19zM13.5 6.5l4 4" />,
  employment: <path d="M3 8h18v12H3zM9 8V4h6v4M3 13h18" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />,
  family: (
    <>
      <circle cx="8" cy="7" r="3" />
      <circle cx="17" cy="9.5" r="2.25" />
      <path d="M2.5 20c0-4 2-6.5 5.5-6.5s5.5 2.5 5.5 6.5M15.5 14.7c3.5-.8 6 1.3 6 5.3" />
    </>
  ),
  file: <path d="M6 3h8l5 5v13H6zM14 3v5h5" />,
  finance: <path d="M3 9.5 12 4l9 5.5zM5 9.5V18M10 9.5V18M14 9.5V18M19 9.5V18M3 20.5h18" />,
  folder: <path d="M3 5h6l2 3h10v12H3z" />,
  hide: (
    <path d="M4 4l16 16M9.5 5.7A9.5 9.5 0 0 1 12 5.5c5 0 8.5 4 9.5 6.5-.4 1-1.2 2.2-2.3 3.3M6.3 7.5C4.4 8.8 3 10.7 2.5 12c1 2.5 4.5 6.5 9.5 6.5 1.5 0 2.9-.4 4.1-1M10 10a2.9 2.9 0 0 0 4 4" />
  ),
  home: <path d="M4 11 12 4l8 7v9h-5.5v-5.5h-5V20H4z" />,
  inbox: <path d="M3 13 6 5h12l3 8v6H3zM3 13h5.5l1.5 2.5h4l1.5-2.5H21" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.5h.01" />
    </>
  ),
  insurance: <path d="M12 3 4.5 6v5.5c0 4.5 3 8 7.5 9.5 4.5-1.5 7.5-5 7.5-9.5V6z" />,
  legal: <path d="M12 4v16M8 20h8M5 7h14M5 7l-2.5 7h5zM19 7l-2.5 7h5z" />,
  link: (
    <path d="M10 14a4 4 0 0 0 6 .3l3-3a4.2 4.2 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.3l-3 3a4.2 4.2 0 0 0 6 6l1-1" />
  ),
  lock: <path d="M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3M12 15v2" />,
  more: <path stroke-width="3" d="M5 12h.01M12 12h.01M19 12h.01" />,
  passwords: (
    <>
      <circle cx="8" cy="15.5" r="4.5" />
      <path d="M11.3 12.3 20 3.5M16 7.5l3 3" />
    </>
  ),
  people: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21c0-4.5 3-7 7.5-7s7.5 2.5 7.5 7" />
    </>
  ),
  property: <path d="M3 21h18M5 21V9l7-5 7 5v12M10 21v-6h4v6" />,
  readiness: <path d="M4 18a9 9 0 1 1 16 0M12 15l4-5M12 15h.01" />,
  refresh: (
    <path d="M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5" />
  ),
  reminder: <path d="M6 17v-6a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10 21h4" />,
  resources: (
    <path d="M12 6c-2-1.5-5-2-8.5-2v14.5c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2V4C17 4 14 4.5 12 6zM12 6v14.5" />
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
      <circle cx="16" cy="7" r="2.75" />
      <circle cx="8" cy="17" r="2.75" />
    </>
  ),
  show: (
    <>
      <path d="M2.5 12C3.5 9.5 7 5.5 12 5.5s8.5 4 9.5 6.5c-1 2.5-4.5 6.5-9.5 6.5S3.5 14.5 2.5 12z" />
      <circle cx="12" cy="12" r="2.75" />
    </>
  ),
  'sign-out': <path d="M10 4H4v16h6M15 8l4 4-4 4M9 12h10" />,
  summary: <path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3" />,
  switch: <path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" />,
  taxes: (
    <path d="M5 3v18l2.5-1.5L10 21l2-1.5 2 1.5 2.5-1.5L19 21V3zM9 14l6-6M9.2 8.5h.01M14.8 13.5h.01" />
  ),
  trash: <path d="M4 6h16M9 6V3.5h6V6M6 6l1 15h10l1-15M10 10.5v6M14 10.5v6" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  upload: <path d="M12 16V5M7 9l5-5 5 5M4 20h16" />,
  warning: <path d="M12 4 2.5 20h19zM12 10v4.5M12 17.3h.01" />,
} as const;

export type IconName = keyof typeof paths;

/** For names that come from the registry as plain strings. */
export function iconName(name: string): IconName {
  return Object.hasOwn(paths, name) ? (name as IconName) : 'folder';
}

/** Always decorative: the control or text beside it carries the name. */
export function Icon(p: { name: IconName }): VNode {
  return (
    <svg class={styles.icon} viewBox="0 0 24 24" aria-hidden="true" data-icon={p.name}>
      {paths[p.name]}
    </svg>
  );
}
