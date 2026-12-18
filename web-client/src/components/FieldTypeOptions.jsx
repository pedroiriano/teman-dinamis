import React from 'react';
import { fieldCategories } from '../fields/registry';

export function FieldTypeOptions() {
  return <>
    {fieldCategories.filter((item) => item.order >= 1 && item.order <= 13).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    <optgroup label="Blok lapangan & lanjutan">
      {fieldCategories.filter((item) => item.order >= 14).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </optgroup>
    <optgroup label="Keuangan & nominal">
      {fieldCategories.filter((item) => !item.order).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </optgroup>
  </>;
}
