import { vi } from "vitest";
import "fake-indexeddb/auto";

// Mocking the global URL object for MuPDF blobs
global.URL.createObjectURL = vi.fn();
