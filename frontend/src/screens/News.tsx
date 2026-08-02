import { News } from "../panels/News";

/**
 * The standalone News screen shows market-wide headlines. The symbol-scoped
 * variant lives inside Research, which passes the active symbol down.
 */
export default function NewsScreen() {
  return (
    <div className="h-full p-1">
      <News />
    </div>
  );
}
