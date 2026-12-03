// Shared setup for screen tests (files under src/**/*.screen.test.tsx run in jsdom).
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());
