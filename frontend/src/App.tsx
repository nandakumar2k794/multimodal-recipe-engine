import { BrowserRouter, Route, Routes } from "react-router-dom";
import UploadPage from "./pages/UploadPage";
import VideoPage from "./pages/VideoPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<UploadPage />} />
        <Route path="/videos/:videoId" element={<VideoPage />} />
        <Route path="*" element={<UploadPage />} />
      </Routes>
    </BrowserRouter>
  );
}
