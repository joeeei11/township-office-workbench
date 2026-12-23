import type { AppDb } from './client.js';
import type { UserRow } from './schema.js';
import { hashPassword } from '../auth/password.js';
import type { Clock } from '../clock.js';
import type { PublicUser } from '../../shared/types.js';
import { addDays, ensureInstancesForRange } from '../services/recurrence.js';

export const DEFAULT_ORG_NAME = '乡镇党政办公室协同工作台';

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    title: row.title,
    officePhone: row.office_phone,
    mobilePhone: row.mobile_phone,
    abPartner: row.ab_partner,
    wechatOpenidBound: Boolean(row.wechat_openid),
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function seedDatabase(db: AppDb, clock: Clock): void {
  const now = clock.nowIso();
  const today = clock.today();

  db.prepare(
    'INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
  ).run('orgName', DEFAULT_ORG_NAME, now);

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number } | undefined;
  if ((countRow?.cnt ?? 0) === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (
        username, password_hash, display_name, role, title,
        office_phone, mobile_phone, ab_partner, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    const initialUsers = [
      ['zhouht', hashPassword('admin123'), '周海涛', 'admin', '党政办主任 / 统筹督办', '0512-6688-1001', '138-0000-1001', '孙玉兰'],
      ['sunyl', hashPassword('staff123'), '孙玉兰', 'staff', '副主任 / 材料与考核迎检', '0512-6688-1002', '138-0000-1002', '周海涛'],
      ['lijg', hashPassword('staff123'), '李建国', 'staff', '综合科员 / 值守与文件流转', '0512-6688-1005', '138-0000-1005', '刘晓梅'],
      ['liuxm', hashPassword('staff123'), '刘晓梅', 'staff', '文秘科员 / 纪要与资料归档', '0512-6688-1006', '138-0000-1006', '李建国'],
      ['zhangwd', hashPassword('staff123'), '张卫东', 'staff', '安监专干', '0512-6688-1007', '138-0000-1007', '吴长江'],
      ['wucj', hashPassword('staff123'), '吴长江', 'staff', '综治信访专干', '0512-6688-1008', '138-0000-1008', '张卫东'],
      ['chenj', hashPassword('staff123'), '陈静', 'staff', '内勤科员', '0512-6688-1009', '138-0000-1009', '刘晓梅'],
    ] as const;

    for (const u of initialUsers) {
      insertUser.run(u[0], u[1], u[2], u[3], u[4], u[5], u[6], u[7], now, now);
    }
  }

  const findUserId = (username: string): number | null => {
    const row = db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number } | undefined;
    return row?.id ?? null;
  };

  const zhouId = findUserId('zhouht');
  const sunId = findUserId('sunyl');
  const liId = findUserId('lijg');
  const liuId = findUserId('liuxm');
  const zhangId = findUserId('zhangwd');
  const wuId = findUserId('wucj');
  const chenId = findUserId('chenj');

  const tplCount = db.prepare('SELECT COUNT(*) AS cnt FROM recurrence_templates').get() as { cnt: number };
  if (tplCount.cnt === 0) {
    const insertTpl = db.prepare(`
      INSERT INTO recurrence_templates (
        title, frequency, schedule_day, default_assignee_id, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 1, ?, ?)
    `);
    insertTpl.run('办公室日常值守及文件流转登记', 'daily', 1, liId, now, now);
    insertTpl.run('报送安全生产周报', 'weekly', 3, zhangId, now, now);
    insertTpl.run('报送综治信访台账', 'weekly', 5, wuId, now, now);
    insertTpl.run('镇党委理论学习中心组集中学习', 'monthly', 25, liId, now, now);
  }

  const taskCount = db.prepare('SELECT COUNT(*) AS cnt FROM tasks').get() as { cnt: number };
  if (taskCount.cnt === 0) {
    const insertTask = db.prepare(`
      INSERT INTO tasks (
        task_type, title, description, due_date, assignee_id, collaborator_ids,
        status, previous_status, issue_note, remark, frequency_label,
        completed_at, completed_by, created_by, updated_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertAudit = db.prepare(`
      INSERT INTO audit_logs (entity_type, entity_id, action, summary, diff_json, actor_id, created_at)
      VALUES ('task', ?, 'create', ?, '{}', ?, ?)
    `);

    const seedTasks = [
      {
        type: 'adhoc',
        title: '昨日会议纪要整理与归档',
        due: addDays(today, -1),
        assignee: liuId,
        status: 'normal',
        issue: '',
        remark: '需尽快整理呈主要领导审阅',
        freq: '单次',
      },
      {
        type: 'adhoc',
        title: '晨会纪要与当日工作交办',
        due: today,
        assignee: chenId,
        status: 'completed',
        issue: '',
        remark: '已于早间完成交办',
        freq: '单次',
      },
      {
        type: 'supervision',
        title: '全镇矛盾纠纷排查化解专项行动',
        due: addDays(today, -1),
        assignee: wuId,
        status: 'delayed',
        issue: '剩余2条历史遗留问题涉及多方利益，协调难度较大',
        remark: '拟提请镇主要领导出面协调',
        freq: '单次',
      },
      {
        type: 'supervision',
        title: '秋冬季安全生产大检查',
        due: addDays(today, 2),
        assignee: zhangId,
        status: 'needs_coordination',
        issue: '部分企业负责人外出，检查对接不畅',
        remark: '协调园区管委会统一预约检查时间',
        freq: '单次',
      },
      {
        type: 'supervision',
        title: '人居环境整治市级考核迎检资料汇编',
        due: today,
        assignee: sunId,
        status: 'pending_review',
        issue: '',
        remark: '资料汇编已就绪，待考核组实地查验',
        freq: '单次',
      },
      {
        type: 'supervision',
        title: '便民服务中心窗口作风整改',
        due: addDays(today, 6),
        assignee: sunId,
        status: 'normal',
        issue: '',
        remark: '已建立首问负责和限时办结制度',
        freq: '单次',
      },
      {
        type: 'supervision',
        title: '年度重点工作目标完成情况自查',
        due: addDays(today, -3),
        assignee: zhouId,
        status: 'completed',
        issue: '',
        remark: '自查总结已报送县政府办并归档',
        freq: '单次',
      },
    ];

    for (const t of seedTasks) {
      const done = t.status === 'completed';
      const res = insertTask.run(
        t.type,
        t.title,
        '',
        t.due,
        t.assignee,
        '[]',
        t.status,
        null,
        t.issue,
        t.remark,
        t.freq,
        done ? now : null,
        done ? t.assignee : null,
        zhouId,
        zhouId,
        now,
        now,
      );
      insertAudit.run(Number(res.lastInsertRowid), `创建任务「${t.title}」`, zhouId, now);
    }

    ensureInstancesForRange(db, now, addDays(today, -2), today);
  }

  const catCount = db.prepare('SELECT COUNT(*) AS cnt FROM resource_categories').get() as { cnt: number };
  if (catCount.cnt === 0) {
    const insertCat = db.prepare(
      'INSERT INTO resource_categories (slug, name, description, sort_order) VALUES (?, ?, ?, ?)',
    );
    insertCat.run('handbook', '办公室工作手册', '办文办会办事规范、内部管理制度汇编', 1);
    insertCat.run('division', '办公室人员分工表', '办公室各岗位职责分工与AB岗安排', 2);
    insertCat.run('contacts', '单位内部通讯录', '站所、各村（社区）负责人及科室联系方式', 3);
    insertCat.run('attendance', '日常值班签到册', '机关干部日常考勤签到与请销假登记', 4);
    insertCat.run('templates', '公文台账模板库', '常用公文格式模板、通知方案范文、台账报表模板', 5);
  }

  const entryCount = db.prepare('SELECT COUNT(*) AS cnt FROM resource_entries').get() as { cnt: number };
  if (entryCount.cnt === 0) {
    const findCat = (slug: string) =>
      (db.prepare('SELECT id FROM resource_categories WHERE slug = ?').get(slug) as { id: number } | undefined)?.id;
    const insertEntry = db.prepare(`
      INSERT INTO resource_entries (
        category_id, payload_type, title, description, url, content_text, sort_order, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const handbookId = findCat('handbook');
    const divisionId = findCat('division');
    const attendanceId = findCat('attendance');
    const templatesId = findCat('templates');

    if (handbookId) {
      insertEntry.run(
        handbookId,
        'content',
        '党政办日常办文办会办事规范',
        '内部运行基本准则（2026年修订版）',
        '',
        '一、收文流转：当日收文当日登记、当日拟办、当日呈批。\n二、会议保障：提前24小时下发通知并做好签到与纪要整理，会后1个工作日内归档。\n三、督办闭环：坚持日清日结、周调度、月复盘，逾期任务红色预警优先销号。',
        1,
        zhouId,
        now,
      );
    }
    if (divisionId) {
      insertEntry.run(
        divisionId,
        'content',
        '2026年办公室岗位分工与AB岗表',
        '请休假及外出期间由B岗无缝顶岗',
        '',
        '周海涛（主任）：统筹协调、重点督办（B岗：孙玉兰）\n孙玉兰（副主任）：材料审核、考核迎检（B岗：周海涛）\n李建国（综合）：日常值守、收发文流转（B岗：刘晓梅）\n刘晓梅（文秘）：会议纪要、档案管理（B岗：李建国）',
        1,
        zhouId,
        now,
      );
    }
    if (attendanceId) {
      insertEntry.run(
        attendanceId,
        'link',
        '2026年机关日常值班签到册（腾讯文档）',
        '在线协同考勤与值班交接登记表（示例外链）',
        'https://docs.qq.com',
        '',
        1,
        zhouId,
        now,
      );
    }
    if (templatesId) {
      insertEntry.run(
        templatesId,
        'content',
        '乡镇办公室通用周工作小结范文模板',
        '可供复制参考的标准政务四段式口径',
        '',
        '一、本周工作完成情况\n本周，办公室严格落实各项日常值守及重点工作任务，累计完成常规工作XX项、临时交办XX项、重点督办XX项。\n二、存在问题及滞后事项\n目前仍有XX项工作存在滞后或逾期，下一步将加强沟通协调。\n三、下周工作打算\n紧盯滞后事项销号，扎实做好常态化保障与重点工作推进。',
        1,
        zhouId,
        now,
      );
    }
  }
}
