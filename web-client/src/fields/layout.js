import { isVisible } from './registry';

export const id = () => crypto.randomUUID();
export const itemField = (field) => ({ id: field.id, kind: 'field' });
export const newSection = (index) => ({ id: id(), title: 'Bagian ' + index, items: [] });
export const isNumericField = (field) => ['number_currency', 'rating_scale', 'linear_scale'].includes(field.type) ||
  (field.type === 'datetime_picker' && field.config?.mode === 'duration');
export const isChoiceField = (field) => ['radio_group', 'checkbox_group', 'select_combo'].includes(field.type);
export const operations = { ADD: 'Tambah (+)', SUBTRACT: 'Kurang (−)', MULTIPLY: 'Kali (×)', DIVIDE: 'Bagi (÷)' };
export const comparisons = { LTE: 'Maksimal (≤)', GTE: 'Minimal (≥)', EQ: 'Sama dengan (=)' };

export function baseLayout(fields) {
  return { sections: [{ ...newSection(1), items: fields.map(itemField) }] };
}

export function editSection(layout, sectionID, change) {
  return { ...layout, sections: layout.sections.map((section) => section.id === sectionID ? change(section) : section) };
}

export function withLayout(document, layout) {
  // Pertahankan projection fields/field pada API lama dalam urutan penyusun.
  const fields = new Map(document.fields.map((field) => [field.id, field]));
  return { ...document, metadata: { ...document.metadata, layout },
    fields: layout.sections.flatMap((section) => section.items.filter((item) => item.kind === 'field').map((item) => fields.get(item.id))) };
}

export function mentions(layout, fieldID) {
  return layout?.sections.some((section) => section.routes?.some((route) => route.field_id === fieldID) ||
    section.checks?.some(({ left, right }) => left === fieldID || right === fieldID) ||
    section.items.some(({ math }) => math && [math.left, math.right].includes(fieldID)));
}

export function copyQuestion(field, ids) {
  const copy = { ...field, id: ids.get(field.id), config: { ...field.config, option_source: undefined } };
  for (const name of ['options', 'rows', 'columns']) {
    if (field[name]) copy[name] = field[name].map((option) => ({ ...option, id: ids.get(option.id), score: undefined }));
  }
  if (field.condition) {
    copy.condition = { ...field.condition, field_id: ids.get(field.condition.field_id) ?? field.condition.field_id };
  }
  return copy;
}

export function copyItems(section, documents, wholeSection) {
  const fields = documents.filter((field) => section.items.some((item) => item.kind === 'field' && item.id === field.id));
  const ids = new Map(section.items.map((item) => [item.id, id()]));
  for (const field of fields) {
    for (const name of ['options', 'rows', 'columns']) {
      for (const option of field[name] || []) ids.set(option.id, id());
    }
  }
  const items = section.items.map((item) => ({
    ...item, id: ids.get(item.id),
    ...(item.math && { math: { ...item.math, left: ids.get(item.math.left) ?? item.math.left,
      right: ids.get(item.math.right) ?? item.math.right } }),
  }));
  const copies = fields.map((field) => {
    const copy = copyQuestion(field, ids);
    const source = fields.find((candidate) => candidate.id === field.condition?.field_id);
    if (source && isChoiceField(source) && ids.has(copy.condition.value)) copy.condition.value = ids.get(copy.condition.value);
    return copy;
  });
  const routes = wholeSection ? section.routes?.map((route) => ({
    ...route, field_id: ids.get(route.field_id), option_id: ids.get(route.option_id),
  })) : undefined;
  const checks = wholeSection ? section.checks?.map((check) => ({ ...check, left: ids.get(check.left),
    right: ids.get(check.right) ?? check.right })) : undefined;
  return { ids, fields: copies, section: { ...section, id: id(), items, routes, checks } };
}

export function layoutVisibility(section, fields, previous, answers) {
  const ids = new Set(section.items.filter((item) => item.kind === 'field').map((item) => item.id));
  const scoped = { ...previous };
  for (const key of ids) if (Object.hasOwn(answers, key)) scoped[key] = answers[key];
  const visible = fields.filter((field) => ids.has(field.id) && isVisible(field, fields, scoped));
  return { visible, accepted: Object.fromEntries(visible.filter((field) => Object.hasOwn(scoped, field.id)).map((field) => [field.id, scoped[field.id]])) };
}

export function nextSection(layout, index, answers) {
  const section = layout.sections[index];
  const target = section.routes?.find((route) => answers[route.field_id] === route.option_id)?.target ?? section.next;
  if (target === 'END') return -1;
  if (target) return layout.sections.findIndex((item, position) => item.id === target && position > index);
  return index + 1 < layout.sections.length ? index + 1 : -1;
}

export function calculate(rule, answers) {
  const limit = 1e9;
  const round = (v) => (Number.isFinite(v) && Math.abs(v) <= limit ? Math.sign(v) * Math.round(Math.abs(v) * 1e6) / 1e6 : null);
  if (Array.isArray(rule.operands) && rule.operands.length >= 2) {
    const vals = [];
    for (const id of rule.operands) {
      const v = answers[id];
      if (!Number.isFinite(v) || Math.abs(v) > limit) return null;
      vals.push(v);
    }
    if (rule.operator === 'SUM') return round(vals.reduce((a, b) => a + b, 0));
    if (rule.operator === 'AVG') return round(vals.reduce((a, b) => a + b, 0) / vals.length);
    if (rule.operator === 'MIN') return round(Math.min(...vals));
    if (rule.operator === 'MAX') return round(Math.max(...vals));
    return null;
  }
  const left = answers[rule.left], right = answers[rule.right];
  if (!Number.isFinite(left) || !Number.isFinite(right) || Math.abs(left) > limit || Math.abs(right) > limit) return null;
  const ops = {
    ADD: () => left + right,
    SUBTRACT: () => left - right,
    MULTIPLY: () => left * right,
    DIVIDE: () => (right === 0 ? NaN : left / right),
    MIN: () => Math.min(left, right),
    MAX: () => Math.max(left, right),
    AVG: () => (left + right) / 2,
    PERCENT: () => (right === 0 ? NaN : (left / right) * 100),
    DIFF_ABS: () => Math.abs(left - right),
  };
  return round(ops[rule.operator]?.());
}

export function passesComparison(rule, answers) {
  const left = answers[rule.left], right = answers[rule.right];
  if (!Number.isFinite(left) || !Number.isFinite(right)) return true;
  if (rule.operator === 'LTE') return left <= right;
  if (rule.operator === 'GTE') return left >= right;
  return rule.operator === 'EQ' && left === right;
}

export function shuffle(items) {
  const result = items.slice();
  for (let position = result.length - 1; position > 0; position--) {
    const index = Math.floor(Math.random() * (position + 1));
    [result[position], result[index]] = [result[index], result[position]];
  }
  return result;
}

const mediaBase = '^https://upload\\.wikimedia\\.org/wikipedia/(commons|[a-z-]{2,16})/';
const image = new RegExp(mediaBase + '(thumb/)?[a-zA-Z0-9_./%(),-]+\\.(png|jpe?g|webp|gif)$');
const video = new RegExp(mediaBase + '(transcoded/)?[a-zA-Z0-9_./%(),-]+\\.(webm|ogv|mp4)$');
export function validMedia(media, motion = false) {
  if (media?.asset_id) return !motion && !media.url && Boolean(media.alt?.trim()) &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(media.asset_id);
  return media?.alt?.trim() && media.url?.length <= 600 && !/\.\.|%2e|%2f|%5c|%25/i.test(media.url) &&
    (motion ? video : image).test(media.url);
}
