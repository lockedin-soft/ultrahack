import type {DemoFlow} from '../src/record-web';

// Neutral synthetic recorder check, never evidence of ultrahack behavior.
const smokeFlow: DemoFlow = async (page, {expect}) => {
  expect(await page.context().cookies()).toEqual([]);
  expect(await page.evaluate(() => ({local: localStorage.length, session: sessionStorage.length})))
    .toEqual({local: 0, session: 0});
  await expect(page.getByRole('heading', {name: 'SYNTHETIC RECORDER SMOKE', exact: true})).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Waiting for synthetic action');
  await page.waitForTimeout(1200); // Viewing hold, not a readiness wait.
  await page.getByRole('button', {name: 'Run synthetic check', exact: true}).click();
  await expect(page.getByRole('status')).toHaveText('Synthetic action confirmed');
};

export default smokeFlow;
