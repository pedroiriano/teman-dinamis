export const modeOf = (metadata) => metadata?.mode || (metadata?.purpose === 'SURVEY' ? 'SURVEY' : 'FORM');
export const autoType = (field) => ['text_short', 'radio_group', 'checkbox_group', 'select_combo',
  'number_currency', 'rating_scale', 'linear_scale', 'toggle'].includes(field.type) ||
  (field.type === 'datetime_picker' && field.config?.mode === 'duration');
export const multipleKey = (field) => field.type === 'checkbox_group' ||
  (field.type === 'select_combo' && field.config?.multiple);
export function questionSettings(field, strategy) {
  const effective = strategy || (autoType(field) ? 'AUTO' : 'MANUAL');
  return {
    field_id: field.id,
    strategy: effective,
    points: 1,
    feedback: {},
    ...(effective === 'AUTO' && field.type === 'text_short' ? { text_answers: [''], text_match: 'EXACT' } : {}),
    ...(effective === 'AUTO' && field.type === 'toggle' ? { answer: true } : {}),
  };
}

export function participantDraft(draft) {
  // Allowlist ini juga dipakai pratinjau versi dan riwayat.
  // Skor opsi warisan dihapus sebelum dokumen masuk renderer peserta.
  return { title: draft.title, fields: (draft.fields || [draft.field]).map((field) => {
    const next = { ...field, config: { ...field.config, option_source: undefined } };
    for (const name of ['options', 'rows', 'columns']) if (field[name]) {
      next[name] = field[name].map(({ score, ...option }) => option);
    }
    return next;
  }), metadata: { description: draft.metadata?.description, theme: draft.metadata?.theme,
    layout: draft.metadata?.layout, mode: modeOf(draft.metadata) } };
}
