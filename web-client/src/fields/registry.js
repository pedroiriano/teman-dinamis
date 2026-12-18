import definitions from '../../../services/form-schema-service/internal/schema/registry.json';
import { hasText } from './text';

// Satu daftar tipe dan default dibaca Go maupun React; ID hanya dibuat saat
// membuat objek, tidak pernah diturunkan dari label atau posisi.
export const definition = (type) => definitions.find((item) => item.type === type);
export const fieldCategories = definitions.flatMap((item) => item.categories ?? [{
  id: item.type, label: item.category_label ?? item.label, order: item.category_order ?? 0,
}]).sort((a, b) => (a.order || Infinity) - (b.order || Infinity));

export function categoryOf(field) {
  if (field.type === 'datetime_picker' && ['time', 'duration'].includes(field.config?.mode)) return 'datetime_picker:time';
  return field.type;
}

export const newOption = (label) => ({ id: crypto.randomUUID(), label });
export function newField(kind = 'text_short') {
  const [type, mode] = kind.split(':');
  const def = definition(type);
  const config = structuredClone(def.defaults);
  if (type === 'datetime_picker' && mode) {
    config.mode = mode;
    if (mode === 'duration') delete config.timezone;
  }
  return {
    id: crypto.randomUUID(), type, label: def.label, required: false,
    config,
    ...(def.options ? { options: [newOption('Pilihan pertama'), newOption('Pilihan kedua')] } : {}),
    ...(def.matrix ? { rows: [newOption('Aspek layanan')], columns: [newOption('Baik'), newOption('Perlu perbaikan')] } : {}),
  };
}

export function isVisible(field, fields, answers, visited = new Set()) {
  if (!field.condition) return true;
  if (visited.has(field.id)) return false;
  visited.add(field.id);
  const condition = field.condition;
  const source = fields.find((item) => item.id === condition.field_id);
  if (!source || !isVisible(source, fields, answers, visited)) return false;
  const value = answers[source.id];
  if (value === undefined || value === '' || value === null) return false;
  switch (condition.operator) {
    case 'equals': return value === condition.value;
    case 'not_equals': return value !== condition.value;
    case 'contains': return Array.isArray(value) && value.includes(condition.value);
    case 'not_empty': return typeof value === 'object' ? Object.keys(value).length > 0 : hasText(value);
    default: return false;
  }
}
