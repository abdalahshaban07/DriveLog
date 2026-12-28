import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { reloadOnceOnStaleChunk } from './app/core/error-handler';
import { greetBridge } from './app/core/platform';

greetBridge();

bootstrapApplication(App, appConfig).catch((err) => {
  console.error(err);
  // A deploy that removed the chunks this tab still asks for: reload once and come back clean.
  if (reloadOnceOnStaleChunk(err)) {
    return;
  }
  showBootFailure();
});

/** Never leave an empty shell behind when the app cannot start at all. */
function showBootFailure(): void {
  const root = document.querySelector('app-root');
  if (!root || root.children.length > 0) {
    return;
  }
  const ar = (navigator.language || 'ar').toLowerCase().startsWith('ar');
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText =
    'max-width:32rem;margin:18vh auto 0;padding:24px;text-align:center;color:#1a1814';
  const title = document.createElement('p');
  title.style.cssText = 'margin:0 0 8px;font-size:1.25rem;font-weight:700';
  title.textContent = ar ? 'التطبيق ما فتحش' : 'The app did not start';
  const hint = document.createElement('p');
  hint.style.cssText = 'margin:0 0 18px;color:#5e564b';
  hint.textContent = ar
    ? 'اقفل الصفحة وافتحها تاني. لو لسه واقف كده، امسح بيانات الموقع وجرّب.'
    : 'Close and reopen this page. If it stays like this, clear the site data and try again.';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = ar ? 'تحديث' : 'Reload';
  button.style.cssText =
    'padding:12px 22px;border:0;border-radius:12px;background:#e8a317;color:#1a1814;font:inherit;font-weight:600';
  button.addEventListener('click', () => location.reload());
  box.append(title, hint, button);
  root.append(box);
}
