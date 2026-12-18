import React from 'react';
import { Icon } from './Icon';
import { WorkspaceDialog } from './WorkspaceDialog';
import { rbacShortcut, workspaceShortcuts } from './WorkspaceSearch';

// Navigasi laci (drawer) yang hanya muncul saat tombol ☰ dibuka, sehingga
// seluruh lebar layar selalu tersedia untuk ruang kerja formulir dan tabel.
export function AppSidebar({ route, navigate, mobileOpen, closeMobile, canManageRBAC = false, canOversee = false }) {
  if (!mobileOpen) return null;
  return (
    <WorkspaceDialog id="app-sidebar-mobile" title="Menu navigasi" className="sidebar-dialog" onClose={closeMobile}>
      <nav className="sidebar-nav" aria-label="Navigasi aplikasi">
        <p className="sidebar-caption">RUANG FORMULIR</p>
        {workspaceShortcuts.map(([page, label, icon]) => (
          <button type="button" key={page} title={label}
            aria-current={route.page === page && (!route.draft || page === 'grading') ? 'page' : undefined}
            onClick={() => { navigate(page); closeMobile(); }}>
            <Icon name={icon} size={18} /><span className="sidebar-label">{label}</span>
          </button>
        ))}
        {canOversee && <button type="button" aria-current={route.page === 'organization' ? 'page' : undefined}
          onClick={() => { navigate('organization'); closeMobile(); }}><Icon name="list" size={18} /><span className="sidebar-label">Formulir organisasi</span></button>}
        {canManageRBAC && <>
          <p className="sidebar-caption">TATA KELOLA</p>
          <button type="button" key={rbacShortcut[0]} title={rbacShortcut[1]}
            aria-current={route.page === 'rbac' ? 'page' : undefined}
            onClick={() => { navigate('rbac'); closeMobile(); }}>
            <Icon name={rbacShortcut[2]} size={18} /><span className="sidebar-label">{rbacShortcut[1]}</span>
          </button>
        </>}
        {route.draft && <>
          <p className="sidebar-caption">FORMULIR TERBUKA</p>
          {[['questions', 'Pertanyaan', 'text'], ['responses', 'Respons', 'chart'], ['settings', 'Pengaturan', 'settings']].map(([tab, label, icon]) => (
            <button type="button" key={tab} title={label} aria-current={route.page !== 'grading' && route.tab === tab ? 'page' : undefined}
              onClick={() => { navigate('collection', tab); closeMobile(); }}>
              <Icon name={icon} size={18} /><span className="sidebar-label">{label}</span>
            </button>
          ))}
        </>}
        <div className="sidebar-note"><Icon name="leaf" size={20} /><span className="sidebar-label">Satu ide. <strong>Banyak kemudahan.</strong></span></div>
      </nav>
    </WorkspaceDialog>
  );
}
