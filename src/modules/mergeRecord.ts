/** Backed by the "mergedRecord" pref in the plugin. */
export interface Storage {
  get(): string;
  set(v: string): void;
}

type RecordMap = Record<string, string>; // "<libraryID>/<parentKey>" -> attachmentKey

export class MergeRecord {
  constructor(private storage: Storage) {}

  private read(): RecordMap {
    try {
      const v = JSON.parse(this.storage.get());
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch {
      return {};
    }
  }

  private write(map: RecordMap): void {
    this.storage.set(JSON.stringify(map));
  }

  isMerged(libraryID: number, parentKey: string): boolean {
    return `${libraryID}/${parentKey}` in this.read();
  }

  isMergedOutput(libraryID: number, attachmentKey: string): boolean {
    const prefix = `${libraryID}/`;
    return Object.entries(this.read()).some(
      ([k, v]) => k.startsWith(prefix) && v === attachmentKey,
    );
  }

  mark(libraryID: number, parentKey: string, attachmentKey: string): void {
    const map = this.read();
    map[`${libraryID}/${parentKey}`] = attachmentKey;
    this.write(map);
  }

  forget(libraryID: number, parentKey: string): void {
    const map = this.read();
    delete map[`${libraryID}/${parentKey}`];
    this.write(map);
  }
}
