let releaseVersion = '';
let apkSizeMb = '';
function renderCaption() {
  const caption = document.querySelector('#download-caption');
  if (caption && releaseVersion) caption.textContent = `ملف Android APK · الإصدار ${releaseVersion}${apkSizeMb ? ` · ${Number(apkSizeMb).toLocaleString("ar-EG")} ميجا` : ''}`;
}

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
    releaseVersion = release.version;
    renderCaption();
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

// Real download counter: sum of GitHub release download counts (no made-up numbers).
// Shown only when the real total is at least COUNTER_MIN; hidden if the API fails.
const COUNTER_MIN = 20;
fetch('https://api.github.com/repos/Muhamedzizo/masrofy/releases?per_page=100', { headers: { Accept: 'application/vnd.github+json' } })
  .then((response) => {
    if (!response.ok) throw new Error('releases unavailable');
    return response.json();
  })
  .then((releases) => {
    if (!Array.isArray(releases)) return;
    const published = releases.filter((r) => r && !r.draft);
    let total = 0;
    published.forEach((r) => (r.assets || []).forEach((a) => {
      if (a && /\.apk$/i.test(a.name) && Number.isFinite(a.download_count)) total += a.download_count;
    }));
    if (total >= COUNTER_MIN) {
      const chip = document.querySelector('#download-count');
      const num = document.querySelector('#download-count-num');
      if (chip && num) { num.textContent = total.toLocaleString('ar-EG'); chip.hidden = false; }
    }
    const latestApk = published[0] && (published[0].assets || []).find((a) => /\.apk$/i.test(a.name));
    if (latestApk && Number.isFinite(latestApk.size)) {
      apkSizeMb = String(Math.round(latestApk.size / 1048576));
      renderCaption();
    }
  })
  .catch(() => {});
