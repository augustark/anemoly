// The deploy workflow replaces "dev" with the commit id, so every release gets its own complete cache.
const RELEASE = 'dev';
const CACHE_PREFIX = 'anemoly-';
const CACHE = CACHE_PREFIX + RELEASE;

const FILES = [
  './', 'style.css', 'BricolageGrotesque-Variable.ttf', 'BricolageGrotesque-licence.txt', 'Satoshi-Variable.woff2', 'Satoshi-licence.txt',
  'sheet.js', 'menu.js', 'pickers.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'app.js', 'tabbar.js', 'backup.js', 'charts.js', 'chartspage.js', 'daylines.js', 'decisions.js', 'decisionspage.js',
  'due.js', 'duepage.js', 'protect.js', 'store.js', 'trackers.js', 'ui.js', 'workout.js', 'workoutpage.js',
  'workoutactions.js', 'planspage.js', 'trainingpage.js', 'rest.js', 'compare.js', 'sleep.js',
  'conditions.js', 'conditionspage.js', 'facts.js', 'trackerpage.js', 'programpage.js',
  'sleeppage.js', 'sleeptimer.js', 'feelings.js', 'feelingpanel.js', 'feelingspage.js',
  'calendar.js', 'calendarpage.js', 'calendardate.js', 'calendarday.js', 'events.js', 'money.js', 'moneypage.js', 'moneysheet.js', 'categories.js', 'ledger.js', 'balances.js',
  'people.js', 'peoplepicker.js', 'peoplepage.js', 'namespanel.js', 'units.js', 'unitspanel.js', 'weightpage.js',
  'measurements.js', 'measurementspage.js', 'readingsheet.js', 'timer.js', 'fasting.js', 'fasttimer.js', 'fastingpage.js',
  'interests.js', 'sessiontimer.js', 'interestpage.js', 'habits.js', 'habitactions.js', 'habitpage.js', 'habitparts.js', 'smallpages.js',
  'routines.js', 'routinepage.js', 'passages.js',
  'daydetails.js', 'daypanel.js', 'journal.js', 'journalpage.js', 'findings.js', 'findingspage.js', 'insights.js', 'notes.js', 'noteblocks.js', 'noteeditor.js', 'capture.js', 'notespage.js', 'todaypage.js', 'logpage.js', 'daily.js', 'livecard.js', 'trackerparts.js', 'settingspanel.js', 'backuppanel.js', 'appearance.js', 'allnotes.js', 'noterow.js', 'aboutnotes.js', 'notebook.js', 'notepage.js', 'projects.js', 'projectspage.js', 'photos.js', 'photosection.js', 'photofile.js',
];

// No skipWaiting: a new release takes over once the app is fully closed, so old and new modules never mix.
self.addEventListener('install', (event) => {
  const fresh = FILES.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)));
});

// Other sites on the same github.io address share this cache storage, so only our own caches are cleared.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(
    names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE).map((name) => caches.delete(name)))));
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(caches.open(CACHE)
    .then((cache) => cache.match(event.request, { ignoreSearch: true }))
    .then((cached) => cached ?? fetch(event.request)));
});
