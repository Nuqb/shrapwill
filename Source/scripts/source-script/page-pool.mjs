// A bounded set of harness pages for parallel recipe checks. Browsers stop handing out
// WebGL contexts after many have been created in one page, even when each is released,
// so pages are replaced after `recycleAfter` recipes, and a recipe that found no context
// is retried once on a fresh page.

const noContext = /no WebGL2 context available/;

export async function pagePool(browser, url, { size, recycleAfter = 20 }) {
  const fresh = async () => {
    const page = await browser.newPage();
    await page.goto(url);
    return { page, uses: 0 };
  };
  const idle = [];
  for (let i = 0; i < size; i++) idle.push(await fresh());

  const replace = async (slot) => {
    await slot.page.close().catch(() => {});
    return fresh();
  };

  /** Runs `task(page)` on an idle page; returns its result (or a harness failure row). */
  async function run(task) {
    let slot = idle.pop();
    try {
      for (let attempt = 0; ; attempt++) {
        if (slot.uses >= recycleAfter) slot = await replace(slot);
        slot.uses++;
        try {
          return await task(slot.page);
        } catch (error) {
          if (attempt === 0 && noContext.test(String(error.message))) {
            slot = await replace(slot);
            continue;
          }
          throw error;
        }
      }
    } finally {
      idle.push(slot);
    }
  }
  return { run };
}
