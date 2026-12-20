import { BrowserRouter, Route, Routes } from "react-router-dom";
import Shell from "./components/Shell";
import UploadPage from "./pages/UploadPage";
import VideoPage from "./pages/VideoPage";

export default function App() {
  return (
    <BrowserRouter>
      <Shell>
        <Routes>
          <Route path="/" element={<UploadPage />} />
          <Route path="/videos/:videoId" element={<VideoPage />} />
          <Route path="*" element={<UploadPage />} />
        </Routes>
      </Shell>
    </BrowserRouter>
  );
}
