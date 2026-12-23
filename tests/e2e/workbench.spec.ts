import { test, expect } from '@playwright/test';

test.describe('Desktop 1440×900 full workbench journey', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('login → KPI drill-down → toggle/undo → supervision xlsx → calendar → resources → AI summary → admin RBAC', async ({
    page,
  }) => {
    await page.goto('/');

    // Login as admin
    await page.locator('input[type="text"], input[name="username"]').first().fill('zhouht');
    await page.locator('input[type="password"]').first().fill('admin123');
    await page.locator('button[type="submit"]').click();

    await expect(page.getByText('今日待办 · 勾选即办结')).toBeVisible();

    // Admin settings link visible for admin
    await expect(page.getByRole('link', { name: /系统设置/ })).toBeVisible();

    // Overview KPI drill-down drawer
    await page.getByRole('button', { name: /本月重点工作/ }).click();
    await expect(page.getByRole('button', { name: '关闭' }).or(page.locator('button').filter({ has: page.locator('svg.lucide-x') })).first()).toBeVisible();
    await page.keyboard.press('Escape');
    const closeBtn = page.locator('button').filter({ has: page.locator('svg.lucide-x') }).first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
    }

    // Check off first incomplete todo on Overview & verify Undo Toast
    const firstCheck = page.locator('main section button.w-4.h-4.rounded').first();
    await firstCheck.click();
    await expect(page.getByText('已标记').or(page.getByRole('button', { name: '撤销' })).first()).toBeVisible();

    // Supervision ledger & Excel export download
    await page.goto('/supervision');
    await expect(page.getByRole('heading', { name: /重点工作督办台账/ })).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /导出 Excel/ }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/i);

    // Calendar day select
    await page.goto('/calendar');
    await expect(page.getByText(/一|二|三|四|五|六|日/).first()).toBeVisible();

    // Resource hub contacts view & copy button
    await page.goto('/resources?category=contacts');
    await expect(page.getByRole('heading', { name: /办公室资料速查专区/ })).toBeVisible();
    await expect(page.getByText('单位内部通讯录 ·')).toBeVisible();
    await expect(page.getByRole('button', { name: '复制号码' }).first()).toBeVisible();

    // AI Weekly Summary: rule draft → polish fallback → revert/save archive
    await page.goto('/summary');
    await expect(page.getByRole('heading', { name: /AI 本周工作小结/ })).toBeVisible();
    await expect(page.locator('textarea')).not.toHaveValue('', { timeout: 10_000 });
    await page.getByRole('button', { name: 'AI 润色成文' }).click();
    await expect(page.getByText(/尚未配置 AI 大模型接口|保留当前规则初稿/)).toBeVisible();
    await page.getByRole('button', { name: '保存到归档' }).click();
    await expect(page.getByText('已保存到历史周报归档')).toBeVisible();

    // Admin settings page renders 6-col users table & AI config
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: /系统设置（管理员）/ })).toBeVisible();
    await expect(page.getByText('人员账号与权限管理')).toBeVisible();
    await expect(page.getByText('周期固定任务模板管理')).toBeVisible();
    await expect(page.getByRole('button', { name: '测试连通性' })).toBeVisible();

    // Logout & login as staff -> admin settings hidden
    await page.locator('button[title="退出登录"]').click();
    await expect(page.getByRole('button', { name: '登录工作台' })).toBeVisible();
    await page.getByPlaceholder('请输入账号（如 zhouht）').fill('sunyl');
    await page.getByPlaceholder('请输入密码').fill('staff123');
    await page.getByRole('button', { name: '登录工作台' }).click();
    await expect(page.getByText('今日待办 · 勾选即办结')).toBeVisible();
    await expect(page.getByRole('link', { name: /系统设置/ })).toHaveCount(0);
  });
});

test.describe('Mobile WeChat H5 390×844 journey', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('4-tab bottom nav, zero horizontal overflow, quick-add modal, and tel: links', async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator('input[type="text"], input[name="username"]').first().fill('zhouht');
    await page.locator('input[type="password"]').first().fill('admin123');
    await page.locator('button[type="submit"]').click();

    await expect(page.locator('nav').last()).toBeVisible();
    for (const tab of ['总览', '待办', '督办', '资料']) {
      await expect(page.locator('nav').last().getByRole('link', { name: tab })).toBeVisible();
    }

    // Supervision card feed with zero horizontal overflow
    await page.locator('nav').last().getByRole('link', { name: '督办' }).click();
    await expect(page.getByRole('heading', { name: /重点工作督办台账/ })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    // Quick-add modal
    await page.getByRole('button', { name: '新增', exact: true }).click();
    await page.getByPlaceholder('请输入工作内容...').fill('移动端快速新增测试任务');
    await page.getByRole('button', { name: '确认提交并全员同步' }).click();
    await expect(page.getByRole('button', { name: '确认提交并全员同步' })).toBeHidden({ timeout: 10_000 });
    await page.locator('nav').last().getByRole('link', { name: '待办' }).click();
    await expect(page.getByText('移动端快速新增测试任务').first()).toBeVisible({ timeout: 10_000 });

    // Contacts tel: links
    await page.locator('nav').last().getByRole('link', { name: '资料' }).click();
    await expect(page.locator('a[href^="tel:"]').first()).toBeVisible();
  });
});
