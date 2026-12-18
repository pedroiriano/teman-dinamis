export const defaultTheme = { palette: 'LAVENDER', font: 'SANS', header: 'PLAIN' };

export const themeOptions = {
  palette: { LAVENDER: 'Lavender', MINT: 'Mint', PEACH: 'Persik' },
  font: { SANS: 'Sans-serif', SERIF: 'Serif', ROUNDED: 'Rounded', MONO: 'Monospace' },
  header: { PLAIN: 'Polos', BANNER: 'Pita warna' },
};

export function themeAttributes(theme = defaultTheme) {
  theme = theme || defaultTheme;
  const valid = (value) => /^#[0-9a-f]{6}$/i.test(value || '');
  const palette = { LAVENDER: '#755696', MINT: '#2f6552', PEACH: '#874b38' };
  const accent = valid(theme.accent) ? theme.accent : palette[theme.palette] || palette.LAVENDER;
  const luminance = (color) => {
    const values = color.slice(1).match(/../g).map((hex) => parseInt(hex, 16) / 255).map((n) => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4);
    return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
  };
  const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + .05) / (Math.min(luminance(a), luminance(b)) + .05);
  const tint = valid(theme.background) ? theme.background : { MINT: '#e5f4e9', PEACH: '#fdf0e6' }[theme.palette] || '#f1eaf9';
  const style = {
    '--form-accent-text': contrast(accent, '#ffffff') >= 4.5 ? accent : '#2d3142',
    // Pemilihan latar bebas tidak boleh membuat judul pita kehilangan kontras.
    '--form-banner-text': contrast(accent, tint) >= 4.5 ? accent : contrast('#2d3142', tint) >= 4.5 ? '#2d3142' : '#ffffff',
  };
  if (valid(theme.accent)) { style['--form-accent'] = accent; style['--form-edge'] = accent + '55'; }
  if (valid(theme.background)) { style['--form-tint'] = theme.background; style['--form-canvas'] = theme.background; }
  return { style,
    'data-palette': Object.hasOwn(themeOptions.palette, theme.palette) ? theme.palette : defaultTheme.palette,
    'data-form-font': Object.hasOwn(themeOptions.font, theme.font) ? theme.font : defaultTheme.font,
    'data-form-header': Object.hasOwn(themeOptions.header, theme.header) ? theme.header : defaultTheme.header,
  };
}
