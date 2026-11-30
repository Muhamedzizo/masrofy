const manifestUrl = new URL('latest.json', window.location.href);
manifestUrl.searchParams.set('v', Date.now().toString());

fetch(manifestUrl, { cache: 'no-store' })
  .then((response) => {
    if (!response.ok) throw new Error('تعذر تحميل بيان الإصدار');
    return response.json();
  })
  .then((release) => {
    if (!release || typeof release.version !== 'string' || !Number.isInteger(release.versionCode) || typeof release.downloadUrl !== 'string') return;
    const safeUrl = new URL(release.downloadUrl);
    if (safeUrl.protocol !== 'https:') return;
    const button = document.querySelector('#download-button');
    if (button) button.href = safeUrl.href;
    const caption = document.querySelector('#download-caption');
    if (caption) caption.textContent = `ملف Android APK · الإصدار ${release.version}`;
    const version = document.querySelector('#version-name');
    if (version) version.innerHTML = `مصروفي <span>${escapeText(release.version)}</span>`;
    const notes = document.querySelector('#release-notes');
    if (notes && typeof release.releaseNotes === 'string') notes.textContent = release.releaseNotes;
    const build = document.querySelector('#build-number');
    if (build) build.textContent = `Android · build ${release.versionCode}`;
  })
  .catch(() => {
    const caption = document.querySelector('#download-caption');
    if (caption) caption.textContent = 'ملف Android APK · أحدث إصدار';
  });

function escapeText(value) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
