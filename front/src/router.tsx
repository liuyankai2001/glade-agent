import { useMemo, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router";
import { categories, type Category } from "./types/workspace";
import type { ResourceQuery } from "./library/listResources";

export type LibraryRoute = ResourceQuery & { grid: boolean };

export function parseLibraryRoute(source: string | undefined, category: string | undefined, search: string): LibraryRoute {
  const params = new URLSearchParams(search);
  const sort = params.get("sort");
  const page = params.get("page") ?? "";
  return {
    source: source === "system" ? "system" : "personal",
    category: category && Object.hasOwn(categories, category) ? category as Category : "gem",
    q: params.get("q") ?? "",
    sort: sort === "updated_asc" || sort === "name_asc" ? sort : "updated_desc",
    page: /^[1-9]\d*$/.test(page) && Number.isSafeInteger(Number(page)) ? Number(page) : 1,
    grid: params.get("view") === "grid",
  };
}

export function libraryUrl(route: LibraryRoute = parseLibraryRoute(undefined, undefined, "")) {
  const params = new URLSearchParams();
  if (route.q) params.set("q", route.q);
  if (route.sort !== "updated_desc") params.set("sort", route.sort);
  if (route.page > 1) params.set("page", String(route.page));
  if (route.grid) params.set("view", "grid");
  const path = `/library/${route.source}/${route.category}`;
  return params.size ? path + "?" + params : path;
}

type LibraryRenderer = (route: LibraryRoute) => ReactNode;

function LibraryRoutePage({ render }: { render: LibraryRenderer }) {
  const { source, category } = useParams();
  const { pathname, search } = useLocation();
  const route = useMemo(() => parseLibraryRoute(source, category, search), [source, category, search]);
  const canonical = libraryUrl(route);
  if (canonical !== pathname + search) return <Navigate replace to={canonical} />;
  return render(route);
}

export function WorkspaceRoutes({ home, library, tasks }: { home: ReactNode; library: LibraryRenderer; tasks: ReactNode }) {
  return (
    <Routes>
      <Route path="/" element={home} />
      <Route path="/tasks/:taskId?" element={tasks} />
      <Route path="/library/:source?/:category?" element={<LibraryRoutePage render={library} />} />
      <Route path="*" element={<Navigate replace to="/" />} />
    </Routes>
  );
}
