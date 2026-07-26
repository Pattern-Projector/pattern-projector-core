export type ViewMode = "load" | "prep" | "trace" | "project" | "alter" | "info";

/**
 * Returned by each view's render function.
 * `destroy` is called when navigating away to clean up listeners, timers, observers, etc.
 */
export interface ViewResult {
  element: HTMLElement;
  destroy: () => void;
}

export class AppState {
  private _view: ViewMode = "load";
  private listeners: Array<(view: ViewMode) => void> = [];

  fileData: Blob | null = null;
  currentFileName: string = "";
  thumbnail: string = "";
  currentSvg: string | null = null;
  calibrationMatrix: number[] | null = null;
  isLoading: boolean = false;
  isThumbnailLoading: boolean = false;
  headerToolbar: HTMLElement | null = null;
  headerActions: HTMLElement[] | null = null;

  get view() {
    return this._view;
  }

  // Standard update: Changes view + Pushes to Browser History
  set view(newView: ViewMode) {
    if (this._view === newView) return;
    this._view = newView;
    this.headerToolbar = null;
    this.headerActions = null;

    // Record this move in the browser history
    history.pushState({ view: newView }, "", "");

    this.notifyListeners();
  }

  // "Silent" update: Changes view WITHOUT touching Browser History
  // Used specifically for the 'popstate' (Back/Forward) listener
  silentSetView(newView: ViewMode) {
    if (this._view === newView) return;
    this._view = newView;
    this.notifyListeners();
  }

  // Explicitly trigger a re-render without changing the view mode
  triggerNotify() {
    this.notifyListeners();
  }

  private notifyListeners() {
    this.listeners.forEach((fn) => fn(this._view));
  }

  onViewChange(callback: (view: ViewMode) => void) {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter(cb => cb !== callback);
    };
  }
}

export const state = new AppState();
