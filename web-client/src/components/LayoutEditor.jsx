import { Select2 } from './Select2';
import React, { useRef } from 'react';
import { comparisons, isNumericField, operations } from '../fields/layout';
import { Icon } from './Icon';
import { MediaInputs } from './LayoutMedia';

export function LayoutToolbar({ onQuestion, onImport, onBlock, onSection, limit }) {
  return <div className="layout-toolbar" role="group" aria-label="Toolbar penyusun">
    {[
      ['plus', '＋ Pertanyaan', onQuestion, limit], ['import', 'Impor pertanyaan', onImport, limit],
      ['text', 'Judul dan deskripsi', () => onBlock('text')], ['image', 'Gambar', () => onBlock('image')],
      ['video', 'Video', () => onBlock('video')], ['section', 'Bagian', onSection],
      ['calculator', 'Perhitungan', () => onBlock('calculation')],
    ].map(([icon, label, action, disabled]) => <button type="button" key={icon} className="secondary" aria-label={label} title={label}
      disabled={disabled} onClick={action}><Icon name={icon} /><span className="toolbar-label">{label}</span></button>)}
  </div>;
}

const blockNames = { text: 'Judul dan deskripsi', image: 'Gambar', video: 'Video', calculation: 'Perhitungan' };
const blankRoute = { field_id: '', option_id: '', target: 'END' };

