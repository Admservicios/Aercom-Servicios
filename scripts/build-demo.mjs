import { readFileSync, writeFileSync } from 'node:fs';
import { actionViews, quickActions, actionStatuses, visitsReadyForReview, reopenStatuses, reopenActionChange } from '../action-types.js';
import { quoteFileLimits, quoteHours, quoteFiles } from '../quote-data.js';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const dataUrl = (name, type) => 'data:' + type + ';base64,' + readFileSync(new URL('../public/' + name, import.meta.url)).toString('base64');
const demoLinks = source => source.replaceAll('href="/icons.svg#', 'href="#').replaceAll('href="/', 'href="#/');
const logo = dataUrl('aercom-logo.png', 'image/png');
const inlineLogo = source => source.replaceAll('src="/aercom-logo.png"', 'src="' + logo + '"');
const destination = process.argv[2];
if (!destination) throw new Error('Indicá la ruta del HTML de salida.');
const revision = read('./demo-revision.txt').trim();
if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Guardá el SHA completo en scripts/demo-revision.txt.');

function replace(source, marker, value) {
  if (!source.includes(marker)) throw new Error('Revisá el punto de integración de la demo: ' + marker);
  return source.replace(marker, () => value);
}

let app = read('../public/app.js');
app = app.replace(/^import \{[^\n]+\} from '\.\/(workflow-model|workbook-exports|workflow-forms|case-pdf)\.js';/gm,
  (_, module) => read('../public/' + module + '.js').replace(/^import [^\n]+\n/gm, '').replace(/^export /gm, ''));
const adapter = [
  `const demoActionViews = ${JSON.stringify(actionViews)};`,
  `const demoQuickActions = ${JSON.stringify(quickActions)};`,
  `const demoActionStatuses = ${JSON.stringify(actionStatuses)};`,
  `const demoReopenStatuses = ${JSON.stringify(reopenStatuses)};`,
  reopenActionChange.toString(),
  visitsReadyForReview.toString(),
  `const quoteFileLimits = ${JSON.stringify(quoteFileLimits)};`,
  quoteHours.toString(),
  quoteFiles.toString(),
  read('./demo-data.js'),
].join('\n');
app = replace(app, 'const isDemo = false;', 'const isDemo = true;');
app = replace(app, 'const pageLocation = location;', "const pageLocation = new URL(location.hash.slice(1) || '/', 'https://demo.invalid');");
const apiEnd = app.indexOf('\nfunction formData');
const apiStart = app.indexOf('async function api(');
if (apiStart < 0 || apiEnd <= apiStart) throw new Error('No se encontró el acceso al servidor.');
app = app.slice(0, apiStart) + 'const api = demoApi;\n' + app.slice(apiEnd);
app = inlineLogo(demoLinks(app));
for (const value of ['list', 'create', 'backPath']) app = app.replaceAll('href="${' + value + '}', 'href="#${' + value + '}');
app = app.replaceAll("location.assign('/", "location.assign('#/");
app = app.replace("const openProfileHome = destination => location.replace(destination);", "const openProfileHome = destination => location.replace('#' + destination);");
app = replace(app, "return '/casos/' + caseId", "return '#/casos/' + caseId");
app = replace(app, "const visitHref = visit => '/casos/'", "const visitHref = visit => '#/casos/'");
app = replace(app, 'nav.querySelector(`a[href="', 'nav.querySelector(`a[href="#');
app = replace(app, 'start().catch(error => {', adapter + `\nwindow.addEventListener('hashchange', event => {
  if (casePageDrafts && !casePageDrafts.allow()) {
    history.replaceState(history.state, '', event.oldURL);
    return;
  }
  casePageDrafts?.release();
  location.reload();
});
start().catch(error => {`);

const url = value => 'url("' + value + '")';
let css = replace(read('../public/style.css'), url('/ingreso-industrial.webp'), url(dataUrl('ingreso-industrial.webp', 'image/webp')));
css = replace(css, url('/fonts/inter-latin.woff2'), url(dataUrl('fonts/inter-latin.woff2', 'font/woff2')));
const icons = replace(read('../public/icons.svg').trim(), '<svg ', '<svg class="icon-symbols" aria-hidden="true" ');
const licenses = [read('../public/fonts/OFL.txt'), read('../public/LUCIDE-LICENSE.txt')].join('\n');

let html = inlineLogo(demoLinks(read('../public/index.html')));
html = replace(html, '<link rel="stylesheet" href="#/style.css">', '<style>\n/*\n' + licenses + '*/\n' + css + `
.demo-banner{padding:12px 22px;background:var(--selection);color:var(--ink);border-bottom:1px solid var(--line);font-size:13px}
</style>`);
html = replace(html, '  <script type="module" src="/app.js"></script>\n', '');
html = replace(html, '<body>', '<body>\n' + icons);
const revisionLink = `<a data-demo-revision="${revision}" href="https://github.com/Admservicios/Aercom-Servicios/commit/${revision}">Revisión <code>${revision.slice(0,7)}</code></a>`;
html = replace(html, '<div class="workspace"><main', `<div class="workspace"><div class="demo-banner"><strong>Demo de oficina y agenda</strong> · Datos ficticios. Los cambios se guardan en esta pestaña. · ${revisionLink}</div><main`);
html = replace(html, '</body>', '<script>\n' + app.replaceAll('</script', '<\\/script') + '\n</script>\n</body>');
writeFileSync(destination, html);
