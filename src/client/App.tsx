import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./components/AppLayout";
import { base } from "./lib/base";
import { queryClient } from "./lib/queryClient";
import { AtlasPage } from "./pages/AtlasPage";
import { InboxPage } from "./pages/InboxPage";
import { PeoplePage } from "./pages/PeoplePage";
import { PersonProfilePage } from "./pages/PersonProfilePage";
import { ReviewPage } from "./pages/ReviewPage";
import { TreePage } from "./pages/TreePage";

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={base || "/"}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<TreePage />} />
            <Route path="/tree" element={<TreePage />} />
            <Route path="/atlas" element={<AtlasPage />} />
            <Route path="/people" element={<PeoplePage />} />
            <Route path="/people/:slug" element={<PersonProfilePage />} />
            <Route path="/inbox" element={<InboxPage />} />
            <Route path="/review" element={<ReviewPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
