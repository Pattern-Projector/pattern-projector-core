import "./style.css";
import { state } from "./state";
import { renderLoadView } from "./views/load";
import { renderHeader } from "./components/header";
// import { renderPrepView } from './views/prep';
// import { renderTraceView } from './views/trace';

async function bootstrap() {
  const appRoot = document.getElementById("app");
  if (!appRoot) return;

  // Render the persistent Header once at the top level
  appRoot.appendChild(renderHeader());

  // Initialize history state for the first load so we can return to it later.
  if (!history.state) {
    history.replaceState({ view: state.view }, "", "");
  }

  // Create a container specifically for the dynamic views
  const viewContainer = document.createElement("div");
  viewContainer.id = "view-container";
  appRoot.appendChild(viewContainer);

  // The Router: Swaps views based on state.view
  const route = async () => {
    // Clear only the dynamic view content, keeping the header intact
    viewContainer.innerHTML = "";

    switch (state.view) {
      case "load":
        viewContainer.appendChild(await renderLoadView());
        break;
      case "prep":
        viewContainer.innerHTML = "<h1>Prep View</h1>";
        break;
      case "trace":
        viewContainer.innerHTML = "<h1>Trace View</h1>";
        break;
      case "project":
        viewContainer.innerHTML = "<h1>Calibration & Projection</h1>";
        break;
      default:
        state.view = "load";
    }
  };

  // Handle Browser Back/Forward buttons
  window.addEventListener("popstate", (event) => {
    // Default to 'load' if we returned to the initial entry without state
    const targetView = (event.state && event.state.view) || "load";
    // Update the internal state; this triggers state.onViewChange -> route()
    state.silentSetView(targetView);
  });

  // Listen for state changes (view swaps, file loads, etc.)
  state.onViewChange(() => {
    route();
  });

  // Initial Route
  route();
}

// Start the app
bootstrap();
