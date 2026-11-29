import "dotenv/config";
import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// Keep Next.js router hooks safe in unit/component tests
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
