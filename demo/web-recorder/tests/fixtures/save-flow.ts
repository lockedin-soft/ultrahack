import type {DemoFlow} from '../../src/record-web';

const saveFlow: DemoFlow = async (page, {expect}) => {
  expect(await page.context().cookies()).toEqual([]);
  expect(await page.evaluate(() => ({local: localStorage.length, session: sessionStorage.length})))
    .toEqual({local: 0, session: 0});
  await expect(page.getByRole('status')).toHaveText('Unsaved');
  await page.getByLabel('Title').fill('Recorder verification');
  await page.getByRole('button', {name: 'Save', exact: true}).click();
  await expect(page.getByRole('status')).toHaveText('Saved: Recorder verification');
};

export default saveFlow;
