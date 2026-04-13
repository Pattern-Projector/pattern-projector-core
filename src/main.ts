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
        // appRoot.appendChild(await renderPrepView());
        appRoot.innerHTML = "<h1>Prep View</h1>"; // Placeholder
        break;
      case "trace":
        // appRoot.appendChild(await renderTraceView());
        appRoot.innerHTML = "<h1>Trace View</h1>"; // Placeholder
        break;
      case "project":
        appRoot.innerHTML = "<h1>Calibration & Projection</h1>";
        break;
      default:
        state.view = "load";
    }
  };

  // Handle Browser Back/Forward buttons
  window.addEventListener("popstate", (event) => {
    if (event.state && event.state.view) {
      // Update the internal state without triggering a new pushState
      state.silentSetView(event.state.view);
      route();
    }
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
