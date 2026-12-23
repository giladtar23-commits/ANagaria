// Task 4: "how it's built": the automatic assembly in the workshop, the exploded view, and doors opened by a click.
const { test, expect, axeViolations } = require("./fixtures");

async function openDesigner(page) {
  await page.goto("/designer.html?category=wardrobe");
  await page.locator("#panel h1").waitFor();
}

test("לוגיקת ההרכבה: סדר השלבים, זמנים ופירוק", async ({ page }) => {
  await openDesigner(page);
  const r = await page.evaluate(async () => {
    const A = await import("/js/assembly.js");
    const plan = A.stepPlan(6), one = A.stepPlan(1);
    const size = { W: 2.4, H: 2.4, D: 0.6 };
    return {
      steps: A.presentStages([5, 2, 6, 3, 3]), noDrawers: A.presentStages([5, 2, 6, 0, 3]),
      allSteps: A.buildSeconds(5), step: A.STEP_SECONDS, lastEnd: plan[plan.length - 1].end, firstStart: plan[0].start,
      ordered: plan.every((p, i) => i === 0 || p.start > plan[i - 1].start), one: [one[0].start, one[0].end],
      empty: A.stepPlan(0).length, before: A.progress(plan[0], -1), after: A.progress(plan[0], 99),
      back: A.explodeOffset(A.BODY, { x: 1.2, y: 1.2, z: 0.003 }, size),
      leftSide: A.explodeOffset(A.BODY, { x: 0.01, y: 1.2, z: 0.3 }, size),
      top: A.explodeOffset(A.BODY, { x: 1.2, y: 2.39, z: 0.3 }, size),
      doors: A.explodeOffset(A.DOORS, { x: 0, y: 1.2, z: 0.6 }, size).z,
      shelves: A.explodeOffset(A.SHELVES, { x: 0.5, y: 1, z: 0.3 }, size).z,
    };
  });
  expect(r.steps).toEqual([0, 1, 2, 3, 4]);
  expect(r.noDrawers).toEqual([0, 1, 2, 4]);  // no drawers, no drawer step
  expect(r.allSteps).toBeLessThanOrEqual(4);   // the task: 2 to 4 seconds in all
  expect(r.allSteps).toBeGreaterThanOrEqual(2);
  expect(r.lastEnd).toBeCloseTo(r.step, 5);
  expect(r.firstStart).toBe(0);
  expect(r.ordered).toBe(true);
  expect(r.one).toEqual([0, r.step]);
  expect([r.empty, r.before, r.after]).toEqual([0, 0, 1]);
  expect(r.back.z).toBeLessThan(0);
  expect(r.leftSide.x).toBeLessThan(0);
  expect(r.top.y).toBeGreaterThan(0);
  expect(r.doors).toBeGreaterThan(r.shelves);  // the doors come out furthest
});

test("איך זה נבנה: הנגריה מרכיבה את הארון לבד עד הסוף, עם השהיה, שוב ויציאה", async ({ page }) => {
  await openDesigner(page);
  const btn = page.locator("#build-btn"), bar = page.locator("#build-bar"), live = page.locator("#sr-live");
  const pause = page.locator("#build-pause"), current = page.locator('#build-steps [aria-current="step"]');
  await btn.click();
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("הנגריה");
  await expect(pause).toBeFocused();

  // Pause holds the current step (keyboard only), and "continue" lets it run on.
  await page.keyboard.press("Enter");
  await expect(pause).toHaveText("המשך");
  await expect(live).toContainText("ההרכבה מושהית");
  const held = await current.textContent();
  await page.waitForTimeout(1500);
  await expect(current).toHaveText(held);
  await page.keyboard.press("Enter");
  await expect(pause).toHaveText("השהיה");

  // It plays on by itself to the end, with no clicks.
  await expect(page.locator("#build-title")).toContainText("הארון מוכן", { timeout: 20000 });
  await expect(live).toContainText("הארון הורכב");
  await expect(pause).toBeHidden();
  expect(await axeViolations(page, { exclude: ["canvas"] })).toEqual([]);

  await page.locator("#build-replay").click();  // and once more from the start
  await expect(page.locator("#build-title")).not.toContainText("הארון מוכן");
  await expect(live).toContainText("שלב 1 מתוך");

  await page.locator("#build-exit").click();
  await expect(bar).toBeHidden();
  await expect(live).toContainText("יצאתם מהנגריה");
  await expect(btn).toBeFocused();
  await expect(btn).toHaveText("איך זה נבנה");
});

test("לחיצה על דלת בתלת-ממד פותחת אותה, והכפתור מתעדכן", async ({ page }) => {
  await openDesigner(page);
  await page.locator("#doors-btn").click();  // all shut first
  await expect(page.locator("#doors-btn")).toHaveText("פתיחת דלתות");
  await page.waitForTimeout(900);
  const box = await page.locator(".stage canvas").boundingBox();
  // The middle of the view is a door of the default wardrobe.
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.locator("#sr-live")).toContainText("הדלת נפתחה");
  await expect(page.locator("#doors-btn")).toHaveText("סגירת דלתות");
  await page.locator("#doors-btn").click();  // the toolbar button still shuts them all
  await expect(page.locator("#doors-btn")).toHaveText("פתיחת דלתות");
});

test("מסך מלא: כפתור מסומן", async ({ page }) => {
  await openDesigner(page);
  const full = page.locator("#full-btn");
  await expect(full).toHaveAttribute("aria-pressed", "false");
  await full.click();
  await expect(full).toHaveAttribute("aria-pressed", "true");
  await expect(full).toHaveText("יציאה ממסך מלא");
  await full.click();
  await expect(full).toHaveAttribute("aria-pressed", "false");
});

test("Escape ודילוג יוצאים מהנגריה", async ({ page }) => {
  await openDesigner(page);
  await page.locator("#build-btn").click();
  await expect(page.locator("#build-bar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#build-bar")).toBeHidden();
  await page.locator("#build-btn").click();
  await page.locator("#build-exit").click();
  await expect(page.locator("#build-bar")).toBeHidden();
});

test("פירוק לחלקים: כפתור מסומן והודעה לקורא המסך", async ({ page }) => {
  await openDesigner(page);
  const ex = page.locator("#explode-btn");
  await expect(ex).toHaveAttribute("aria-pressed", "false");
  await ex.click();
  await expect(ex).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#sr-live")).toContainText("מפורק לחלקים");
  await ex.click();
  await expect(ex).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#sr-live")).toContainText("מחובר");
});

test("עם הפחתת תנועה אין נגריה מונפשת, ומקבלים את סדר ההרכבה בטקסט", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openDesigner(page);
  await page.locator("#build-btn").click();
  await expect(page.locator("#sr-live")).toContainText("האנימציה כבויה");
  await expect(page.locator("#build-caption")).toContainText("סדר ההרכבה: גוף הארון");
  await expect(page.locator("#build-bar")).toBeHidden();
});
