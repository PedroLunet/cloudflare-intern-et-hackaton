import { expect, test, type Page } from "@playwright/test";

const response = {
  id: "response-001",
  paperId: "paper-001",
  examId: "exam-mat-a-2026",
  itemId: "item-mat-3",
  studentAlias: "Candidate 001",
  region: "North",
  cropKey: "crops/001.webp",
  ocrText: "A complete derivative and sign analysis.",
  status: "locked",
};

const nextResponse = { ...response, id: "response-002", paperId: "paper-002", studentAlias: "Candidate 002" };

const progress = {
  examId: "exam-mat-a-2026",
  total: 120,
  graded: 90,
  conflicts: 2,
  perItem: { "item-mat-3": { total: 120, graded: 90 } },
  updatedAt: Date.now(),
};

const liveDashboard = {
  paperCount: 120,
  examCount: 1,
  regionCount: 1,
  byExam: [{ id: "exam-mat-a-2026", name: "Mathematics A", detail: "Code 635", papers: 120, total: 120, graded: 90, conflicts: 2 }],
  byRegion: [{ id: "north", name: "North", detail: "120 papers", papers: 120, total: 120, graded: 90, conflicts: 2 }],
};

const opsDashboard = {
  papers: { total: 120, uploaded: 2, processing: 3, ready: 115, error: 0 },
  grading: { total: 360, graded: 270, conflicts: 2 },
  schools: [{ id: "school-1", name: "North School", region: "North", papers: 120, ready: 115, totalResponses: 360, gradedResponses: 270 }],
  incidents: [{ id: "incident-1", ts: Date.now(), type: "pipeline", message: "Three papers are processing.", severity: "info", resolved: false }],
};

async function routeReadOnlyApis(page: Page) {
  await page.route("**/api/progress?**", (route) => route.fulfill({ json: progress }));
  await page.route("**/api/live", (route) => route.fulfill({ json: liveDashboard }));
  await page.route("**/api/ops", (route) => route.fulfill({ json: opsDashboard }));
  await page.route("**/api/audit/verify", (route) => route.fulfill({ json: { head: "a".repeat(64), valid: true, count: 42 } }));
}

async function routeGradingContext(page: Page) {
  await page.route("**/api/grade/context", (route) => route.fulfill({ json: {
    queues: [{
      exam: { id: "exam-mat-a-2026", subject: "Mathematics A", code: "635", phase: "first", examDate: "2026-06-25" },
      item: { id: "item-mat-3", examId: "exam-mat-a-2026", number: 3, maxScore: 10, rubric: "Apply the published rubric.", anchors: [] },
      pending: 286,
    }],
  } }));
}

test("claims and submits a score with the production API contract", async ({ page }) => {
  let claimBody: unknown;
  let submitBody: unknown;
  await routeGradingContext(page);
  await page.route("**/api/grade/claim", async (route) => {
    claimBody = route.request().postDataJSON();
    await route.fulfill({ json: { response } });
  });
  await page.route("**/api/grade/submit", async (route) => {
    submitBody = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true, next: nextResponse } });
  });

  await page.goto("/grade");
  await page.getByRole("button", { name: "Claim next response" }).click();
  await expect(page.getByText("Candidate 001")).toBeVisible();
  await expect(page.getByLabel("Score out of 10")).toBeFocused();
  await page.keyboard.press("8");
  await page.keyboard.press("Enter");

  expect(claimBody).toEqual({ examId: "exam-mat-a-2026", itemId: "item-mat-3", graderId: "access-authenticated" });
  expect(submitBody).toEqual({ responseId: "response-001", graderId: "access-authenticated", score: 8 });
  await expect(page.getByText("Candidate 002")).toBeVisible();
});

test("falls back to HTTP polling when WebSocket is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      value: class BrokenWebSocket {
        constructor() {
          throw new Error("WebSocket unavailable");
        }
      },
    });
  });
  await routeReadOnlyApis(page);

  await page.goto("/live");
  await expect(page.getByText("Live · polling")).toBeVisible();
  await expect(page.locator(".progress-total strong")).toHaveText("75.0%");
});

test("requires Turnstile before retrieving typed results", async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as typeof window & { completeTurnstile?: (token: string) => void };
    window.turnstile = {
      render(container, options) {
        container.textContent = "Turnstile ready";
        state.completeTurnstile = options.callback;
        return "widget-1";
      },
      remove() {},
    };
  });
  let resultUrl = "";
  await page.route("**/api/results?**", async (route) => {
    resultUrl = route.request().url();
    await route.fulfill({
      json: {
        student: { name: "Ines Duarte", examNumber: "2026000001", school: "North School" },
        grades: [{ subject: "Mathematics A", code: "635", grade: 17.8, max: 20, status: "Published", pdfUrl: "/api/results/pdf?cap=test-capability" }],
      },
    });
  });

  await page.goto("/results");
  await page.getByLabel("Examination number").fill("2026000001");
  await expect(page.getByRole("button", { name: "View results" })).toBeDisabled();
  await page.evaluate(() => (window as typeof window & { completeTurnstile?: (token: string) => void }).completeTurnstile?.("turnstile-token"));
  await page.getByRole("button", { name: "View results" }).click();

  expect(resultUrl).toContain("examNumber=2026000001");
  expect(resultUrl).toContain("token=turnstile-token");
  await expect(page.getByRole("heading", { name: "Ines Duarte" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", "/api/results/pdf?cap=test-capability");
});

test("all routes fit desktop and mobile viewports", async ({ page }) => {
  await page.addInitScript(() => {
    window.turnstile = { render: () => "widget", remove() {} };
  });
  await routeReadOnlyApis(page);
  await routeGradingContext(page);

  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const route of ["grade", "live", "ops", "results"]) {
      await page.goto(`/${route}`);
      await expect(page.locator("h1")).toBeVisible();
      const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(dimensions.scroll, `${route} overflows at ${viewport.width}px`).toBeLessThanOrEqual(dimensions.client);
    }
  }
});
