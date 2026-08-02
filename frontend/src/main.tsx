import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Terminal } from "./layout/Terminal";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Per-query staleTime is set in lib/queries.ts to mirror each endpoint's
      // backend TTL; these are the cross-cutting defaults.
      gcTime: 30 * 60 * 1000,
      // The upstream is Yahoo, which rate-limits. Refetching every panel on
      // every window focus is how you get throttled.
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <Terminal />
    </QueryClientProvider>
  </React.StrictMode>
);
