import { readFileSync, writeFileSync } from 'node:fs';
import { quickActions, actionStatuses, visitsReadyForReview } from '../action-types.js';
import { quoteFileLimits, quoteHours, quoteFiles } from '../quote-data.js';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const destination = process.argv[2];
if (!destination) throw new Error('Indicá la ruta del HTML de salida.');

function replace(source, marker, value) {
  if (!source.includes(marker)) throw new Error('Revisá el punto de integración de la demo: ' + marker);
  return source.replace(marker, () => value);
}

let app = read('../public/app.js');
const adapter = [
  `const demoQuickActions = ${JSON.stringify(quickActions)};`,
  `const demoActionStatuses = ${JSON.stringify(actionStatuses)};`,
  visitsReadyForReview.toString(),
  `const quoteFileLimits = ${JSON.stringify(quoteFileLimits)};`,
  quoteHours.toString(),
  quoteFiles.toString(),
  read('./demo-data.js'),
].join('\n');
app = replace(app, 'const isDemo = false;', 'const isDemo = true;');
app = replace(app, 'const path = location.pathname;', `const route = new URL(location.hash.slice(1) || '/', 'https://demo.invalid');
const path = route.pathname;`);
const apiEnd = app.indexOf('\nfunction formData');
const apiStart = app.indexOf('async function api(');
if (apiStart < 0 || apiEnd <= apiStart) throw new Error('No se encontró el acceso al servidor.');
app = app.slice(0, apiStart) + 'const api = demoApi;\n' + app.slice(apiEnd);
app = app.replaceAll('location.hash', 'route.hash').replace('new URL(route.hash.slice(1)', 'new URL(location.hash.slice(1)');
app = app.replaceAll('new URLSearchParams(location.search)', 'route.searchParams');
app = app.replaceAll('href="/', 'href="#/');
for (const value of ['list', 'create', 'backPath']) app = app.replaceAll('href="${' + value + '}', 'href="#${' + value + '}');
app = app.replaceAll("location.assign('/", "location.assign('#/");
app = app.replace("const openProfileHome = destination => location.replace(destination);", "const openProfileHome = destination => location.replace('#' + destination);");
app = replace(app, "return '/casos/' + caseId", "return '#/casos/' + caseId");
app = replace(app, "const visitHref = visit => '/casos/'", "const visitHref = visit => '#/casos/'");
app = replace(app, 'nav.querySelector(`a[href="', 'nav.querySelector(`a[href="#');
app = replace(app, 'start().catch(error => {', adapter + `\nwindow.addEventListener('hashchange', () => location.reload());\nstart().catch(error => {`);

const authPhoto = readFileSync(new URL('../public/ingreso-industrial.webp', import.meta.url)).toString('base64');
const css = replace(read('../public/style.css'), 'url("/ingreso-industrial.webp")', 'url("data:image/webp;base64,' + authPhoto + '")');

let html = read('../public/index.html').replaceAll('href="/', 'href="#/');
html = replace(html, '<link rel="stylesheet" href="#/style.css">', '<style>\n' + css + `
.demo-banner{padding:12px 22px;background:#edf6f3;color:#214b45;border-bottom:1px solid #d7e8e3;font-size:13px}
</style>`);
html = replace(html, '  <script type="module" src="/app.js"></script>\n', '');
html = replace(html, '<div class="workspace"><main', '<div class="workspace"><div class="demo-banner"><strong>Demo de oficina y agenda</strong> · Datos ficticios. Los cambios se guardan en esta pestaña.</div><main');
html = replace(html, '</body>', '<script>\n' + app.replaceAll('</script', '<\\/script') + '\n</script>\n</body>');
writeFileSync(destination, html);
