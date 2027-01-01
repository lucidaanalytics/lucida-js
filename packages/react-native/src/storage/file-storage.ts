import type { AsyncStorageLike } from "../adapters.js";

/** The slice of expo-file-system (legacy API) used. */
export interface FileIo {
  readAsStringAsync(uri: string): Promise<string>;
  writeAsStringAsync(uri: string, contents: string): Promise<void>;
  deleteAsync(uri: string, opts?: { idempotent?: boolean }): Promise<void>;
  makeDirectoryAsync(uri: string, opts?: { intermediates?: boolean }): Promise<void>;
  readDirectoryAsync(uri: string): Promise<string[]>;
}

/** The slice of the expo-file-system 54+ `File` / `Directory` classes used. */
export interface ModernFs {
  File: new (uri: string) => {
    exists: boolean;
    create(o: { intermediates: boolean; overwrite: boolean }): void;
    write(contents: string): unknown;
    text(): Promise<string>;
    delete(): void;
  };
  Directory: new (uri: string) => {
    create(o: { intermediates: boolean; idempotent: boolean }): void;
    list(): Array<{ name: string }>;
  };
}

/** SDK 54+ removed the function API from the `expo-file-system` root (it throws); this adapts the classes to `FileIo`. */
export function modernFileIo({ File, Directory }: ModernFs): FileIo {
  return {
    readAsStringAsync: async (uri) => new File(uri).text(),
    writeAsStringAsync: async (uri, contents) => {
      const f = new File(uri);
      if (!f.exists) f.create({ intermediates: true, overwrite: true });
      await f.write(contents);
    },
    deleteAsync: async (uri) => {
      const f = new File(uri);
      if (f.exists) f.delete();
    },
    makeDirectoryAsync: async (uri) => new Directory(uri).create({ intermediates: true, idempotent: true }),
    readDirectoryAsync: async (uri) => new Directory(uri).list().map((e) => e.name),
  };
}

const enc = (k: string): string => encodeURIComponent(k);

export function fileStorage(fs: FileIo, dir: string): AsyncStorageLike {
  const ready = fs.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
  const read = (k: string): Promise<string | null> => ready.then(() => fs.readAsStringAsync(dir + enc(k))).catch(() => null);
  return {
    multiGet: (keys) => Promise.all(keys.map(async (k) => [k, await read(k)] as const)),
    setItem: async (k, v) => (await ready, fs.writeAsStringAsync(dir + enc(k), v)),
    removeItem: async (k) => (await ready, fs.deleteAsync(dir + enc(k), { idempotent: true })),
    getAllKeys: async () => (await ready, (await fs.readDirectoryAsync(dir)).map(decodeURIComponent)),
  };
}
