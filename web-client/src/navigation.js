export const workspacePages = ['home', 'collection', 'templates', 'favorites', 'links', 'question-bank', 'organization', 'grading', 'rbac', 'help'];
export function readWorkspaceRoute() {
  const params = new URLSearchParams(location.hash.slice(1));
  return { page: workspacePages.includes(params.get('page')) ? params.get('page') : 'home',
    draft: params.get('draft') || '', template: params.get('template') || '', tab: params.get('tab') || 'questions' };
}
// Semua perubahan hash memakai satu sinyal, sehingga sidebar, tab dan konten
// tidak memiliki salinan rute yang saling tertinggal. Opsi push=true menambah
// entri riwayat browser agar tombol Back/Forward berfungsi saat berpindah halaman.
export function writeWorkspaceHash(params, { push = false } = {}) {
  const nextHash = '#' + params;
  if (location.hash === nextHash) return;
  if (push) history.pushState(null, '', nextHash);
  else history.replaceState(null, '', nextHash);
  window.dispatchEvent(new Event('td:location'));
}