function TargetOptions({ sections, fallback = false }) {
  return <>
    {fallback && <option value="">Lanjut berurutan</option>}
    {sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
    <option value="END">Selesai</option>
  </>;
}

function Routes({ section, later, fields, change }) {
  const sources = fields.filter((field) => field.type === 'radio_group' || field.type === 'select_combo' && !field.config.multiple);
  const routes = section.routes || [];
  function update(index, route) {
    change({ routes: routes.map((each, position) => position === index ? route : each) });
  }
  return <details className="layout-routes">
    <summary>Percabangan bagian</summary>
    <label>Tujuan bawaan<Select2 value={section.next || ''} onChange={(event) => change({ next: event.target.value || undefined })}>
      <TargetOptions sections={later} fallback />
    </Select2></label>
    {routes.map((route, index) => {
      const source = sources.find((field) => field.id === route.field_id);
      return <fieldset key={index} className="layout-branch">
        <legend>Cabang {index + 1}</legend>
        <label>Pertanyaan sumber<Select2 value={route.field_id} onChange={(event) =>
          update(index, { ...route, field_id: event.target.value, option_id: '' })}>
          <option value="">Pilih pertanyaan</option>
          {sources.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
        </Select2></label>
        <label>Bila jawabannya<Select2 value={route.option_id} onChange={(event) => update(index, { ...route, option_id: event.target.value })}>
          <option value="">Pilih jawaban</option>
          {source?.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </Select2></label>
        <label>Tujuan cabang<Select2 value={route.target} onChange={(event) => update(index, { ...route, target: event.target.value })}>
          <TargetOptions sections={later} />
        </Select2></label>
        <button type="button" className="secondary" onClick={() => change({ routes: routes.filter((_, position) => position !== index) })}>Hapus cabang</button>
      </fieldset>;
    })}
    <button type="button" className="secondary" disabled={!sources.length || routes.length >= 100}
      onClick={() => change({ routes: [...routes, { ...blankRoute }] })}>Tambah cabang</button>
  </details>;
}

function BlockEditor({ item, numbers, onChange }) {
  return <article className="question-card layout-block">
    <h3>{blockNames[item.kind]}</h3>
    <label>Judul blok<input id={'layout-' + item.id} maxLength={200} value={item.title || ''}
      onChange={(event) => onChange({ title: event.target.value }, 'block-title-' + item.id)} /></label>
    <label>Deskripsi blok<textarea maxLength={2000} value={item.text || ''}
      onChange={(event) => onChange({ text: event.target.value }, 'block-text-' + item.id)} /></label>
    {item.media && <MediaInputs media={item.media} kind={item.kind === 'video' ? 'Video' : 'Gambar'} onChange={(media) => onChange({ media })} />}
    {item.math && <div className="layout-branch">
      <label>Operand pertama<Select2 value={item.math.left} onChange={(event) => onChange({ math: { ...item.math, left: event.target.value } })}>
        <option value="">Pilih pertanyaan angka</option>
        {numbers.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
      </Select2></label>
      <label>Operasi<Select2 value={item.math.operator} onChange={(event) => onChange({ math: { ...item.math, operator: event.target.value } })}>
        {Object.entries(operations).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select2></label>
      <label>Operand kedua<Select2 value={item.math.right} onChange={(event) => onChange({ math: { ...item.math, right: event.target.value } })}>
        <option value="">Pilih pertanyaan angka</option>
        {numbers.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
      </Select2></label>
    </div>}
  </article>;
}

function NumericOptions({ fields }) {
  return <><option value="">Pilih pertanyaan angka</option>
    {fields.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}</>;
}

function Comparisons({ section, local, numbers, change }) {
  const checks = section.checks || [];
  function update(index, patch) {
    change({ checks: checks.map((check, position) => position === index ? { ...check, ...patch } : check) });
  }
  return <details className="layout-routes">
    <summary>Validasi antarpertanyaan</summary>
    {checks.map((check, index) => <fieldset className="layout-branch" key={index}>
      <legend>Aturan {index + 1}</legend>
      <label>Isian yang diperiksa<Select2 value={check.left} onChange={(event) => update(index, { left: event.target.value })}>
        <NumericOptions fields={local} />
      </Select2></label>
      <label>Perbandingan<Select2 value={check.operator} onChange={(event) => update(index, { operator: event.target.value })}>
        {Object.entries(comparisons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select2></label>
      <label>Isian pembanding<Select2 value={check.right} onChange={(event) => update(index, { right: event.target.value })}>
        <NumericOptions fields={numbers.filter((field) => field.id !== check.left)} />
      </Select2></label>
      <button type="button" className="secondary" onClick={() => change({ checks: checks.filter((_, position) => position !== index) })}>Hapus validasi</button>
    </fieldset>)}
    <button type="button" className="secondary" disabled={!local.length || numbers.length < 2 || checks.length >= 20}
      onClick={() => change({ checks: [...checks, { left: '', operator: 'LTE', right: '' }] })}>Tambah validasi</button>
  </details>;
}

export function LayoutEditor({ layout, fields, selected, select, readOnly, actions, renderField }) {
  const dragging = useRef(null);
  const indexed = new Map(fields.map((field, index) => [field.id, { field, index }]));
  const drag = (event, type, id) => {
    if (readOnly) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    dragging.current = { type, id };
  };
  const drop = (event, type, targetID) => {
    if (readOnly || dragging.current?.type !== type) return;
    event.preventDefault();
    event.stopPropagation();
    const source = dragging.current.id;
    dragging.current = null;
    if (source !== targetID) actions.drop(type, source, targetID);
  };
  const over = (event, type) => {
    if (!readOnly && dragging.current?.type === type) event.preventDefault();
  };
  return <div className="layout-sections">
    {layout.sections.map((section, index) => {
      const here = section.items.filter((item) => item.kind === 'field').map(({ id }) => indexed.get(id).field);
      const numbers = layout.sections.slice(0, index + 1).flatMap((part) => part.items)
        .filter((item) => item.kind === 'field').map(({ id }) => indexed.get(id).field).filter(isNumericField);
      return <section key={section.id} className="layout-section" aria-label={section.title}
        onDragOver={(event) => over(event, 'section')} onDrop={(event) => drop(event, 'section', section.id)}>
        <div className="layout-section-header">
          <label>Judul bagian<input id={'layout-' + section.id} value={section.title} maxLength={200}
            onChange={(event) => actions.section(section.id, { title: event.target.value }, 'section-' + section.id)} /></label>
          <div className="layout-item-actions">
            <button type="button" className="secondary" aria-pressed={selected === section.id} onClick={() => select(section.id)}>Tambah di bagian ini</button>
            {!readOnly && <span className="layout-grip" title="Seret bagian" aria-hidden="true" draggable
              onDragStart={(event) => drag(event, 'section', section.id)} onDragEnd={() => { dragging.current = null; }}>⋮⋮</span>}
            <button type="button" className="secondary" disabled={index === 0} onClick={() => actions.moveSection(section.id, -1)}>Naikkan bagian</button>
            <button type="button" className="secondary" disabled={index === layout.sections.length - 1} onClick={() => actions.moveSection(section.id, 1)}>Turunkan bagian</button>
            <button type="button" className="secondary" onClick={() => actions.duplicate(section)}>Duplikat bagian</button>
            <button type="button" className="secondary" disabled={layout.sections.length < 2 || section.items.length > 0}
              onClick={() => actions.deleteSection(section.id)}>Hapus bagian kosong</button>
          </div>
          <label className="checkbox-label"><input type="checkbox" checked={Boolean(section.shuffle_questions)}
            onChange={(event) => actions.section(section.id, { shuffle_questions: event.target.checked })} />Acak pertanyaan di bagian ini</label>
          <Routes section={section} later={layout.sections.slice(index + 1)} fields={here}
            change={(patch) => actions.section(section.id, patch)} />
          <Comparisons section={section} local={here.filter(isNumericField)} numbers={numbers}
            change={(patch) => actions.section(section.id, patch)} />
        </div>
        {section.items.map((item, position) => {
          const entry = indexed.get(item.id);
          const label = entry?.field.label || item.title;
          return <div key={item.id} className="layout-entry" onDragOver={(event) => over(event, 'item')}
            onDrop={(event) => drop(event, 'item', item.id)}>
            <div className="layout-item-actions">
              {!readOnly && <span className="layout-grip" title="Seret item" aria-hidden="true" draggable
                onDragStart={(event) => drag(event, 'item', item.id)} onDragEnd={() => { dragging.current = null; }}>⋮⋮</span>}
              <button type="button" className="secondary" aria-label={'Naikkan item ' + label} disabled={position === 0}
                onClick={() => actions.moveItem(item.id, -1)}>↑</button>
              <button type="button" className="secondary" aria-label={'Turunkan item ' + label} disabled={position === section.items.length - 1}
                onClick={() => actions.moveItem(item.id, 1)}>↓</button>
              <button type="button" className="secondary" aria-label={'Duplikat item ' + label}
                onClick={() => actions.duplicate({ ...section, items: [item] }, item.id)}>Duplikat</button>
              <Select2 aria-label={'Pindahkan item ' + label + ' ke bagian'} value={section.id}
                onChange={(event) => actions.relocate(item.id, event.target.value)}>
                {layout.sections.map((part) => <option key={part.id} value={part.id}>{part.title}</option>)}
              </Select2>
              {!entry && <button type="button" className="secondary" onClick={() => actions.deleteItem(item.id)}>Hapus blok</button>}
            </div>
            {entry ? renderField(entry.field, entry.index, true) :
              <BlockEditor item={item} numbers={numbers} onChange={(patch, group) => actions.item(section.id, item.id, patch, group)} />}
          </div>;
        })}
      </section>;
    })}
  </div>;
}
