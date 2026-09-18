import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.js";
import "./styles.css";
import "./charts/charts.css";

const root = document.getElementById("root");
if (!root) throw new Error("dashboard: #root missing");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
