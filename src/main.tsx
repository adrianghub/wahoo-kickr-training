import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./style.css";
import "./strava/strava.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>
);

// Production only: never replace/reload an active workout when an update arrives.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      console.warn('Offline app cache unavailable; the online app remains usable.');
    });
  });
}
