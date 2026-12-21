import { render } from "preact";
import App from "./app/App";
import { ErrorBoundary } from "./app/ErrorBoundary";
import "./design/fonts.css";
import "./design/tokens.css";
import "./app/app.css";

const appRoot = document.getElementById("app");

if (!appRoot) {
  throw new Error("App root #app is missing from index.html");
}

render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
  appRoot,
);
