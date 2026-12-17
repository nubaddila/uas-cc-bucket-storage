const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const IS_VERCEL = Boolean(process.env.VERCEL);

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const RUNTIME_BASE_DIR = IS_VERCEL ? '/tmp' : ROOT_DIR;
const STORAGE_DIR = path.join(RUNTIME_BASE_DIR, 'storage');
const DATA_DIR = path.join(RUNTIME_BASE_DIR, 'data');
const META_FILE = path.join(DATA_DIR, 'metadata.json');
const REPO_META_FILE = path.join(ROOT_DIR, 'data', 'metadata.json');

const ALLOWED_EXTS = new Set([
  '.pdf',
  '.docx',
  '.xlsx',
  '.jpg',
  '.jpeg',
  '.mp4',
  '.mov',
  '.webm',
  '.mkv',
  '.avi'
]);

const DEFAULT_BUCKETS = [
  {
    name: 'bucket-akademik',
    functionDesc: 'Penyimpanan data mahasiswa',
    folders: ['Data Mahasiswa', 'Data Nilai', 'Kartu_Rencana_Studi', 'Transkrip_Nilai']
  },
  {
    name: 'bucket-dosen',
    functionDesc: 'Penyimpanan data dosen',
    folders: ['Data Dosen', 'RPS', 'Materi_Pengajaran']
  },
  {
    name: 'bucket-materi',
    functionDesc: 'Penyimpanan materi perkuliahan',
    folders: ['Pertemuan_01_07', 'Pertemuan_08_14', 'Slide_Presentasi']
  },
  {
    name: 'bucket-administrasi',
    functionDesc: 'Dokumen administrasi',
    folders: ['Surat_Keputusan', 'Berita_Acara', 'Keuangan_Fakultas']
  },
  {
    name: 'bucket-arsip',
    functionDesc: 'Penyimpanan arsip akademik',
    folders: ['Arsip_Wisuda', 'Arsip_Akreditasi', 'Arsip_Semester_Lalu']
  }
];

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(STORAGE_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

function createSamplePdfBuffer(titleText) {
  const safeText = String(titleText).replace(/[()\\]/g, '');
  const content = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${safeText.length + 45} >> stream
BT /F1 14 Tf 50 700 Td (${safeText}) Tj ET
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000336 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
406
%%EOF`;
  return Buffer.from(content, 'utf8');
}

function sanitizeSegment(raw, fallback = 'item') {
  const cleaned = String(raw || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.\./g, '')
    .trim();
  return cleaned || fallback;
}

function initStorageAndMetadata() {
  if (fs.existsSync(META_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.buckets)) {
        return parsed;
      }
    } catch (_) {
      // Inisialisasi ulang jika file metadata rusak
    }
  }

  if (IS_VERCEL && fs.existsSync(REPO_META_FILE)) {
    try {
      const repoParsed = JSON.parse(fs.readFileSync(REPO_META_FILE, 'utf8'));
      if (repoParsed && Array.isArray(repoParsed.buckets)) {
        fs.writeFileSync(META_FILE, JSON.stringify(repoParsed, null, 2), 'utf8');
        return repoParsed;
      }
    } catch (_) {
      // Lanjut buat metadata default jika file repo tidak valid
    }
  }

  const buckets = DEFAULT_BUCKETS.map((b) => {
    const bucketPath = path.join(STORAGE_DIR, b.name);
    fs.mkdirSync(bucketPath, { recursive: true });

    for (const folder of b.folders) {
      fs.mkdirSync(path.join(bucketPath, folder), { recursive: true });
    }

    const files = [];
    for (let i = 0; i < 3; i++) {
      const targetFolder = b.folders[i % b.folders.length];
      const ext = i === 0 ? '.pdf' : i === 1 ? '.docx' : '.xlsx';
      const fileName = `${b.name}-dokumen-${i + 1}${ext}`;
      const relPath = path.join(b.name, targetFolder, fileName);
      const absPath = path.join(STORAGE_DIR, relPath);

      if (!fs.existsSync(absPath)) {
        const buf =
          ext === '.pdf'
            ? createSamplePdfBuffer(`${b.name} - ${fileName}`)
            : Buffer.from(`Dokumen sampel untuk ${b.name} / ${targetFolder} (${fileName})\n`, 'utf8');
        fs.writeFileSync(absPath, buf);
      }

      const stat = fs.statSync(absPath);
      files.push({
        id: `${b.name}-${targetFolder}-${fileName}`,
        name: fileName,
        folder: targetFolder,
        size: stat.size,
        uploadedAt: new Date().toISOString()
      });
    }

    return {
      name: b.name,
      functionDesc: b.functionDesc,
      folders: [...b.folders],
      files
    };
  });

  const initialMeta = { buckets };
  fs.writeFileSync(META_FILE, JSON.stringify(initialMeta, null, 2), 'utf8');
  return initialMeta;
}

let db = initStorageAndMetadata();

function saveMeta() {
  fs.writeFileSync(META_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function getBucketSize(bucket) {
  return (bucket.files || []).reduce((sum, f) => sum + (Number(f.size) || 0), 0);
}

app.use(express.json());
app.use(express.static(PUBLIC_DIR));

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const bucketName = sanitizeSegment(req.query.bucket || req.body.bucket);
      const folderName = sanitizeSegment(req.query.folder || req.body.folder || 'Umum');
      const bucket = db.buckets.find((b) => b.name === bucketName);
      if (!bucket) {
        return cb(new Error('Bucket tidak ditemukan'));
      }
      if (!bucket.folders.includes(folderName)) {
        bucket.folders.push(folderName);
      }
      const dest = path.join(STORAGE_DIR, bucket.name, folderName);
      fs.mkdirSync(dest, { recursive: true });
      cb(null, dest);
    },
    filename: (req, file, cb) => {
      const original = path.basename(file.originalname);
      const safeName = sanitizeSegment(original, 'file_upload.pdf');
      cb(null, safeName);
    }
  }),
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      return cb(new Error(`Format ${ext || 'tidak dikenal'} belum didukung`));
    }
    cb(null, true);
  }
});

// Daftar bucket
app.get('/api/buckets', (req, res) => {
  const totalBytes = db.buckets.reduce((acc, b) => acc + getBucketSize(b), 0);
  const list = db.buckets.map((b) => ({
    name: b.name,
    functionDesc: b.functionDesc || 'Penyimpanan dokumen akademik',
    folders: b.folders,
    fileCount: b.files.length,
    sizeBytes: getBucketSize(b)
  }));
  res.json({
    buckets: list,
    totalBytes,
    bucketCount: db.buckets.length
  });
});

// Detail satu bucket
app.get('/api/buckets/:name', (req, res) => {
  const bucketName = sanitizeSegment(req.params.name);
  const bucket = db.buckets.find((b) => b.name === bucketName);
  if (!bucket) {
    return res.status(404).json({ error: 'Bucket tidak ditemukan' });
  }
  const activeFolder = req.query.folder ? sanitizeSegment(req.query.folder) : '';
  const files = activeFolder
    ? bucket.files.filter((f) => f.folder === activeFolder)
    : bucket.files;

  res.json({
    name: bucket.name,
    functionDesc: bucket.functionDesc || 'Penyimpanan dokumen akademik',
    folders: bucket.folders,
    activeFolder,
    sizeBytes: getBucketSize(bucket),
    files
  });
});

// Buat bucket baru
app.post('/api/buckets', (req, res) => {
  const rawName = (req.body && req.body.name) || '';
  const name = sanitizeSegment(rawName.toLowerCase().replace(/\s+/g, '-'));
  const functionDesc = (req.body && req.body.functionDesc) || 'Penyimpanan dokumen tambahan';

  if (!name) {
    return res.status(400).json({ error: 'Nama bucket wajib diisi' });
  }
  if (db.buckets.some((b) => b.name === name)) {
    return res.status(409).json({ error: 'Nama bucket sudah ada' });
  }

  const defaultFolder = 'Umum';
  fs.mkdirSync(path.join(STORAGE_DIR, name, defaultFolder), { recursive: true });

  const newBucket = {
    name,
    functionDesc,
    folders: [defaultFolder],
    files: []
  };
  db.buckets.push(newBucket);
  saveMeta();

  res.status(201).json({ message: 'Bucket berhasil dibuat', bucket: newBucket });
});

// Hapus bucket
app.delete('/api/buckets/:name', (req, res) => {
  const bucketName = sanitizeSegment(req.params.name);
  const idx = db.buckets.findIndex((b) => b.name === bucketName);
  if (idx === -1) {
    return res.status(404).json({ error: 'Bucket tidak ditemukan' });
  }

  db.buckets.splice(idx, 1);
  saveMeta();

  const targetDir = path.join(STORAGE_DIR, bucketName);
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }

  res.json({ message: `Bucket ${bucketName} berhasil dihapus` });
});

// Buat folder dalam bucket
app.post('/api/buckets/:name/folders', (req, res) => {
  const bucketName = sanitizeSegment(req.params.name);
  const bucket = db.buckets.find((b) => b.name === bucketName);
  if (!bucket) {
    return res.status(404).json({ error: 'Bucket tidak ditemukan' });
  }

  const folderName = sanitizeSegment(req.body && req.body.folderName);
  if (!folderName) {
    return res.status(400).json({ error: 'Nama folder wajib diisi' });
  }
  if (bucket.folders.includes(folderName)) {
    return res.status(409).json({ error: 'Folder sudah ada di bucket ini' });
  }

  bucket.folders.push(folderName);
  fs.mkdirSync(path.join(STORAGE_DIR, bucketName, folderName), { recursive: true });
  saveMeta();

  res.status(201).json({ message: 'Folder berhasil dibuat', folders: bucket.folders });
});

// Hapus folder dalam bucket (beserta file di dalamnya)
app.delete('/api/buckets/:name/folders/:folderName', (req, res) => {
  const bucketName = sanitizeSegment(req.params.name);
  const folderName = sanitizeSegment(req.params.folderName);
  const bucket = db.buckets.find((b) => b.name === bucketName);

  if (!bucket) {
    return res.status(404).json({ error: 'Bucket tidak ditemukan' });
  }
  if (!bucket.folders.includes(folderName)) {
    return res.status(404).json({ error: 'Folder tidak ditemukan' });
  }

  bucket.folders = bucket.folders.filter((f) => f !== folderName);
  bucket.files = bucket.files.filter((file) => file.folder !== folderName);
  saveMeta();

  const folderPath = path.resolve(STORAGE_DIR, bucketName, folderName);
  if (folderPath.startsWith(path.resolve(STORAGE_DIR)) && fs.existsSync(folderPath)) {
    fs.rmSync(folderPath, { recursive: true, force: true });
  }

  res.json({ message: `Folder "${folderName}" berhasil dihapus` });
});

// Hapus satu file tertentu
app.delete('/api/buckets/:name/files', (req, res) => {
  const bucketName = sanitizeSegment(req.params.name);
  const folderName = sanitizeSegment(req.query.folder || (req.body && req.body.folder));
  const fileName = sanitizeSegment(req.query.fileName || (req.body && req.body.fileName));

  const bucket = db.buckets.find((b) => b.name === bucketName);
  if (!bucket) {
    return res.status(404).json({ error: 'Bucket tidak ditemukan' });
  }

  const beforeCount = bucket.files.length;
  bucket.files = bucket.files.filter(
    (f) => !(f.name === fileName && f.folder === folderName)
  );

  if (bucket.files.length === beforeCount) {
    return res.status(404).json({ error: 'File tidak ditemukan' });
  }

  saveMeta();

  const filePath = path.resolve(STORAGE_DIR, bucketName, folderName, fileName);
  if (filePath.startsWith(path.resolve(STORAGE_DIR)) && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }

  res.json({ message: `File "${fileName}" berhasil dihapus` });
});

// Unggah file
app.post('/api/upload', upload.array('files', 20), (req, res) => {
  const bucketName = sanitizeSegment(req.query.bucket || req.body.bucket);
  const folderName = sanitizeSegment(req.query.folder || req.body.folder || 'Umum');
  const bucket = db.buckets.find((b) => b.name === bucketName);

  if (!bucket) {
    return res.status(404).json({ error: 'Bucket tidak ditemukan' });
  }

  const uploadedItems = (req.files || []).map((f) => {
    const entry = {
      id: `${bucket.name}-${folderName}-${f.filename}-${Date.now()}`,
      name: f.filename,
      folder: folderName,
      size: f.size,
      uploadedAt: new Date().toISOString()
    };
    const existingIdx = bucket.files.findIndex(
      (item) => item.name === entry.name && item.folder === entry.folder
    );
    if (existingIdx >= 0) {
      bucket.files[existingIdx] = entry;
    } else {
      bucket.files.push(entry);
    }
    return entry;
  });

  saveMeta();
  res.status(201).json({
    message: `${uploadedItems.length} file berhasil diunggah ke ${bucket.name}/${folderName}`,
    files: uploadedItems
  });
});

// Pencarian file berdasarkan nama
app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const bucketFilter = req.query.bucket ? sanitizeSegment(req.query.bucket) : '';

  if (!q) {
    return res.json({ query: '', results: [] });
  }

  const results = [];
  for (const b of db.buckets) {
    if (bucketFilter && b.name !== bucketFilter) continue;
    for (const f of b.files) {
      if (f.name.toLowerCase().includes(q)) {
        results.push({
          ...f,
          bucket: b.name,
          url: `/files/${encodeURIComponent(b.name)}/${encodeURIComponent(f.folder)}/${encodeURIComponent(f.name)}`
        });
      }
    }
  }

  res.json({ query: q, results });
});

// Akses/unduh file tersimpan secara publik
app.get('/files/:bucket/:folder/:filename', (req, res) => {
  const bucketName = sanitizeSegment(req.params.bucket);
  const folderName = sanitizeSegment(req.params.folder);
  const fileName = sanitizeSegment(req.params.filename);
  const filePath = path.resolve(STORAGE_DIR, bucketName, folderName, fileName);

  if (!filePath.startsWith(path.resolve(STORAGE_DIR))) {
    return res.status(403).send('Akses ditolak');
  }
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('File tidak ditemukan');
  }
  res.sendFile(filePath);
});

app.use((err, req, res, next) => {
  res.status(400).json({ error: err.message || 'Terjadi kesalahan pada server' });
});

if (!IS_VERCEL) {
  app.listen(PORT, () => {
    console.log(`Bucket Storage berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
