import React from 'react';

// Ikon UI kanonis: dekoratif secara bawaan, label tindakan tetap pada kontrol.
const paths = {
  home: 'm3 10 9-7 9 7v11h-7v-7h-4v7H3z', menu: 'M4 6h16M4 12h16M4 18h16',
  settings: 'M4 7h16M4 17h16M8 4v6M16 14v6', collapse: 'm14 6-6 6 6 6M3 3v18', expand: 'm10 6 6 6-6 6M21 3v18',
  leaf: 'M20 3C9 2 2 7 5 15c4 9 17 2 15-12M6 18 16 8', copy: 'M8 8h13v13H8zM3 16V3h13', link: 'm10 13 4-4M8 15l-2 2a4 4 0 0 1-6-6l5-5M16 9l2-2a4 4 0 0 1 6 6l-5 5',

  plus: 'M12 5v14M5 12h14', search: 'm21 21-5-5M19 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  more: 'M5 12h.1M12 12h.1M19 12h.1', external: 'M13 4h7v7M20 4l-9 9M10 5H5v14h14v-5',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  table: 'M3 4h18v16H3zM3 9h18M9 9v11M15 9v11',
  file: 'M14 2H5v20h14V7zM14 2v5h5M8 12h8M8 16h6',
  template: 'M3 3h18v18H3zM3 9h18M9 9v12',
  chart: 'M4 3v17h17M8 15v-4M13 15V7M18 15v-7',
  back: 'm12 5-7 7 7 7M5 12h15', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  undo: 'M3 10h11a6 6 0 0 1 0 12M3 10l5-5M3 10l5 5',
  redo: 'M21 10H10a6 6 0 0 0 0 12M21 10l-5-5M21 10l-5 5',
  theme: 'M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 1-4c-2-1-1-3 1-3h2a3 3 0 0 0 3-3c0-5-4-8-9-8M7 10h.01M10 7h.01M15 7h.01',
  help: 'M12 16h.01M9 8a3 3 0 1 1 5 2c-2 1-2 2-2 3M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  check: 'm5 12 4 4L19 6', send: 'm22 2-7 20-4-9-9-4zM22 2 11 13',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2M7 3v6h10V3M7 21v-8h10v8',
  text: 'M3 5h18M12 5v15M8 20h8', image: 'M3 3h18v18H3zM3 16l5-5 4 4 3-3 6 6M16 7h.01',
  video: 'M3 5h18v14H3zM10 9l5 3-5 3z', section: 'M3 3h18v6H3zM3 14h18v7H3z',
  import: 'M14 2H5v7M14 2v5h5v15H5v-5M2 13h10M8 9l4 4-4 4',
  calculator: 'M5 2h14v20H5zM8 5h8v4H8zM8 13h1M15 13h1M8 17h1M15 17h1',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  folder: 'M3 5h7l2 3h9v12H3z', star: 'm12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 3a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-4',
  filter: 'M4 7h16M4 17h16M8 4v6M16 14v6', arrow: 'M5 12h14m-5-5 5 5-5 5', arrowUp: 'M12 19V5m-6 6 6-6 6 6', close: 'm6 6 12 12M6 18 18 6',
  shield: 'M12 3 5 6v6c0 5 3.5 8 7 9 3.5-1 7-4 7-9V6l-7-3z',
  sitemap: 'M9 3h6v4H9zM12 7v5M5 12h14M5 12v4M12 12v4M19 12v4M3 16h4v4H3zM10 16h4v4h-4zM17 16h4v4h-4z',
  chevronDown: 'm6 9 6 6 6-6',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2',
  pen: 'M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  pin: 'M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10M12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8',
  qr: 'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM19 15h2v2h-2zM15 19h2v2h-2zM19 19h2v2h-2z',
  tag: 'M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8M7 7h.01',
  sliders: 'M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M11 16v4',
  toggle: 'M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7M16 12a2 2 0 1 0 0 .01',
  hash: 'M4 9h16M4 15h16M10 3 8 21M16 3l-2 18',
  radio: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  checkbox: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8 12l3 3 5-6',
};

export function Icon({ name, size = 20, className = '' }) {
  return <svg className={'ui-icon ' + className} width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={paths[name] || paths.file} />
  </svg>;
}
