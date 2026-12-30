export type NotebookPlaceItem = {
  id: string;
  district_th: string;
  name_th: string;
  category: string;
};

type NotebookProvinceEntry = {
  province_th: string;
  pcode: string;
  items: NotebookPlaceItem[];
};

type NotebookFile = {
  version: number;
  updated_at: string;
  provinces: Record<string, NotebookProvinceEntry>;
};

let cache: Promise<NotebookFile | null> | null = null;

function loadNotebook(): Promise<NotebookFile | null> {
  if (!cache) {
    const base = import.meta.env.BASE_URL || '/';
    const url = `${base.endsWith('/') ? base : `${base}/`}data/notebook-places.json`;
    cache = fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<NotebookFile>) : null))
      .catch(() => null);
  }
  return cache;
}

export async function fetchNotebookPlacesByProvince(slug: string): Promise<NotebookPlaceItem[]> {
  const data = await loadNotebook();
  return data?.provinces?.[slug]?.items ?? [];
}
