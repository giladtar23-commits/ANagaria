// "Summary and purchase", the demo purchase, and "how it gets to you" (packing and delivery).
const { test, expect, axeViolations } = require("./fixtures");

async function openDesigner(page) {
  await page.goto("/designer.html?category=wardrobe");
  await page.locator("#panel h1").waitFor();
}

test("כפתור סיכום ורכישה מעביר לשלב הסיכום, והפוקוס על הכותרת", async ({ page }) => {
  await openDesigner(page);
  await page.locator("#buy-btn").click();
  await expect(page.locator("#panel h1")).toHaveText("סיכום");
  await expect(page.locator("#panel h1")).toBeFocused();
  await expect(page.locator('[data-act="journey"]')).toBeVisible();
  await expect(page.locator('[data-act="demo-buy"]')).toBeVisible();
});

test("רכישה לדוגמה: מסומנת כהדגמה, בלי שדות תשלום ובלי שום פנייה לשרת", async ({ page }) => {
  await openDesigner(page);
  await page.locator("#buy-btn").click();
  const writes = [];
  page.on("request", (r) => { if (r.method() !== "GET") writes.push(`${r.method()} ${r.url()}`); });
  await page.locator('[data-act="demo-buy"]').click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText("הדגמה בלבד");
  await expect(dlg).toContainText("לא מתבצע חיוב");
  await expect(dlg.locator("input")).toHaveCount(0);  // no payment details are asked for
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");                 // cancel: nothing happens
  await expect(dlg).toBeHidden();
  await page.locator('[data-act="demo-buy"]').click();
  await page.locator("[data-ok]").click();
  await expect(page.locator("#build-bar")).toBeVisible();
  await expect(page.locator("#build-where")).toHaveText("הנגריה · משלוח עד הבית");
  await page.locator("#build-exit").click();
  // Only the design's own autosave may write; no order, submit or payment request.
  expect(writes.filter((w) => /submit|order|pay/i.test(w))).toEqual([]);
});

test("איך זה מגיע אליכם: חמישה שלבים עד הדלת, ויציאה חזרה לעיצוב", async ({ page }) => {
  test.setTimeout(120000);
  await openDesigner(page);
  await page.locator("#buy-btn").click();
  const journey = page.locator('[data-act="journey"]');
  await journey.click();
  const bar = page.locator("#build-bar"), live = page.locator("#sr-live");
  await expect(bar).toBeVisible();
  await expect(page.locator("#build-steps li")).toHaveCount(5);
  await expect(page.locator('#build-steps [aria-current="step"]')).toContainText("פירוק ללוחות");
  await expect(page.locator("#build-pause")).toBeFocused();
  await expect(page.locator("#build-title")).toContainText("הארון אצלכם", { timeout: 100000 });
  await expect(live).toContainText("נמסר עד הדלת");
  expect(await axeViolations(page, { exclude: ["canvas"] })).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
  await expect(live).toContainText("חזרתם לעיצוב");
  await expect(journey).toBeFocused();
});

test("עם הפחתת תנועה: המסע מתואר בטקסט", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openDesigner(page);
  await page.locator("#buy-btn").click();
  await page.locator('[data-act="journey"]').click();
  await expect(page.locator("#sr-live")).toContainText("הדרך אליכם");
  await expect(page.locator("#build-bar")).toBeHidden();
});

test("פריסה שטוחה: כל לוח שוכב על הצד הדק, והארוך לאורך המשטח", async ({ page }) => {
  await openDesigner(page);
  const r = await page.evaluate(async () => {
    const { flatPose } = await import("/js/shipping.js");
    return [[0.018, 2.4, 0.6], [2.4, 2.4, 0.006], [0.8, 2.4, 0.018]].map((s) => flatPose(s).size);
  });
  expect(r[0]).toEqual({ x: 2.4, y: 0.018, z: 0.6 });   // a side panel
  expect(r[1]).toEqual({ x: 2.4, y: 0.006, z: 2.4 });   // the back
  expect(r[2]).toEqual({ x: 2.4, y: 0.018, z: 0.8 });   // a door
});
