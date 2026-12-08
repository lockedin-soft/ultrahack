import type {DemoFlow} from '../../src/record-web';

const failedFlow: DemoFlow = async (page, {expect}) => {
  await page.getByRole('button', {name: 'Save', exact: true}).click();
  await expect(page.getByRole('status')).toHaveText('Wrong outcome');
};

export default failedFlow;
