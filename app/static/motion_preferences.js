const storageKey = 'joinnow-reduce-motion';
const devicePreference = matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;
let reduceInBrowser = readPreference();

function readPreference() {
  try { return localStorage.getItem(storageKey) === '1'; }
  catch { return false; }
}

export function motionReduced() {
  return reduceInBrowser || devicePreference.matches;
}

export function scrollBehavior() {
  return motionReduced() ? 'instant' : 'smooth';
}

function applyPreference() {
  const reduced = motionReduced();
  root.toggleAttribute('data-reduced-motion', reduced);
  if (reduced) window.dispatchEvent(new Event('joinnow:reduce-motion'));
  const toggle = document.querySelector('#reduce-motion');
  if (toggle) {
    toggle.checked = reduceInBrowser;
    document.querySelector('#motion-status').textContent = devicePreference.matches && !reduceInBrowser
      ? '目前依裝置設定減少動畫。'
      : reduced ? '已減少動畫。' : '目前使用一般動畫。';
  }
}

devicePreference.addEventListener('change', applyPreference);
window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  reduceInBrowser = readPreference();
  applyPreference();
});
applyPreference();

export function showMotionSettings(modal) {
  modal('顯示設定', `<div class="motion-setting">
    <label for="reduce-motion"><input id="reduce-motion" type="checkbox" aria-describedby="motion-help"> 減少動畫</label>
    <p id="motion-help">關閉平滑捲動、卡片進場和視窗轉場效果。設定保存在這個瀏覽器，也會遵循裝置的減少動態效果設定。</p>
    <p id="motion-status" role="status"></p>
  </div>`);
  const toggle = document.querySelector('#reduce-motion');
  toggle.onchange = () => {
    reduceInBrowser = toggle.checked;
    try { localStorage.setItem(storageKey, reduceInBrowser ? '1' : '0'); }
    catch { /* The setting still applies to this page. */ }
    applyPreference();
  };
  applyPreference();
}
