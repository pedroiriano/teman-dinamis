import { useAttachmentContext } from './AttachmentDropzone';
import React, { useMemo, useRef, useState } from 'react';
import { calculate, layoutVisibility, nextSection, passesComparison, shuffle } from '../fields/layout';
import { validatePreview } from '../fields/validate';
import { FieldRenderer } from './FieldRenderer';
import { LayoutMedia } from './LayoutMedia';

function makeOrder(layout, fields) {
  const renderFields = new Map(fields.map((field) => [field.id, layout.shuffle_options?.includes(field.id) ?
    { ...field, options: shuffle(field.options || []) } : field]));
  const sections = layout.sections.map((section) => {
    if (!section.shuffle_questions) return section.items;
    const shuffled = shuffle(section.items.filter((item) => item.kind === 'field'));
    return section.items.map((item) => item.kind === 'field' ? shuffled.pop() : item);
  });
  return { renderFields, sections };
}

function ContentBlock({ item, answers }) {
  const result = item.math ? calculate(item.math, answers) : null;
  return <div className="preview-block">
    <h5>{item.title}</h5>
    {item.text && <p>{item.text}</p>}
    {item.media && <LayoutMedia media={item.media} video={item.kind === 'video'} />}
    {item.math && <output aria-label={item.title}>{result === null ? 'Hasil belum dapat dihitung.' :
      result.toLocaleString('id-ID', { maximumFractionDigits: 6 })}</output>}
  </div>;
}

export function SectionPreview({ layout, fields, idPrefix, onComplete, serverErrors, initialAnswers, editing = false, isQuiz = false }) {
  const attachments = useAttachmentContext();
  const order = useMemo(() => makeOrder(layout, fields), [layout, fields]);
  const [trail, setTrail] = useState([0]);
  const [position, setPosition] = useState(0);
  const [finished, setFinished] = useState(false);
  const [answers, setAnswers] = useState(() => initialAnswers || {});
  const [errors, setErrors] = useState({});
  const heading = useRef(null);
  const visiblePath = trail.reduce((path, index) => {
    const previous = path.at(-1)?.all ?? {};
    const current = layoutVisibility(layout.sections[index], fields, previous, answers);
    return [...path, { ...current, previous, all: { ...previous, ...current.accepted } }];
  }, []);
  const scope = visiblePath[position];
  const target = nextSection(layout, trail[position], scope.all);

  function advance() {
    const problems = Object.fromEntries(scope.visible.map((field) => [field.id, validatePreview(field, answers[field.id])]));
    for (const check of layout.sections[trail[position]].checks || []) {
      if (!passesComparison(check, scope.all)) problems[check.left] ||= 'Nilai tidak memenuhi validasi antarpertanyaan.';
    }
    setErrors(problems);
    if (Object.values(problems).some(Boolean)) {
      const id = Object.keys(problems).find((key) => problems[key]);
      requestAnimationFrame(() => document.getElementById(idPrefix + '-entry-' + id)?.focus());
      return;
    }
    if (target !== trail[position + 1]) {
      // Buang jawaban jalur yang sudah dikunjungi dan kini dilewati.
      // Isian awal bagian yang belum dikunjungi menunggu evaluasi jalurnya.
      const abandoned = trail.slice(position + 1).flatMap((index) => layout.sections[index].items.filter((item) => item.kind === 'field').map((item) => item.id));
      if (abandoned.length) setAnswers((prior) => {
        const next = { ...prior };
        for (const id of abandoned) delete next[id];
        return next;
      });
      setTrail(target < 0 ? trail.slice(0, position + 1) : [...trail.slice(0, position + 1), target]);
    }
    if (target < 0) { if (onComplete) onComplete(scope.all); else setFinished(true); } else setPosition(position + 1);
    requestAnimationFrame(() => heading.current?.focus());
  }

  return <>
    <h4 tabIndex={-1} ref={heading}>{finished ? 'Pratinjau selesai' : layout.sections[trail[position]].title}</h4>
    {(() => {
      let quizSeq = 0;
      return trail.map((index, step) => {
        const current = visiblePath[step];
        const ids = new Set(current.visible.map((field) => field.id));
        return <div key={layout.sections[index].id} hidden={finished || step !== position} className="section-preview-part">
          {order.sections[index].map((item) => {
            if (item.kind !== 'field') return <ContentBlock item={item} answers={current.all} key={item.id} />;
            if (!ids.has(item.id)) return null;
            quizSeq += 1;
            const qNum = isQuiz ? quizSeq : undefined;
            return <div key={item.id} id={idPrefix + '-entry-' + item.id} tabIndex={-1}>
              <FieldRenderer respondent={Boolean(onComplete)} field={order.renderFields.get(item.id)} questionNumber={qNum} value={answers[item.id]} idPrefix={idPrefix}
                images={layout.images} error={position === step && (errors[item.id] || serverErrors?.[item.id])}
                active={!(editing && ['signature', 'file_attachment'].includes(order.renderFields.get(item.id).type))} onChange={(value) => {
                  setAnswers((currentAnswers) => {
                    const next = { ...currentAnswers };
                    if (value === undefined || value === '') delete next[item.id]; else next[item.id] = value;
                    const visible = layoutVisibility(layout.sections[index], fields, current.previous, next);
                    for (const key of layout.sections[index].items) {
                      if (key.kind === 'field' && !Object.hasOwn(visible.accepted, key.id)) delete next[key.id];
                    }
                    return next;
                  });
                  setErrors({});
                }} />
            </div>;
          })}
        </div>;
      });
    })()}
    <div className={'draft-actions' + (onComplete ? ' respondent-submit-bar' : '')}>
      {(finished || position > 0) && <button type="button" className="secondary" onClick={() => {
        if (finished) setFinished(false); else setPosition(position - 1);
        setErrors({});
        requestAnimationFrame(() => heading.current?.focus());
      }}>Bagian sebelumnya</button>}
      {!finished && <button type="button" className={onComplete ? 'respondent-submit-btn' : 'secondary'} disabled={attachments?.busy} onClick={advance}>
        {target < 0 ? (onComplete ? editing ? 'Simpan jawaban' : 'Kirim jawaban' : 'Periksa isian pratinjau') : 'Bagian berikutnya'}</button>}
    </div>
  </>;
}
