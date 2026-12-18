import { useState } from 'react';
import { baseLayout, copyItems, editSection, id, itemField, mentions, newSection, withLayout } from '../fields/layout';

const itemCount = (layout) => layout.sections.reduce((sum, section) => sum + section.items.length, 0);

function followsLayout(layout, fields) {
  const sections = new Map(layout.sections.map((section, index) => [section.id, index]));
  const items = new Map(layout.sections.flatMap((section, index) => section.items.map((item) => [item.id, index])));
  const later = (target, index) => !target || target === 'END' || sections.get(target) > index;
  return fields.every((field) => !field.condition || items.get(field.condition.field_id) <= items.get(field.id)) &&
    layout.sections.every((section, index) => later(section.next, index) &&
      (section.routes || []).every((route) => (!route.field_id || items.get(route.field_id) === index) && later(route.target, index)) &&
      (section.checks || []).every((check) => (!check.left || items.get(check.left) === index) &&
        (!check.right || items.get(check.right) <= index)) &&
      section.items.every((item) => !item.math ||
        [item.math.left, item.math.right].every((operand) => !operand || items.get(operand) <= index)));
}

export function useLayoutEditor({ values, edit, focus, announce, error }) {
  const [selected, select] = useState('');
  const layout = values.metadata?.layout;
  const active = layout?.sections.some((section) => section.id === selected) ? selected : layout?.sections[0]?.id;
  function apply(next, fields = values.fields, group) {
    error('');
    edit((document) => withLayout({ ...document, fields }, next), group);
  }
  function update(operation, label, focusID, fields = values.fields) {
    const next = operation(layout);
    if (!followsLayout(next, fields)) {
      error('Urutan baru bertentangan dengan kondisi, percabangan, atau operand. Ubah aturan terkait terlebih dahulu.');
      return false;
    }
    apply(next, fields);
    if (focusID) focus(focusID);
    announce(label);
    return true;
  }
  function orderFields(fields) {
    if (!layout) { error(''); edit((document) => ({ ...document, fields })); return true; }
    const next = { ...layout, sections: [{ ...layout.sections[0], items: fields.map(itemField) }] };
    if (!followsLayout(next, fields)) { error('Urutan bertentangan dengan kondisi atau aturan. Ubah aturan terkait terlebih dahulu.'); return false; }
    apply(next, fields); return true;
  }
  function duplicateQuestion(fieldID) {
    const working = layout || baseLayout(values.fields);
    const section = working.sections.find((part) => part.items.some((item) => item.kind === 'field' && item.id === fieldID));
    if (!section || values.fields.length >= 100 || itemCount(working) >= 200) { error('Batas pertanyaan atau item telah tercapai.'); return false; }
    const copied = copyItems({ ...section, items: [itemField(values.fields.find((field) => field.id === fieldID))] }, values.fields, false);
    const next = editSection(working, section.id, (part) => {
      const items = [...part.items]; items.splice(items.findIndex((item) => item.id === fieldID) + 1, 0, copied.section.items[0]); return { ...part, items };
    });
    const indexed = new Map([...values.fields, ...copied.fields].map((field) => [field.id, field]));
    const fields = next.sections.flatMap((part) => part.items.filter((item) => item.kind === 'field').map((item) => indexed.get(item.id)));
    if (layout) {
      next.images = { ...working.images }; for (const [oldID, newID] of copied.ids) if (next.images[oldID]) next.images[newID] = next.images[oldID];
      next.shuffle_options = [...(working.shuffle_options || []), ...(working.shuffle_options || []).filter((key) => copied.ids.has(key)).map((key) => copied.ids.get(key))];
      apply(next, fields);
    } else { error(''); edit((document) => ({ ...document, fields })); }
    focus('label-' + copied.fields[0].id); announce('Pertanyaan diduplikasi dengan ID baru. Pengaturan nilai kuis diatur terpisah.'); return true;
  }
  function append(fields, preferences = {}) {
    if (values.fields.length + fields.length > 100 || layout && itemCount(layout) + fields.length > 200) {
      error('Draf dibatasi hingga 100 pertanyaan dan 200 item.');
      return false;
    }
    const combined = [...values.fields, ...fields];
    if (layout || preferences.images || preferences.shuffle_options) {
      const working = layout || baseLayout(values.fields);
      const target = active || working.sections[0].id;
      const next = editSection(working, target, (section) => ({ ...section, items: [...section.items, ...fields.map(itemField)] }));
      apply({ ...next, images: { ...working.images, ...preferences.images },
        shuffle_options: [...(working.shuffle_options || []), ...(preferences.shuffle_options || [])] }, combined);
    } else {
      error('');
      edit((document) => ({ ...document, fields: combined }));
    }
    focus('label-' + fields[0].id);
    announce(fields.length === 1 ? 'Pertanyaan ditambahkan.' : 'Pertanyaan diimpor.');
    return true;
  }
  function addBlock(kind) {
    const working = layout || baseLayout(values.fields);
    if (itemCount(working) >= 200) { error('Tata letak dibatasi hingga 200 item.'); return; }
    const block = { id: id(), kind, title: { text: 'Judul baru', image: 'Gambar baru', video: 'Video baru', calculation: 'Hasil perhitungan' }[kind] };
    if (['image', 'video'].includes(kind)) block.media = { url: '', alt: '' };
    if (kind === 'calculation') block.math = { left: '', operator: 'ADD', right: '' };
    apply(editSection(working, active || working.sections[0].id, (section) => ({ ...section, items: [...section.items, block] })));
    focus('layout-' + block.id);
    announce(block.title + ' ditambahkan.');
  }
  function addSection() {
    const working = layout || baseLayout(values.fields);
    if (working.sections.length >= 20) { error('Draf dibatasi hingga 20 bagian.'); return; }
    const section = newSection(working.sections.length + 1);
    apply({ ...working, sections: [...working.sections, section] });
    select(section.id);
    focus('layout-' + section.id);
    announce('Bagian ditambahkan.');
  }
  function locate(itemID) {
    return layout.sections.find((section) => section.items.some((item) => item.id === itemID));
  }
  function reorder(list, from, to) {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  }
  function drop(type, source, target) {
    if (type === 'section') {
      const ids = layout.sections.map((section) => section.id);
      update((value) => ({ ...value, sections: reorder(value.sections, ids.indexOf(source), ids.indexOf(target)) }),
        'Bagian dipindahkan.', 'layout-' + source);
      return;
    }
    const from = locate(source), to = locate(target);
    const item = from.items.find((entry) => entry.id === source);
    const index = to.items.findIndex((entry) => entry.id === target);
    const label = item.kind === 'field' ? 'label-' : 'layout-';
    if (from.id === to.id) {
      const sourceIndex = from.items.findIndex((entry) => entry.id === source);
      update((value) => editSection(value, from.id, (section) => ({ ...section, items: reorder(section.items, sourceIndex, index) })),
        'Item dipindahkan.', label + source);
    } else {
      relocate(source, to.id, index);
    }
  }
  function relocate(itemID, sectionID, index) {
    const from = locate(itemID);
    if (from.id === sectionID) return;
    const item = from.items.find((entry) => entry.id === itemID);
    update((value) => {
      const without = editSection(value, from.id, (section) => ({ ...section, items: section.items.filter((entry) => entry.id !== itemID) }));
      return editSection(without, sectionID, (section) => {
        const items = [...section.items];
        items.splice(index ?? items.length, 0, item);
        return { ...section, items };
      });
    }, 'Item dipindahkan ke bagian lain.', (item.kind === 'field' ? 'label-' : 'layout-') + itemID);
  }
  function duplicate(section, itemID) {
    const whole = !itemID;
    const count = section.items.filter((item) => item.kind === 'field').length;
    if (values.fields.length + count > 100 || itemCount(layout) + section.items.length > 200 || whole && layout.sections.length >= 20) {
      error('Duplikasi melampaui batas 100 pertanyaan, 200 item, atau 20 bagian.');
      return;
    }
    const copied = copyItems(section, values.fields, whole);
    const images = { ...layout.images };
    for (const [oldID, newID] of copied.ids) if (images[oldID]) images[newID] = images[oldID];
    const shuffle = layout.shuffle_options || [];
    let next = { ...layout, images, shuffle_options: [...shuffle, ...shuffle.filter((key) => copied.ids.has(key)).map((key) => copied.ids.get(key))] };
    if (whole) {
      const sections = [...layout.sections];
      sections.splice(sections.findIndex((part) => part.id === section.id) + 1, 0, { ...copied.section, title: 'Salinan · ' + section.title.slice(0, 188) });
      next.sections = sections;
    } else {
      next = editSection(next, section.id, (part) => {
        const items = [...part.items];
        items.splice(items.findIndex((entry) => entry.id === itemID) + 1, 0, copied.section.items[0]);
        return { ...part, items };
      });
    }
    const target = whole ? 'layout-' + copied.section.id :
      (copied.fields.length ? 'label-' : 'layout-') + copied.section.items[0].id;
    if (update(() => next, whole ? 'Bagian diduplikasi.' : 'Item diduplikasi.', target, [...values.fields, ...copied.fields]) && whole) {
      select(copied.section.id);
    }
  }
  function replaceField(previous, next) {
    if (!layout) {
      error('');
      edit((document) => ({ ...document, fields: previous ? document.fields.flatMap((field) =>
        field.id === previous.id ? (next ? [next] : []) : [field]) : document.fields }));
      return;
    }
    const ids = new Set([previous.id, ...(previous.options || []).map((option) => option.id)]);
    const images = Object.fromEntries(Object.entries(layout.images || {}).filter(([key]) => !ids.has(key) || key === previous.id && next));
    if (next && images[previous.id]) {
      images[next.id] = images[previous.id];
      delete images[previous.id];
    }
    const updated = { ...layout, images, shuffle_options: (layout.shuffle_options || []).filter((key) => key !== previous.id) };
    const part = locate(previous.id);
    apply(editSection(updated, part.id, (section) => ({ ...section, items: section.items.flatMap((item) =>
      item.id === previous.id ? (next ? [itemField(next)] : []) : [item]) })),
    values.fields.flatMap((field) => field.id === previous.id ? (next ? [next] : []) : [field]));
  }
  function saveField(field, group) {
    const previous = values.fields.find((entry) => entry.id === field.id);
    const removed = (previous.options || []).filter((option) => !field.options?.some((item) => item.id === option.id));
    if (removed.some((option) => layout?.sections.some((section) => section.routes?.some((route) => route.option_id === option.id)))) {
      error('Hapus cabang yang memakai opsi sebelum menghapus opsi tersebut.');
      return;
    }
    if (layout && field.config?.multiple && layout.sections.some((section) => section.routes?.some((route) => route.field_id === field.id))) {
      error('Hapus cabang dari pertanyaan ini sebelum memilih mode jamak.');
      return;
    }
    const fields = values.fields.map((entry) => entry.id === field.id ? field : entry);
    if (layout && !followsLayout(layout, fields)) {
      error('Kondisi harus memakai pertanyaan pada bagian yang sama atau sebelumnya.');
      return;
    }
    if (layout && removed.length) {
      const banned = new Set(removed.map((option) => option.id));
      apply({ ...layout, images: Object.fromEntries(Object.entries(layout.images || {}).filter(([key]) => !banned.has(key))) }, fields, group);
    } else {
      error('');
      edit((document) => ({ ...document, fields }), group);
    }
  }
  return {
    orderFields, duplicateQuestion, layout, active, select, append, addBlock, addSection, replaceField, saveField,
    referenced: (fieldID) => mentions(layout, fieldID),
    image(key, media) {
      const working = layout || baseLayout(values.fields);
      const images = { ...working.images };
      if (media) images[key] = media; else delete images[key];
      apply({ ...working, images }, values.fields, 'media-' + key);
    },
    shuffle(key, enabled) {
      const working = layout || baseLayout(values.fields);
      const ids = (working.shuffle_options || []).filter((item) => item !== key);
      apply({ ...working, shuffle_options: enabled ? [...ids, key] : ids });
    },
    actions: {
      drop, relocate, duplicate,
      moveItem(itemID, direction) {
        const section = locate(itemID);
        const index = section.items.findIndex((item) => item.id === itemID);
        drop('item', itemID, section.items[index + direction].id);
      },
      moveSection(sectionID, direction) {
        const index = layout.sections.findIndex((section) => section.id === sectionID);
        drop('section', sectionID, layout.sections[index + direction].id);
      },
      deleteSection(sectionID) {
        const next = layout.sections.filter((section) => section.id !== sectionID);
        update((value) => ({ ...value, sections: next }), 'Bagian dihapus.', 'layout-' + next[0].id);
      },
      deleteItem(itemID) {
        const section = locate(itemID);
        apply(editSection(layout, section.id, (part) => ({ ...part, items: part.items.filter((item) => item.id !== itemID) })));
        focus('layout-' + section.id);
        announce('Blok dihapus.');
      },
      section(sectionID, patch, group) { apply(editSection(layout, sectionID, (part) => ({ ...part, ...patch })), values.fields, group); },
      item(sectionID, itemID, patch, group) {
        apply(editSection(layout, sectionID, (part) => ({ ...part, items: part.items.map((item) => item.id === itemID ? { ...item, ...patch } : item) })),
          values.fields, group);
      },
    },
  };
}
