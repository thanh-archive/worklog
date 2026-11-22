import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Finish } from "./screens/Finish";
import { Log } from "./screens/Log";
import { Main } from "./screens/Main";
import { Recap } from "./screens/Recap";
import { Saved } from "./screens/Saved";
import { Surprise } from "./screens/Surprise";
import { TrackGoal } from "./screens/TrackGoal";
import { TrackRunning } from "./screens/TrackRunning";
import { StoreProvider } from "./store";

// Which address shows which screen.
export default function App() {
  return (
    <StoreProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Main />} />
          <Route path="/track" element={<TrackGoal />} />
          <Route path="/track/running" element={<TrackRunning />} />
          <Route path="/finish" element={<Finish />} />
          <Route path="/saved" element={<Saved />} />
          <Route path="/recap/:id" element={<Recap />} />
          <Route path="/surprise" element={<Surprise />} />
          <Route path="/log" element={<Log />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </StoreProvider>
  );
}
