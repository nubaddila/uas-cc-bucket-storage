const state = {
  activeBucket: 'bucket-akademik',
  activeFolder: '',
  searchQuery: ''
};

const bucketListEl = document.getElementById('bucketList');
const totalUsageEl = document.getElementById('totalUsage');
const activeBucketTitleEl = document.getElementById('activeBucketTitle');
const activeBucketDescEl = document.getElementById('activeBucketDesc');
const folderChipsEl = document.getElementById('folderChips');
const dropZoneEl = document.getElementById('dropZone');
const dropZoneTextEl = document.getElementById('dropZoneText');
const statusBannerEl = document.getElementById('statusBanner');
const contentAreaEl = document.getElementById('contentArea');
const searchInputEl = document.getElementById('searchInput');
const fileInputEl = document.getElementById('fileInput');
const btnDeleteFolderEl = document.getElementById('btnDeleteFolder');

function showStatus(message, isError = false) {
  statusBannerEl.classList.remove('hidden');
  statusBannerEl.textContent = message;
  statusBannerEl.style.background = isError ? '#fef3f2' : '';
  statusBannerEl.style.borderColor = isError ? '#fecdca' : '';
  statusBannerEl.style.color = isError ? '#b42318' : '';
}

function hideStatus() {
  statusBannerEl.classList.add('hidden');
  statusBannerEl.textContent = '';
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function fetchBuckets() {
  const res = await fetch('/api/buckets');
  const data = await res.json();

  if (!data.buckets.some((b) => b.name === state.activeBucket)) {
    state.activeBucket = data.buckets[0] ? data.buckets[0].name : '';
    state.activeFolder = '';
  }

  bucketListEl.innerHTML = '';
  data.buckets.forEach((b) => {
    const btn = document.createElement('button');
    btn.className = `bucket-item ${b.name === state.activeBucket ? 'active' : ''}`;
    btn.innerHTML = `
      <span>${b.name}</span>
      <span class="bucket-meta">${b.fileCount} file · ${formatBytes(b.sizeBytes)}</span>
    `;
    btn.onclick = () => {
      state.activeBucket = b.name;
      state.activeFolder = '';
      hideStatus();
      refreshAll();
    };
    bucketListEl.appendChild(btn);
  });

  totalUsageEl.textContent = `Total terpakai: ${formatBytes(data.totalBytes)} di ${data.bucketCount} bucket`;
}

async function fetchBucketDetail() {
  if (!state.activeBucket) {
    activeBucketTitleEl.textContent = 'Tidak ada bucket';
    activeBucketDescEl.textContent = 'Buat bucket baru untuk mulai menyimpan data';
    folderChipsEl.innerHTML = '';
    btnDeleteFolderEl.classList.add('hidden');
    contentAreaEl.innerHTML = '<div class="empty-state">Belum ada bucket tersedia.</div>';
    return;
  }

  const params = new URLSearchParams();
  if (state.activeFolder) params.set('folder', state.activeFolder);

  const res = await fetch(`/api/buckets/${encodeURIComponent(state.activeBucket)}?${params.toString()}`);
  const detail = await res.json();

  if (state.activeFolder && !detail.folders.includes(state.activeFolder)) {
    state.activeFolder = '';
  }

  activeBucketTitleEl.textContent = detail.name;
  activeBucketDescEl.textContent = detail.functionDesc;

  const targetPath = state.activeFolder ? `${detail.name}/${state.activeFolder}/` : `${detail.name}/`;
  dropZoneTextEl.textContent = `Seret file ke sini untuk mengunggah ke ${targetPath}`;

  // Tombol hapus folder muncul jika sedang memilih folder spesifik
  if (state.activeFolder) {
    btnDeleteFolderEl.classList.remove('hidden');
    btnDeleteFolderEl.textContent = `Hapus folder (${state.activeFolder})`;
  } else {
    btnDeleteFolderEl.classList.add('hidden');
  }

  folderChipsEl.innerHTML = '';
  const allChip = document.createElement('button');
  allChip.className = `chip ${state.activeFolder === '' ? 'active' : ''}`;
  allChip.textContent = 'Semua Folder';
  allChip.onclick = () => {
    state.activeFolder = '';
    fetchBucketDetail();
  };
  folderChipsEl.appendChild(allChip);

  detail.folders.forEach((folder) => {
    const chip = document.createElement('button');
    chip.className = `chip ${state.activeFolder === folder ? 'active' : ''}`;
    chip.textContent = folder;
    chip.onclick = () => {
      state.activeFolder = folder;
      fetchBucketDetail();
    };
    folderChipsEl.appendChild(chip);
  });

  if (state.searchQuery) return;

  renderFilesTable(
    detail.files.map((f) => ({
      ...f,
      bucket: detail.name,
      url: `/files/${encodeURIComponent(detail.name)}/${encodeURIComponent(f.folder)}/${encodeURIComponent(f.name)}`
    })),
    false
  );
}

async function runSearch(query) {
  state.searchQuery = query.trim();
  if (!state.searchQuery) {
    hideStatus();
    fetchBucketDetail();
    return;
  }

  const res = await fetch(`/api/search?q=${encodeURIComponent(state.searchQuery)}`);
  const data = await res.json();

  showStatus(`Hasil pencarian untuk "${data.query}": ${data.results.length} file ditemukan`);
  renderFilesTable(data.results, true);
}

function renderFilesTable(files, showBucketCol) {
  if (!files.length) {
    contentAreaEl.innerHTML = '<div class="empty-state">Tidak ada file pada tampilan ini. Unggah file atau buat folder baru.</div>';
    return;
  }

  const rows = files
    .map(
      (f) => `
      <tr>
        <td><a class="file-link" href="${f.url}" target="_blank" rel="noopener">${f.name}</a></td>
        ${showBucketCol ? `<td>${f.bucket}</td>` : ''}
        <td>${f.folder}</td>
        <td>${formatBytes(f.size)}</td>
        <td>
          <button
            class="btn-danger-soft btn-sm"
            onclick="deleteFile('${encodeURIComponent(f.bucket)}', '${encodeURIComponent(f.folder)}', '${encodeURIComponent(f.name)}')"
          >
            Hapus
          </button>
        </td>
      </tr>
    `
    )
    .join('');

  contentAreaEl.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Nama File</th>
          ${showBucketCol ? '<th>Bucket</th>' : ''}
          <th>Folder</th>
          <th>Ukuran</th>
          <th>Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

async function deleteFile(encBucket, encFolder, encFileName) {
  const fileName = decodeURIComponent(encFileName);
  const folder = decodeURIComponent(encFolder);
  const bucket = decodeURIComponent(encBucket);

  const ok = confirm(`Hapus file "${fileName}" dari ${bucket}/${folder}?`);
  if (!ok) return;

  const qs = new URLSearchParams({ folder, fileName });
  const res = await fetch(`/api/buckets/${encBucket}/files?${qs.toString()}`, {
    method: 'DELETE'
  });
  const data = await res.json();

  if (!res.ok) {
    showStatus(data.error || 'Gagal menghapus file', true);
    return;
  }

  showStatus(data.message);
  await refreshAll();
  if (state.searchQuery) {
    await runSearch(state.searchQuery);
  }
}

async function uploadFiles(fileList) {
  if (!fileList || !fileList.length) return;
  if (!state.activeBucket) {
    showStatus('Pilih atau buat bucket terlebih dahulu.', true);
    return;
  }

  const targetFolder = state.activeFolder || 'Umum';
  const formData = new FormData();
  for (const file of fileList) {
    formData.append('files', file);
  }

  showStatus(`Mengunggah ${fileList.length} file ke ${state.activeBucket}/${targetFolder}...`);

  try {
    const url = `/api/upload?bucket=${encodeURIComponent(state.activeBucket)}&folder=${encodeURIComponent(targetFolder)}`;
    const res = await fetch(url, { method: 'POST', body: formData });
    const result = await res.json();

    if (!res.ok) {
      showStatus(result.error || 'Gagal mengunggah file', true);
      return;
    }

    showStatus(result.message);
    await refreshAll();
  } catch (err) {
    showStatus(`Kesalahan saat mengunggah: ${err.message}`, true);
  }
}

document.getElementById('btnCreateBucket').onclick = async () => {
  const name = prompt('Masukkan nama bucket baru (contoh: bucket-riset):');
  if (!name) return;
  const functionDesc =
    prompt('Masukkan fungsi bucket:', 'Penyimpanan dokumen tambahan') || 'Penyimpanan dokumen tambahan';

  const res = await fetch('/api/buckets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, functionDesc })
  });
  const data = await res.json();
  if (!res.ok) {
    showStatus(data.error || 'Gagal membuat bucket', true);
    return;
  }
  state.activeBucket = data.bucket.name;
  state.activeFolder = '';
  showStatus(data.message);
  await refreshAll();
};

document.getElementById('btnNewFolder').onclick = async () => {
  if (!state.activeBucket) return;
  const folderName = prompt(`Masukkan nama folder baru di ${state.activeBucket}:`);
  if (!folderName) return;

  const res = await fetch(`/api/buckets/${encodeURIComponent(state.activeBucket)}/folders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderName })
  });
  const data = await res.json();
  if (!res.ok) {
    showStatus(data.error || 'Gagal membuat folder', true);
    return;
  }
  state.activeFolder = folderName.trim();
  showStatus(data.message);
  await fetchBucketDetail();
};

btnDeleteFolderEl.onclick = async () => {
  if (!state.activeBucket || !state.activeFolder) return;
  const targetFolder = state.activeFolder;
  const ok = confirm(`Hapus folder "${targetFolder}" beserta semua file di dalamnya?`);
  if (!ok) return;

  const res = await fetch(
    `/api/buckets/${encodeURIComponent(state.activeBucket)}/folders/${encodeURIComponent(targetFolder)}`,
    { method: 'DELETE' }
  );
  const data = await res.json();
  if (!res.ok) {
    showStatus(data.error || 'Gagal menghapus folder', true);
    return;
  }
  state.activeFolder = '';
  showStatus(data.message);
  await refreshAll();
};

document.getElementById('btnUploadFile').onclick = () => fileInputEl.click();
fileInputEl.onchange = () => {
  uploadFiles(fileInputEl.files);
  fileInputEl.value = '';
};

document.getElementById('btnDeleteBucket').onclick = async () => {
  if (!state.activeBucket) return;
  const ok = confirm(`Yakin ingin menghapus bucket "${state.activeBucket}" beserta isinya?`);
  if (!ok) return;

  const res = await fetch(`/api/buckets/${encodeURIComponent(state.activeBucket)}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) {
    showStatus(data.error || 'Gagal menghapus bucket', true);
    return;
  }
  state.activeFolder = '';
  showStatus(data.message);
  await refreshAll();
};

// Cegah browser membuka file jika di-drop di luar dropzone
['dragenter', 'dragover', 'drop'].forEach((eventName) => {
  window.addEventListener(eventName, (e) => {
    e.preventDefault();
  });
});

['dragenter', 'dragover'].forEach((eventName) => {
  dropZoneEl.addEventListener(eventName, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropZoneEl.classList.add('dragover');
  });
});

['dragleave', 'drop'].forEach((eventName) => {
  dropZoneEl.addEventListener(eventName, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropZoneEl.classList.remove('dragover');
  });
});

dropZoneEl.addEventListener('drop', (e) => {
  const files = e.dataTransfer && e.dataTransfer.files;
  if (files && files.length) {
    uploadFiles(files);
  }
});

searchInputEl.addEventListener('input', (e) => runSearch(e.target.value));

async function refreshAll() {
  await fetchBuckets();
  await fetchBucketDetail();
}

refreshAll();