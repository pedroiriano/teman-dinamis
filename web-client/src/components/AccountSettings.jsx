import { useEffect, useState } from 'react';
import { iam } from '../api/http';
import { WorkspaceDialog } from './WorkspaceDialog';

const json = { 'Content-Type': 'application/json' };

export function AccountSettings({ onClose }) {
  const [profile, setProfile] = useState(null);
  const [fullName, setFullName] = useState('');
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState('');
  const [notice, setNotice] = useState(null);
  const [removePhone, setRemovePhone] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    iam('/account/profile', { signal: controller.signal }).then((value) => {
      setProfile(value);
      setFullName(value.full_name);
    }).catch((error) => {
      if (!controller.signal.aborted) setLoadError(error.message);
    });
    return () => controller.abort();
  }, [reload]);

  async function saveProfile(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = values.get('full_name').trim();
    const phone = values.get('phone')?.trim();
    const data = { ...(name !== profile.full_name && { full_name: name }), ...((removePhone || phone) && { phone: removePhone ? '' : phone }) };
    if (!Object.keys(data).length) {
      setNotice({ section: 'profile', text: 'Belum ada perubahan profil.' });
      return;
    }
    setPending('profile');
    setNotice(null);
    try {
      const saved = await iam('/account/profile', { method: 'PATCH', headers: json, body: JSON.stringify(data) });
      form.reset();
      setProfile(saved);
      setFullName(saved.full_name);
      setRemovePhone(false);
      setNotice({ section: 'profile', text: 'Profil disimpan.' });
    } catch (error) {
      setNotice({ section: 'profile', error: true, text: error.message });
    } finally {
      setPending('');
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const { current_password, new_password, confirm_password, code } = Object.fromEntries(new FormData(form));
    if (new_password !== confirm_password) {
      setNotice({ section: 'password', error: true, text: 'Ulangi kata sandi baru dengan nilai yang sama.' });
      form.elements.confirm_password.focus();
      return;
    }
    setPending('password');
    setNotice(null);
    try {
      await iam('/account/password', { method: 'POST', headers: json, body: JSON.stringify({ current_password, new_password, code }) });
      form.reset();
      setNotice({ section: 'password', text: 'Kata sandi diperbarui. Sesi di perangkat lain telah diakhiri.' });
    } catch (error) {
      form.elements.code.value = '';
      setNotice({ section: 'password', error: true, text: error.message });
    } finally {
      setPending('');
    }
  }

  function feedback(section) {
    return notice?.section === section && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'error' : undefined}>{notice.text}</p>;
  }

  return <WorkspaceDialog title="Pengaturan akun saya" className="account-settings" onClose={() => { if (!pending) onClose(); }}>
    {loadError && <><p className="error" role="alert">{loadError}</p><button type="button" className="secondary" onClick={() => { setLoadError(''); setReload(reload + 1); }}>Muat ulang</button></>}
    {!profile && !loadError && <p role="status">Memuat profil…</p>}
    {profile && <>
      <section aria-labelledby="own-profile-heading">
        <h3 id="own-profile-heading">Profil</h3>
        <dl><div><dt>Email masuk</dt><dd>{profile.email}</dd></div>
          {profile.job_title && <div><dt>Jabatan</dt><dd>{profile.job_title}</dd></div>}
          {profile.phone_masked && <div><dt>Nomor kontak tersimpan</dt><dd>{profile.phone_masked}</dd></div>}
        </dl>
        <form onSubmit={saveProfile}><fieldset disabled={Boolean(pending)}>
          <label>Nama lengkap<input name="full_name" autoComplete="name" maxLength={120} value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
          <label>Nomor kontak baru<input name="phone" type="tel" autoComplete="tel" maxLength={32} disabled={removePhone} /><small>Kosongkan untuk mempertahankan nomor yang tersimpan.</small></label>
          {profile.phone_masked && <label className="checkbox-label"><input type="checkbox" checked={removePhone} onChange={(event) => setRemovePhone(event.target.checked)} />Hapus nomor kontak tersimpan</label>}
          <button type="submit">{pending === 'profile' ? 'Menyimpan…' : 'Simpan profil'}</button>
        </fieldset>
          {feedback('profile')}
        </form>
      </section>
      <section aria-labelledby="own-security-heading">
        <h3 id="own-security-heading">Keamanan akun</h3>
        <p>Gunakan kata sandi saat ini, kata sandi baru minimal 12 karakter, dan kode autentikator terbaru.</p>
        <form onSubmit={changePassword}><fieldset disabled={Boolean(pending)}>
          <label>Kata sandi saat ini<input name="current_password" type="password" required maxLength={256} autoComplete="current-password" /></label>
          <label>Kata sandi baru<input name="new_password" type="password" required minLength={12} maxLength={256} autoComplete="new-password" /></label>
          <label>Ulangi kata sandi baru<input name="confirm_password" type="password" required minLength={12} maxLength={256} autoComplete="new-password" /></label>
          <label>Kode autentikator<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" /></label>
          <button type="submit">{pending === 'password' ? 'Memperbarui…' : 'Ubah kata sandi'}</button>
        </fieldset>
          {feedback('password')}
        </form>
      </section>
    </>}
  </WorkspaceDialog>;
}
