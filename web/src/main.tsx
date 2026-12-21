import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./app/App";
import { applyTheme, initTheme, watchSystemTheme } from "./shared/storage/browser";
import "./app/styles/index.css";

initTheme();
// App-level OS-preference listener: fires only while no explicit theme is
// stored, so a picked theme always pins and is never overwritten here.
watchSystemTheme(applyTheme);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
