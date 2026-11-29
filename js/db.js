// Kleiner Wrapper um IndexedDB, den lokalen Speicher im Browser.
// Schema-Version erhöhen und in onupgradeneeded migrieren, wenn sich das Datenmodell ändert.
const DB_NAME = 'fitness';
const DB_VERSION = 1;

export const STORES = ['exercises', 'workouts', 'sets', 'dailyValues', 'settings'];

let dbPromise;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        if (e.oldVersion < 1) {
          db.createObjectStore('exercises', { keyPath: 'id' });
          db.createObjectStore('workouts', { keyPath: 'id' }).createIndex('date', 'date');
          const sets = db.createObjectStore('sets', { keyPath: 'id' });
          sets.createIndex('workoutId', 'workoutId');
          sets.createIndex('exerciseId', 'exerciseId');
          db.createObjectStore('dailyValues', { keyPath: ['date', 'metricKey'] });
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function done(t) {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function getAll(store) {
  const db = await openDb();
  const t = db.transaction(store);
  const r = t.objectStore(store).getAll();
  await done(t);
  return r.result;
}

export async function put(store, obj) {
  const db = await openDb();
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).put(obj);
  await done(t);
}

export async function del(store, key) {
  const db = await openDb();
  const t = db.transaction(store, 'readwrite');
  t.objectStore(store).delete(key);
  await done(t);
}

export async function replaceAll(data) {
  const db = await openDb();
  const t = db.transaction(STORES, 'readwrite');
  for (const s of STORES) {
    const os = t.objectStore(s);
    os.clear();
    for (const o of data[s] || []) os.put(o);
  }
  await done(t);
}
