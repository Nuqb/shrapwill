import { expect } from '@playwright/test';

export async function renameWithHistory(page, read) {
  const current = await read();
  const name = current.pins[0].label;
  const field = page.getByRole('textbox', { name: 'Pin name' });
  await field.fill('Interview head');
  await field.press('Enter');
  const label = async () => (await read()).pins[0].label;
  await expect.poll(label).toBe('Interview head');
  for (const [shortcut, result] of [
    ['Control+z', name],
    ['Control+y', 'Interview head'],
    ['Control+z', name],
    ['Control+Shift+z', 'Interview head'],
  ]) {
    await page.keyboard.press(shortcut);
    await expect.poll(label).toBe(result);
    await expect(page.getByRole('dialog', { name: 'Puppet editor' })).toBeVisible();
  }
}

// Silhouette coordinates in the existing 1672 × 941 interview fixture.
export async function traceInterviewHead(page) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Outline cutout').click();
  const map = await page.locator('.puppet-map').boundingBox();
  const click = (x, y) =>
    page.mouse.click(map.x + (map.width * (812 + x)) / 1672, map.y + (map.height * y) / 941);
  for (const [x, y] of [
    [83, 175],
    [81, 166],
    [83, 151],
    [79, 144],
    [81, 136],
    [79, 127],
    [79, 120],
    [85, 104],
    [84, 96],
    [81, 90],
    [83, 82],
    [89, 73],
    [92, 59],
    [99, 49],
    [92, 49],
    [92, 34],
    [98, 23],
    [107, 17],
    [125, 13],
    [147, 13],
    [173, 16],
    [188, 23],
    [207, 32],
    [220, 49],
    [226, 72],
    [227, 87],
    [222, 103],
    [216, 117],
    [211, 137],
    [204, 150],
    [192, 161],
    [183, 160],
    [165, 171],
    [142, 182],
    [126, 185],
    [108, 182],
    [94, 181],
  ])
    await click(x, y);
  await button('Close outline').click();
  await click(165, 172);
  await expect(button('Redraw outline')).toBeVisible();
  await button('Animate').click();
  await button('Head nod').click();
  const angle = page.getByRole('slider', { name: 'Nod angle', exact: true });
  await expect(angle).toHaveValue('9');
  const value = page.getByLabel('Nod angle value', { exact: true });
  await value.fill('-9');
  await value.press('Enter');
  await expect(angle).toHaveValue('-9');
}
