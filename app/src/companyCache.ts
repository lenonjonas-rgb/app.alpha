const databaseName = "alpha-tec";
const storeName = "company-cache";

function openCacheDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB indisponível."));
      return;
    }
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName))
        request.result.createObjectStore(storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Falha ao abrir o IndexedDB."));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const database = await openCacheDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = run(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result as T);
      transaction.onerror = () => reject(transaction.error ?? request.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Gravação do cache cancelada."));
    });
  } finally {
    database.close();
  }
}

export async function readStoredCompanyCache(key: string): Promise<unknown> {
  return (await withStore<unknown>("readonly", (store) => store.get(key))) ?? null;
}

export async function writeStoredCompanyCache(key: string, value: unknown): Promise<void> {
  await withStore("readwrite", (store) => store.put(value, key));
}

export async function removeStoredCompanyCache(key: string): Promise<void> {
  await withStore("readwrite", (store) => store.delete(key));
}

export async function clearStoredCompanyCaches(): Promise<void> {
  await withStore("readwrite", (store) => store.clear());
}
