// Penyimpanan lokal offline/koneksi buruk (R7.3 / P3.2) dengan pengamanan PDP.
// - Formulir non-PDP: disimpan sementara pada IndexedDB (TTL 24 jam) dan dihapus
//   otomatis saat tanda terima resmi dari server diterima.
// - Formulir ber-PDP (hasPdpFields=true): DILARANG menyimpan plaintext PII di
//   localStorage atau IndexedDB. Payload dienkripsi dengan kunci Web Crypto
//   AES-256-GCM efemeral yang hanya hidup di memori tab aktif, dan dihapus
//   otomatis pada submit berhasil, pagehide (perangkat bersama), atau tombol hapus.

const DB_NAME = 'teman_dinamis_offline_v1';
const STORE_NAME = 'respondent_drafts';
const TTL_MS = 24 * 60 * 60 * 1000;

// Kunci efemeral per sesi tab (non-extractable) untuk enkripsi lokal field PDP.
let tabPdpKeyPromise = null;

async function getTabEphemeralKey() {
  if (!globalThis.crypto?.subtle) return null;
  if (!tabPdpKeyPromise) {
    tabPdpKeyPromise = crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  }
  return tabPdpKeyPromise;
}

function openDB() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'formId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const SYNC_STATES = {
  LOCAL_SAVED: 'LOCAL_SAVED',
  TAB_ONLY: 'TAB_ONLY',
  SYNCING: 'SYNCING',
  SERVER_ACCEPTED: 'SERVER_ACCEPTED',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
};

export async function saveLocalDraft(formId, answers, {
  hasPdpFields = false,
  version = 0,
  versionHash = '',
  tokenFingerprint = '',
  requestId = '',
} = {}) {
  const db = await openDB();
  if (!db) return { saved: false, encrypted: false };
  const now = Date.now();
  const meta = { version, versionHash, tokenFingerprint, requestId, syncState: SYNC_STATES.LOCAL_SAVED };
  let record;
  if (hasPdpFields) {
    const key = await getTabEphemeralKey();
    if (!key) {
      // Bila Web Crypto tidak tersedia, jangan pernah tulis plaintext PII ke IndexedDB.
      return { saved: false, encrypted: false, blockedReason: 'WEB_CRYPTO_UNAVAILABLE' };
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(answers || {}));
    const ctBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode('td-offline-pdp|' + formId) },
      key,
      encoded,
    );
    record = {
      formId,
      pdpProtected: true,
      ...meta,
      iv: toBase64(iv),
      ct: toBase64(new Uint8Array(ctBuf)),
      updatedAt: now,
      expiresAt: now + 30 * 60 * 1000, // maks 30 menit untuk sesi aktif PDP
    };
  } else {
    record = {
      formId,
      pdpProtected: false,
      ...meta,
      answers: answers || {},
      updatedAt: now,
      expiresAt: now + TTL_MS,
    };
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve({ saved: true, encrypted: hasPdpFields, updatedAt: now, syncState: SYNC_STATES.LOCAL_SAVED });
      tx.onerror = () => resolve({ saved: false, encrypted: hasPdpFields });
      tx.onabort = () => resolve({ saved: false, encrypted: hasPdpFields });
    } catch {
      resolve({ saved: false, encrypted: hasPdpFields });
    }
  });
}

export async function loadLocalDraft(formId, {
  hasPdpFields = false,
  expectedVersion = 0,
  expectedVersionHash = '',
  tokenFingerprint = '',
} = {}) {
  const db = await openDB();
  if (!db) return null;
  const record = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(formId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  if (!record) return null;
  if (record.expiresAt && Date.now() > record.expiresAt) {
    await clearLocalDraft(formId);
    return null;
  }
  // Keamanan R7.3: bila token undangan / identitas akses berubah, bersihkan draf lokal otomatis.
  if (record.tokenFingerprint && tokenFingerprint && record.tokenFingerprint !== tokenFingerprint) {
    await clearLocalDraft(formId);
    return null;
  }
  const versionConflict = Boolean(
    expectedVersion > 0 && record.version > 0 && (
      record.version !== expectedVersion ||
      (expectedVersionHash && record.versionHash && record.versionHash !== expectedVersionHash)
    ),
  );
  if (record.pdpProtected || hasPdpFields) {
    // Setelah tab dimuat ulang, kunci efemeral sebelumnya sudah musnah: hapus sisa ciphertext demi perangkat bersama.
    if (!tabPdpKeyPromise || !record.iv || !record.ct) {
      await clearLocalDraft(formId);
      return null;
    }
    try {
      const key = await tabPdpKeyPromise;
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromBase64(record.iv), additionalData: new TextEncoder().encode('td-offline-pdp|' + formId) },
        key,
        fromBase64(record.ct),
      );
      return {
        answers: JSON.parse(new TextDecoder().decode(plainBuf)),
        updatedAt: record.updatedAt,
        pdpProtected: true,
        version: record.version || 0,
        requestId: record.requestId || '',
        versionConflict,
        syncState: versionConflict ? SYNC_STATES.VERSION_CONFLICT : SYNC_STATES.LOCAL_SAVED,
      };
    } catch {
      await clearLocalDraft(formId);
      return null;
    }
  }
  return {
    answers: record.answers || {},
    updatedAt: record.updatedAt,
    pdpProtected: false,
    version: record.version || 0,
    requestId: record.requestId || '',
    versionConflict,
    syncState: versionConflict ? SYNC_STATES.VERSION_CONFLICT : SYNC_STATES.LOCAL_SAVED,
  };
}

export async function clearLocalDraft(formId) {
  const db = await openDB();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(formId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function purgeAllPdpLocalDrafts() {
  tabPdpKeyPromise = null;
  const db = await openDB();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        if (cursor.value?.pdpProtected) cursor.delete();
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
