import { lazy, Suspense } from "react";
import { BrowserRouter, Outlet, Route, Routes } from "react-router-dom";
import Shell from "./components/Shell";
import UploadPage from "./pages/UploadPage";
import VideoPage from "./pages/VideoPage";

// The simulator is a separate full-screen experience, loaded only when someone opens it.
const SimulatorPage = lazy(() => import("./simulator/SimulatorPage"));

function ShellLayout() {
  return (
    <Shell>
      <Outlet />
    </Shell>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/simulator"
          element={
            <Suspense fallback={<p className="p-6 text-sm text-ink">Loading the simulator…</p>}>
              <SimulatorPage />
            </Suspense>
          }
        />
        <Route element={<ShellLayout />}>
          <Route path="/" element={<UploadPage />} />
          <Route path="/videos/:videoId" element={<VideoPage />} />
          <Route path="*" element={<UploadPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
