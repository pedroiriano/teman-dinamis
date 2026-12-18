import { useAttachmentContext } from './AttachmentDropzone';
import React, { useEffect, useMemo, useState } from 'react';
import { FieldRenderer } from './FieldRenderer';
import { isVisible } from '../fields/registry';
import { validatePreview } from '../fields/validate';
import { themeAttributes } from '../fields/theme';
import { SectionPreview } from './SectionPreview';
import { ThemeHeader } from './ThemeHeader';
import { participantDraft } from '../fields/quiz';

const empty = {};

export const FormPreview = React.memo(function FormPreview({ draft: source, idPrefix = 'preview', label = 'Pratinjau formulir', active = true }) {
  const draft = useMemo(() => participantDraft(source), [source]);
  const layout = draft.metadata?.layout;
  return <section className="draft-preview" aria-label={label} {...themeAttributes(draft.metadata?.theme)}>
    <ThemeHeader theme={draft.metadata?.theme} />
    <h3 className="form-theme-header">{draft.title || 'Formulir tanpa judul'}</h3>
    <p>{draft.metadata?.description}</p>
    <p className="preview-notice">Pratinjau saja. Jawaban tidak disimpan atau dikirim.</p>
    {draft.metadata.mode === 'QUIZ' && <p>Kuis</p>}
    {layout ? (active && <SectionPreview key={layout.sections.map((section) => section.id).join(',')} layout={layout}
      fields={draft.fields} idPrefix={idPrefix} isQuiz={draft.metadata?.mode === 'QUIZ'} />) : <FlatPreview draft={draft} active={active} idPrefix={idPrefix} />}
  </section>;
});

export const FlatPreview = React.memo(function FlatPreview({ draft, active, idPrefix, onComplete, serverErrors, initialAnswers = empty, editing = false }) {
  const [answers, setAnswers] = useState(initialAnswers);
  const [errors, setErrors] = useState(empty);
  const [checked, setChecked] = useState(false);
  const attachments = useAttachmentContext();
  const fields = useMemo(() => draft.fields || [draft.field], [draft.fields, draft.field]);
  const visible = useMemo(() => fields.filter((field) => isVisible(field, fields, answers)), [fields, answers]);
  const captureActive = visible.some((field) => field.type === 'signature') ? active : true;
  useEffect(() => {
    if (!active) { setAnswers(empty); setErrors(empty); setChecked(false); }
  }, [active]);
  const isQuiz = draft.metadata?.mode === 'QUIZ';
  const controls = useMemo(() => visible.map((field, index) => <div key={field.id} id={idPrefix + '-entry-' + field.id} tabIndex={-1}><FieldRenderer respondent={Boolean(onComplete)} field={field}
    questionNumber={isQuiz ? index + 1 : undefined}
    value={answers[field.id]} idPrefix={idPrefix} error={errors[field.id] || serverErrors?.[field.id]}
    active={captureActive && !(editing && ['signature', 'file_attachment'].includes(field.type))} onChange={(value) => {
      setAnswers((current) => {
        const next = { ...current, [field.id]: value };
        // Pembacaan PNG dapat selesai setelah jawaban lain berubah.
        // Gunakan keadaan terkini dan buang nilai pada rantai yang tersembunyi.
        for (const candidate of fields) if (!isVisible(candidate, fields, next)) delete next[candidate.id];
        return next;
      });
      setChecked(false); setErrors(empty);
    }} /></div>), [answers, errors, fields, idPrefix, visible, captureActive, serverErrors, onComplete, editing, isQuiz]);
  return <>
    {controls}
    <div className={onComplete ? 'respondent-submit-bar' : 'preview-submit-bar'}>
      <button type="button" className={onComplete ? 'respondent-submit-btn' : 'secondary'} disabled={attachments?.busy} onClick={() => {
        const problems = Object.fromEntries(visible.map((field) => [field.id, validatePreview(field, answers[field.id])]));
        setErrors(problems); setChecked(true);
        if (Object.values(problems).some(Boolean)) {
          const id = Object.keys(problems).find((key) => problems[key]);
          requestAnimationFrame(() => document.getElementById(idPrefix + '-entry-' + id)?.focus());
        } else if (onComplete) {
          const payload = Object.fromEntries(visible.filter((field) => answers[field.id] !== undefined && answers[field.id] !== '').map((field) => [field.id, answers[field.id]]));
          onComplete(payload);
        }
      }}>{onComplete ? editing ? 'Simpan jawaban' : 'Kirim jawaban' : 'Periksa isian pratinjau'}</button>
    </div>
    {checked && !onComplete && <p role="status">{Object.values(errors).some(Boolean) ? 'Periksa isian yang ditandai.' :
      'Isian pratinjau sesuai. Berkas dan tanda tangan tidak dikirim dalam pratinjau.'}</p>}
  </>;
});
