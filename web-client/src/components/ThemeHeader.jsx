import React from 'react';
import { useEditorMediaURL } from './LayoutMedia';
import { validMedia } from '../fields/layout';

export const headerArts = { BOTANICAL: 'Botani', CITY: 'Kota ramah', WAVES: 'Gelombang pastel' };
export function ThemeHeader({ theme }) {
  const asset = useEditorMediaURL(theme?.header_asset_id);
  const external = validMedia({ url: theme?.header_image, alt: 'Header' }) ? theme.header_image : '';
  const source = asset || external || (Object.hasOwn(headerArts, theme?.header_art || '') ? '/brand/header-' + theme.header_art.toLowerCase() + '.svg' : '');
  return source ? <img className="form-header-art" src={source} alt="" width="1200" height="300" /> : null;
}
