// Kleiner Wrapper um IndexedDB, den lokalen Speicher im Browser.
// Schema-Version erhöhen und in onupgradeneeded migrieren, wenn sich das Datenmodell ändert.
const DB_NAME = 'fitness';
const DB_VERSION = 4;

export const STORES = ['exercises', 'workouts', 'sets', 'dailyValues', 'settings', 'templates', 'meals', 'foods', 'savedMeals'];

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
        if (e.oldVersion < 2) {
          // Trainings-Vorlagen wie „Ganzkörper“: Name + feste Übungsliste
          db.createObjectStore('templates', { keyPath: 'id' });
        }
        if (e.oldVersion < 3) {
          // Ernährung: Mahlzeiten (mit Einträgen) und „Meine Lebensmittel“ (Werte pro 100 g)
          db.createObjectStore('meals', { keyPath: 'id' }).createIndex('date', 'date');
          db.createObjectStore('foods', { keyPath: 'id' });
        }
        if (e.oldVersion < 4) {
          // Gespeicherte Mahlzeiten zum schnellen Wiedereintragen
          db.createObjectStore('savedMeals', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      // Eine ältere Version der App ist noch offen und hält die Datenbank fest.
      req.onblocked = () => reject(new Error('Die App ist noch in einem anderen Fenster offen. Bitte die App ganz schließen und neu öffnen.'));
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
