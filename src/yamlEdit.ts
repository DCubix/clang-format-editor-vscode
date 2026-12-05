import { parseAllDocuments, parseDocument, Document, isMap, isCollection } from 'yaml';

export type Path = (string | number)[];

// Returns the documents in the text. An empty text gives one empty document.
function docs(text: string): Document[] {
  const all = parseAllDocuments(text) as Document[];
  return all.length ? all : [parseDocument(text)];
}

/** Values of the first YAML document as plain JS, plus the number of documents. */
export function readConfig(text: string): { value: unknown; docCount: number; errors: string[] } {
  const all = docs(text);
  return {
    value: all[0].toJS() ?? {},
    docCount: all.length,
    errors: all.flatMap((d) => d.errors.map((e) => e.message)),
  };
}

/**
 * Sets `path` to `value` in the first document, or removes it when `value` is undefined.
 * Comments and key order are kept. Maps left empty by a removal are removed too.
 */
export function setValue(text: string, path: Path, value: unknown): string {
  const all = docs(text);
  const doc = all[0];
  if (doc.errors.length) throw new Error(doc.errors[0].message);
  if (value === undefined) {
    doc.deleteIn(path);
    for (let i = path.length - 1; i > 0; i--) {
      const parent = doc.getIn(path.slice(0, i));
      if (isMap(parent) && parent.items.length === 0) doc.deleteIn(path.slice(0, i));
      else break;
    }
  } else if (doc.contents === null) {
    doc.contents = doc.createNode({}) as any;
    doc.setIn(path, value);
  } else {
    // A scalar where a map is needed (e.g. "AlignConsecutiveMacros: Consecutive") is replaced by the map.
    for (let i = 1; i < path.length; i++) {
      const v = doc.getIn(path.slice(0, i));
      if (v !== undefined && !isCollection(v)) {
        doc.deleteIn(path.slice(0, i));
        break;
      }
    }
    doc.setIn(path, value);
  }
  return all.map((d) => d.toString()).join('');
}
