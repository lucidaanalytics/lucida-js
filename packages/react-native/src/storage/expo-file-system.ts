// Subpath `@lucida-analytics/react-native/storage/expo-file-system` (optional peer: expo-file-system).
import * as FS from "expo-file-system";
import { Platform } from "react-native";
import type { AsyncStorageLike } from "../adapters.js";
import { fileStorage, modernFileIo } from "./file-storage.js";
import type { FileIo, ModernFs } from "./file-storage.js";

type Root = Partial<ModernFs> & {
  Paths?: { document: { uri: string }; cache: { uri: string } };
  documentDirectory?: string;
  cacheDirectory?: string;
};

/**
 * One file per key under `dir` (default: `lucida/` in the app document directory; on Apple TV, which cannot write
 * there, in the cache directory, which the system may purge).
 */
export function expoFileSystemStorage(opts: { dir?: string; fs?: FileIo } = {}): AsyncStorageLike {
  const root = FS as unknown as Root;
  const tvos = !!Platform.isTV && Platform.OS === "ios";
  const fs = opts.fs ?? (root.File ? modernFileIo(root as ModernFs) : (FS as unknown as FileIo));
  const base = (): string => {
    const uri = root.Paths ? root.Paths[tvos ? "cache" : "document"].uri : root[tvos ? "cacheDirectory" : "documentDirectory"];
    return `${(uri ?? "").replace(/\/?$/, "/")}lucida/`;
  };
  return fileStorage(fs, opts.dir ?? base());
}
